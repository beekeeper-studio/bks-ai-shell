import type { ModelMessage } from "./sdkTypes";
import type {
  AgentBridgeClient,
  AgentStopReason,
  AgentToolDefinition,
  AgentToolResult,
  AgentUpdate,
  AgentUsage,
} from "./types";
import { renderTranscript, toToolResult, userText } from "./transcript";

/** The key the stamp is kept under in a part's provider metadata. */
export const STAMP_KEY = "beekeeperAgent";

/**
 * Marks a part of an assistant message with the agent session that wrote it
 * and the step it was written in. The stamp travels with the chat history,
 * so on the next request it shows how much of the history the session has
 * already seen.
 */
export interface Stamp {
  sessionId: string;
  step: number;
}

export type StepEvent =
  | { type: "text"; text: string; stamp: Stamp }
  | { type: "reasoning"; text: string; stamp: Stamp }
  | {
      type: "tool-call";
      toolCallId: string;
      toolName: string;
      input: unknown;
      stamp: Stamp;
    }
  | { type: "error"; message: string }
  | {
      type: "finish";
      reason: "stop" | "tool-calls" | "length" | "content-filter";
      usage: AgentUsage;
    };

export interface StepInput {
  /** Left out, the agent uses its own default. */
  model?: string;
  systemPrompt: string;
  /** The chat history, without system messages. */
  messages: ModelMessage[];
  tools: AgentToolDefinition[];
  signal?: AbortSignal;
}

interface Session {
  id: string;
  /** Changes when the session would have to be set up differently. */
  key: string;
  /** The last step whose stamp went out. 0 before the first. */
  step: number;
  /** How many messages the history had when the last step was asked for. */
  seen: number;
  ended: boolean;
}

/** After this many failed sign-in checks in a row, stop waiting for more. */
const MAX_AUTH_RETRIES = 3;
const DRAIN_TIMEOUT_MS = 15_000;

const SIGN_IN_ERROR =
  "The agent could not sign in. Its sign-in may have expired. Sign in again in the AI Shell settings, under Providers.";

const SEED_INTRO =
  "This conversation is continued from an earlier session. What was said so far:";
const SEED_OUTRO = "Continue from here.";
const WHILE_WAITING = "While this tool call was waiting:";
const SINCE_LAST = "Since your last message:";
const CANCELLED_RESULT: AgentToolResult = {
  content: "The tool call was cancelled.",
  isError: true,
};

function findStamp(
  messages: ModelMessage[],
): { index: number; stamp: Stamp } | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role !== "assistant") continue;
    for (let i = message.content.length - 1; i >= 0; i--) {
      const stamp = message.content[i]?.providerOptions?.[STAMP_KEY] as
        | Partial<Stamp>
        | undefined;
      if (typeof stamp?.sessionId === "string" && typeof stamp.step === "number") {
        return { index, stamp: { sessionId: stamp.sessionId, step: stamp.step } };
      }
    }
  }
  return undefined;
}

/**
 * Keeps one agent session in step with one chat.
 *
 * The chat asks for the next piece of the answer one "step" at a time, each
 * time handing over the whole history. An agent session works the other way:
 * it keeps its own history and only needs to be told what is new. A step is
 * everything the agent says until it either finishes its turn or asks for a
 * tool. `runStep` works out what the session has not seen yet (a new
 * message, the results of the tools it asked for, or everything, for a new
 * session), passes that on, and yields what the agent says next.
 */
export class AgentConversation {
  private session: Session | null = null;
  private queue: AgentUpdate[] = [];
  /** Everyone waiting for the next update, or for a reason to stop waiting. */
  private readonly wakers = new Set<() => void>();
  /** Tool calls the agent is waiting on, in the order it asked. */
  private readonly pendingToolCalls = new Map<string, { name: string }>();
  /** Turns the agent has been asked for and has not finished. */
  private turnsOutstanding = 0;
  /** Runs while an interrupted turn winds down. */
  private draining: Promise<void> | null = null;
  private readonly removeListener: () => void;

  constructor(
    private readonly bridge: AgentBridgeClient,
    private readonly agent: string,
  ) {
    this.removeListener = bridge.onUpdate(({ sessionId, update }) => {
      if (!this.session || sessionId !== this.session.id) return;
      // These two are true from the moment they arrive, whether or not a
      // step is reading the queue right now.
      if (update.kind === "session_end") this.session.ended = true;
      if (update.kind === "tool_call_cancelled") {
        this.pendingToolCalls.delete(update.toolCallId);
        return;
      }
      this.queue.push(update);
      this.wakeAll();
    });
  }

