import type {
  GenerateResult,
  LanguageModelV3,
  LanguageModelV3CallOptions,
  ModelUsage,
  ProviderMetadata,
  StreamPart,
  StreamResult,
} from "./sdkTypes";
import {
  STAMP_KEY,
  type AgentConversation,
  type Stamp,
  type StepEvent,
} from "./AgentConversation";
import type { AgentToolDefinition, AgentUsage } from "./types";

function toUsage(usage: AgentUsage): ModelUsage {
  const cached = usage.cachedInputTokens;
  return {
    inputTokens: {
      total: usage.inputTokens,
      noCache:
        usage.inputTokens === undefined
          ? undefined
          : usage.inputTokens - (cached ?? 0),
      cacheRead: cached,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: usage.outputTokens,
      text: undefined,
      reasoning: undefined,
    },
  };
}

function metadata(stamp: Stamp): ProviderMetadata {
  return { [STAMP_KEY]: { sessionId: stamp.sessionId, step: stamp.step } };
}

/**
 * Presents an agent session to the AI SDK as a language model, so that the
 * rest of the AI Shell (streaming, tool cards, approvals, saved history)
 * works with an agent exactly as it does with an API.
 *
 * One call to `doStream` is one step of an `AgentConversation`: the agent's
 * words up to its next tool call or the end of its turn. The SDK runs the
 * tool (asking the user first when the tool needs approval) and calls again
 * with the result in the history.
 */
export class AgentLanguageModel implements LanguageModelV3 {
  readonly specificationVersion = "v3";
  readonly supportedUrls = {};
  readonly provider: string;
  readonly modelId: string;

  constructor(
    private readonly options: {
      provider: string;
      modelId: string;
      conversation: AgentConversation;
    },
  ) {
    this.provider = options.provider;
    this.modelId = options.modelId;
  }

  async doGenerate(): Promise<GenerateResult> {
    throw new Error("An agent can only answer in a conversation.");
  }

  async doStream(
    options: LanguageModelV3CallOptions,
  ): Promise<StreamResult> {
    const systemPrompt = options.prompt
      .flatMap((message) => (message.role === "system" ? [message.content] : []))
      .join("\n\n");
    const tools: AgentToolDefinition[] = (options.tools ?? []).flatMap((tool) =>
      tool.type === "function"
        ? [
            {
              name: tool.name,
              description: tool.description ?? "",
              inputSchema: tool.inputSchema as Record<string, unknown>,
            },
          ]
        : [],
    );

    const events = this.options.conversation.runStep({
      model: this.modelId,
      systemPrompt,
      messages: options.prompt.filter((message) => message.role !== "system"),
      tools,
      signal: options.abortSignal,
    });

    let partCount = 0;
    let open: { type: "text" | "reasoning"; id: string } | null = null;
    let finished = false;

    const close = (controller: ReadableStreamDefaultController<StreamPart>) => {
      if (!open) return;
      controller.enqueue({ type: `${open.type}-end`, id: open.id });
      open = null;
    };

    const write = (
      controller: ReadableStreamDefaultController<StreamPart>,
      event: StepEvent,
    ) => {
      switch (event.type) {
        case "text":
        case "reasoning":
          if (open?.type !== event.type) {
            close(controller);
            open = { type: event.type, id: `${event.type}-${++partCount}` };
            controller.enqueue({
              type: `${event.type}-start`,
              id: open.id,
              providerMetadata: metadata(event.stamp),
            });
          }
          controller.enqueue({
            type: `${event.type}-delta`,
            id: open.id,
            delta: event.text,
          });
          break;

        case "tool-call":
          close(controller);
          controller.enqueue({
            type: "tool-call",
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            input: JSON.stringify(event.input ?? {}),
            providerMetadata: metadata(event.stamp),
          });
          break;

        case "error":
          close(controller);
          finished = true;
          controller.enqueue({ type: "error", error: new Error(event.message) });
          controller.enqueue({
            type: "finish",
            finishReason: { unified: "error", raw: undefined },
            usage: toUsage({}),
          });
          break;

        case "finish":
          close(controller);
          finished = true;
          controller.enqueue({
            type: "finish",
            finishReason: { unified: event.reason, raw: undefined },
            usage: toUsage(event.usage),
          });
          break;
      }
    };

    const stream = new ReadableStream<StreamPart>({
      start(controller) {
        controller.enqueue({ type: "stream-start", warnings: [] });
      },
      async pull(controller) {
        try {
          const next = await events.next();
          if (!next.done) {
            write(controller, next.value);
            return;
          }
          // Interrupted: there is nothing more to say about this step.
          if (!finished) {
            close(controller);
            controller.enqueue({
              type: "finish",
              finishReason: { unified: "other", raw: undefined },
              usage: toUsage({}),
            });
          }
          controller.close();
        } catch (e) {
          controller.error(e);
        }
      },
      cancel() {
        events.return().catch(() => {});
      },
    });

    return { stream };
  }
}
