import { describe, expect, it, vi } from "vitest";
import {
  AgentConversation,
  type StepEvent,
  type StepInput,
} from "../../src/agent/AgentConversation";
import type { ModelMessage } from "../../src/agent/sdkTypes";
import { FakeBridge } from "./fakeBridge";

const user = (text: string): ModelMessage => ({
  role: "user",
  content: [{ type: "text", text }],
});

function input(messages: ModelMessage[], extra: Partial<StepInput> = {}): StepInput {
  return { model: "sonnet", systemPrompt: "Be brief.", tools: [], messages, ...extra };
}

async function collect(events: AsyncGenerator<StepEvent>): Promise<StepEvent[]> {
  const all: StepEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

/** The history after a step, as the chat would hand it back. */
function withAnswer(messages: ModelMessage[], events: StepEvent[]): ModelMessage[] {
  const content: any[] = [];
  for (const event of events) {
    const providerOptions = "stamp" in event ? { beekeeperAgent: event.stamp } : undefined;
    if (event.type === "text") {
      content.push({ type: "text", text: event.text, providerOptions });
    } else if (event.type === "tool-call") {
      content.push({
        type: "tool-call",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        input: event.input,
        providerOptions,
      });
    }
  }
  return [...messages, { role: "assistant", content }];
}

describe("AgentConversation", () => {
  it("stamps what the agent says with the session and the step", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    bridge.onPrompt = () => [
      { kind: "agent_thought_chunk", text: "Hm." },
      { kind: "agent_message_chunk", text: "Hello." },
      { kind: "usage_update", usage: { inputTokens: 12, outputTokens: 3 } },
      { kind: "turn_end", stopReason: "end_turn" },
    ];

    const events = await collect(conversation.runStep(input([user("hi")])));

    const stamp = { sessionId: "session-1", step: 1 };
    expect(events).toEqual([
      { type: "reasoning", text: "Hm.", stamp },
      { type: "text", text: "Hello.", stamp },
      { type: "finish", reason: "stop", usage: { inputTokens: 12, outputTokens: 3 } },
    ]);
  });

  it("gives a new session an older chat as a transcript", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    bridge.onPrompt = () => [{ kind: "turn_end", stopReason: "end_turn" }];
    const history: ModelMessage[] = [
      user("how many users?"),
      {
        role: "assistant",
        content: [
          { type: "text", text: "Checking." },
          { type: "tool-call", toolCallId: "x", toolName: "run_query", input: { query: "select 1" } },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "x",
            toolName: "run_query",
            output: { type: "text", value: "[[1]]" },
          },
        ],
      },
      { role: "assistant", content: [{ type: "text", text: "One." }] },
      user("and orders?"),
    ];

    await collect(conversation.runStep(input(history)));

    expect(bridge.last.prompts).toEqual([
      [
        "This conversation is continued from an earlier session. What was said so far:",
        "User: how many users?",
        "Assistant: Checking.",
        'Assistant called the tool run_query with: {"query":"select 1"}',
        "Result of run_query: [[1]]",
        "Assistant: One.",
        "Continue from here. The user's new message:",
        "and orders?",
      ].join("\n\n"),
    ]);
  });

  it("does not read a message that starts with a slash as anything but text", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    bridge.onPrompt = () => [{ kind: "turn_end", stopReason: "end_turn" }];

    await collect(conversation.runStep(input([user("/clear")])));

    // The app puts the text out of a command's reach. Here it goes as written.
    expect(bridge.last.prompts).toEqual(["/clear"]);
  });

  it("answers a tool call the chat has no result for as cancelled", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    bridge.onPrompt = () => [
      { kind: "tool_call_request", toolCallId: "t1", name: "run_query", input: {} },
    ];
    const first = [user("go")];
    const events = await collect(conversation.runStep(input(first)));

    bridge.onToolResult = () => [{ kind: "turn_end", stopReason: "end_turn" }];
    const next = [...withAnswer(first, events), user("never mind")];
    await collect(conversation.runStep(input(next)));

    expect(bridge.sessions).toHaveLength(1);
    expect(bridge.last.toolResults).toEqual([
      {
        toolCallId: "t1",
        result: {
          content:
            "The tool call was cancelled.\n\nWhile this tool call was waiting:\n\nUser: never mind",
          isError: true,
        },
      },
    ]);
  });

  it("forgets a tool call the agent stopped waiting for", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    bridge.onPrompt = () => [
      { kind: "tool_call_request", toolCallId: "t1", name: "run_query", input: {} },
    ];
    const first = [user("go")];
    const events = await collect(conversation.runStep(input(first)));

    // The agent gave up on the call and ended its turn by itself.
    bridge.emit("session-1", { kind: "tool_call_cancelled", toolCallId: "t1" });
    bridge.emit("session-1", { kind: "turn_end", stopReason: "end_turn" });

    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "Yes?" },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    const next = [...withAnswer(first, events), user("still there?")];
    const answer = await collect(conversation.runStep(input(next)));

    expect(bridge.last.toolResults).toEqual([]);
    expect(bridge.last.prompts).toEqual(["go", "still there?"]);
    expect(answer.map((e) => e.type)).toEqual(["text", "finish"]);
  });

  it("stops waiting when sign-in keeps failing", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    const retry = (attempt: number) => ({
      kind: "retry" as const,
      attempt,
      maxRetries: 10,
      delayMs: 1000,
      error: "authentication_failed",
      status: 401,
    });
    bridge.onPrompt = () => [retry(1), retry(2), retry(3)];

    const events = await collect(conversation.runStep(input([user("hi")])));

    expect(bridge.last.cancels).toBe(1);
    expect(events).toEqual([
      {
        type: "error",
        message:
          "The agent could not sign in. Its sign-in may have expired. Sign in again in the AI Shell settings, under Providers.",
      },
    ]);
  });

  it("keeps waiting through retries for a busy server", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    const retry = (attempt: number) => ({
      kind: "retry" as const,
      attempt,
      maxRetries: 10,
      delayMs: 1000,
      error: "rate_limit",
      status: 429,
    });
    bridge.onPrompt = () => [
      retry(1),
      retry(2),
      retry(3),
      retry(4),
      { kind: "agent_message_chunk", text: "Here." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];

    const events = await collect(conversation.runStep(input([user("hi")])));

    expect(bridge.last.cancels).toBe(0);
    expect(events.map((e) => e.type)).toEqual(["text", "finish"]);
  });

  it("reports a session that ends in the middle of an answer", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "Half an" },
      { kind: "session_end", error: "Claude Code stopped unexpectedly (exit code 1)." },
    ];

    const events = await collect(conversation.runStep(input([user("hi")])));

    expect(events[events.length - 1]).toEqual({
      type: "error",
      message: "Claude Code stopped unexpectedly (exit code 1).",
    });

    // The next message gets a new session, with the story so far.
    bridge.onPrompt = () => [{ kind: "turn_end", stopReason: "end_turn" }];
    const next = [...withAnswer([user("hi")], events), user("again")];
    await collect(conversation.runStep(input(next)));
    expect(bridge.sessions).toHaveLength(2);
    expect(bridge.last.prompts[0]).toContain("Assistant: Half an");
  });

  it("maps the reasons an agent stops", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");

    bridge.onPrompt = () => [{ kind: "turn_end", stopReason: "max_tokens" }];
    const cut = await collect(conversation.runStep(input([user("one")])));
    expect(cut).toEqual([{ type: "finish", reason: "length", usage: {} }]);

    bridge.onPrompt = () => [{ kind: "turn_end", stopReason: "refusal" }];
    const refused = await collect(conversation.runStep(input([user("two")])));
    expect(refused).toEqual([{ type: "finish", reason: "content-filter", usage: {} }]);
  });

  it("ends the session when it is reset, and starts another when needed", async () => {
    const bridge = new FakeBridge();
    const conversation = new AgentConversation(bridge, "claude-code");
    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "Hi." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    const first = [user("hi")];
    const events = await collect(conversation.runStep(input(first)));

    await conversation.reset();
    expect(bridge.sessions[0]!.stopped).toBe(true);

    await collect(conversation.runStep(input([...withAnswer(first, events), user("more")])));
    expect(bridge.sessions).toHaveLength(2);
  });

  it("does not listen any more once disposed", async () => {
    const bridge = new FakeBridge();
    const removed = vi.fn();
    const onUpdate = bridge.onUpdate.bind(bridge);
    bridge.onUpdate = (listener) => {
      const remove = onUpdate(listener);
      return () => {
        removed();
        remove();
      };
    };
    const conversation = new AgentConversation(bridge, "claude-code");

    await conversation.dispose();

    expect(removed).toHaveBeenCalledTimes(1);
  });
});