  /** Ends the session. The conversation can still be used: it starts another. */
  async reset(): Promise<void> {
    const session = this.session;
    this.session = null;
    this.queue = [];
    this.pendingToolCalls.clear();
    this.turnsOutstanding = 0;
    this.draining = null;
    this.wakeAll();
    if (session && !session.ended) {
      await this.bridge.stop(session.id).catch(() => {});
    }
  }

  async dispose(): Promise<void> {
    await this.reset();
    this.removeListener();
  }

  async *runStep(input: StepInput): AsyncGenerator<StepEvent, void, void> {
    if (this.draining) await this.draining;

    const session = await this.bringUpToDate(input);
    const step = session.step + 1;
    const stamp = (): Stamp => {
      session.step = step;
      return { sessionId: session.id, step };
    };

    let aborted = false;
    const onAbort = () => {
      aborted = true;
      this.interrupt(session);
      this.wakeAll();
    };
    if (input.signal?.aborted) onAbort();
    input.signal?.addEventListener("abort", onAbort);

    let usage: AgentUsage = {};
    let authRetries = 0;
    let failure: string | undefined;

    try {
      while (!aborted) {
        const update = await this.next(() => aborted || this.session !== session);
        if (!update) return;

        switch (update.kind) {
          case "agent_message_chunk":
            yield { type: "text", text: update.text, stamp: stamp() };
            break;

          case "agent_thought_chunk":
            yield { type: "reasoning", text: update.text, stamp: stamp() };
            break;

          case "tool_call_request":
            this.pendingToolCalls.set(update.toolCallId, { name: update.name });
            yield {
              type: "tool-call",
              toolCallId: update.toolCallId,
              toolName: update.name,
              input: update.input,
              stamp: stamp(),
            };
            // The agent now waits for the result, which the next step brings.
            yield { type: "finish", reason: "tool-calls", usage };
            return;

          case "usage_update":
            usage = update.usage;
            break;

          case "retry":
            // Claude Code retries a failed request many times over minutes.
            // That helps with a busy server, not with a sign-in that is gone.
            if (update.error === "authentication_failed") {
              authRetries++;
              if (authRetries >= MAX_AUTH_RETRIES && !failure) {
                failure = SIGN_IN_ERROR;
                this.bridge.cancel(session.id).catch(() => {});
              }
            } else {
              authRetries = 0;
            }
            break;

          case "turn_end": {
            this.turnsOutstanding = Math.max(0, this.turnsOutstanding - 1);
            const error = failure ?? (update.stopReason === "error" ? update.error ?? "The agent reported an error." : undefined);
            if (error) {
              yield { type: "error", message: error };
              return;
            }
            // The end of an earlier turn that was still in the queue.
            if (this.turnsOutstanding > 0) break;
            yield { type: "finish", reason: finishReason(update.stopReason), usage };
            return;
          }

          case "session_end":
            yield {
              type: "error",
              message: update.error ?? "The agent session ended unexpectedly.",
            };
            return;
        }
      }
    } finally {
      input.signal?.removeEventListener("abort", onAbort);
    }
  }

  /**
   * Makes sure there is a session that knows everything in `input.messages`,
   * and that it is working on an answer.
   */
  private async bringUpToDate(input: StepInput): Promise<Session> {
    const key = JSON.stringify([input.model ?? null, input.systemPrompt, input.tools]);
    const found = findStamp(input.messages);
    const session = this.session;

    const inStep =
      session &&
      !session.ended &&
      session.key === key &&
      session.step > 0 &&
      found?.stamp.sessionId === session.id &&
      found.stamp.step === session.step &&
      // The answer to the last step sits after everything that step was
      // given. If it does not, the history was rewritten (compacted), and
      // the session remembers things the chat no longer holds.
      found.index >= session.seen;

    if (!inStep) {
      return await this.startOver(input, key);
    }

    const unseen = input.messages.slice(found.index + 1);
    session.seen = input.messages.length;

    if (this.pendingToolCalls.size > 0) {
      await this.answerToolCalls(session, unseen);
      return session;
    }

    const [first] = unseen;
    const only = first && unseen.length === 1 ? userText(first) : undefined;
    const text =
      only ??
      (unseen.length > 0
        ? `${SINCE_LAST}\n\n${renderTranscript(unseen)}\n\n${SEED_OUTRO}`
        : SEED_OUTRO);
    this.turnsOutstanding++;
    await this.sendPrompt(session, text);
    return session;
  }

  /** Starts a new session and tells it the whole conversation so far. */
  private async startOver(input: StepInput, key: string): Promise<Session> {
    await this.reset();

    const { sessionId } = await this.bridge.start({
      agent: this.agent,
      model: input.model,
      systemPrompt: input.systemPrompt,
      tools: input.tools,
    });
    const session: Session = {
      id: sessionId,
      key,
      step: 0,
      seen: input.messages.length,
      ended: false,
    };
    this.session = session;

    const messages = input.messages;
    const last = messages[messages.length - 1];
    const lastText = last ? userText(last) : undefined;
    let text: string;
    if (lastText !== undefined && messages.length === 1) {
      text = lastText;
    } else if (lastText !== undefined) {
      text = `${SEED_INTRO}\n\n${renderTranscript(messages.slice(0, -1))}\n\n${SEED_OUTRO} The user's new message:\n\n${lastText}`;
    } else {
      text = `${SEED_INTRO}\n\n${renderTranscript(messages)}\n\n${SEED_OUTRO}`;
    }

    this.turnsOutstanding = 1;
    await this.sendPrompt(session, text);
    return session;
  }

  private async sendPrompt(session: Session, text: string) {
    try {
      await this.bridge.prompt(session.id, text);
    } catch (e) {
      // A session that ended by itself says why, which beats "unknown session".
      const end = this.queue.find((update) => update.kind === "session_end");
      if (end?.kind === "session_end" && end.error) throw new Error(end.error);
      throw e;
    }
  }

  /**
   * Gives the agent the results of the tool calls it is waiting on. Anything
   * else that happened in the chat meanwhile (the user ran an edited query,
   * or wrote a new message instead of answering) goes along with the last
   * result, since the agent is mid-turn and cannot be sent a message.
   */
  private async answerToolCalls(session: Session, unseen: ModelMessage[]) {
    const results = new Map<string, AgentToolResult>();
    const rest: ModelMessage[] = [];

    for (const message of unseen) {
      if (message.role !== "tool" && message.role !== "assistant") {
        rest.push(message);
        continue;
      }
      const kept = [];
      for (const part of message.content) {
        if (part.type === "tool-result" && this.pendingToolCalls.has(part.toolCallId)) {
          results.set(part.toolCallId, toToolResult(part));
        } else {
          kept.push(part);
        }
      }
      if (kept.length > 0) {
        rest.push({ ...message, content: kept } as ModelMessage);
      }
    }

    const extra = renderTranscript(rest);
    const ids = [...this.pendingToolCalls.keys()];
    this.pendingToolCalls.clear();

    for (const [i, toolCallId] of ids.entries()) {
      let result = results.get(toolCallId) ?? CANCELLED_RESULT;
      if (i === ids.length - 1 && extra) {
        result = {
          ...result,
          content: `${result.content}\n\n${WHILE_WAITING}\n\n${extra}`,
        };
      }
      // If the agent stopped waiting in the meantime, what it did instead
      // is in the queue, and the step reads it from there.
      await this.bridge.toolResult(session.id, toolCallId, result).catch(() => {});
    }
  }

  /** Stops the agent's turn and discards what it still says about it. */
  private interrupt(session: Session) {
    if (this.turnsOutstanding === 0 || session.ended || this.draining) return;
    this.bridge.cancel(session.id).catch(() => {});

    const deadline = Date.now() + DRAIN_TIMEOUT_MS;
    this.draining = (async () => {
      while (this.session === session && this.turnsOutstanding > 0) {
        const update = await this.next(
          () => this.session !== session || Date.now() > deadline,
          deadline - Date.now(),
        );
        if (!update) break;
        if (update.kind === "turn_end") {
          this.turnsOutstanding = Math.max(0, this.turnsOutstanding - 1);
        }
        if (update.kind === "session_end") break;
      }
    })().finally(() => {
      this.draining = null;
    });
  }

  /**
   * The next update, in order. Resolves with undefined once `stop` says so
   * (checked whenever something happens, and when `timeoutMs` runs out).
   */
  private async next(
    stop: () => boolean,
    timeoutMs?: number,
  ): Promise<AgentUpdate | undefined> {
    for (;;) {
      if (stop()) return undefined;
      const update = this.queue.shift();
      if (update) return update;
      await new Promise<void>((resolve) => {
        const timer =
          timeoutMs === undefined ? undefined : setTimeout(() => waker(), Math.max(0, timeoutMs));
        const waker = () => {
          clearTimeout(timer);
          this.wakers.delete(waker);
          resolve();
        };
        this.wakers.add(waker);
      });
    }
  }

  private wakeAll() {
    for (const waker of [...this.wakers]) waker();
  }
}

function finishReason(reason: AgentStopReason): "stop" | "length" | "content-filter" {
  if (reason === "max_tokens") return "length";
  if (reason === "refusal") return "content-filter";
  return "stop";
}
