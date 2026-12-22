/**
 * The agent provider behind the real chat: the AI SDK's Chat, its stream of
 * UI messages, the conversion back to model messages, tool execution and
 * approvals. What these tests are for is the hand-over between two requests
 * of one chat, which only works if the session stamp survives that trip.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Chat } from "@ai-sdk/vue";
import { DefaultChatTransport, tool, type ToolSet } from "ai";
import { z } from "zod/v3";
import { createPinia, setActivePinia } from "pinia";
import { AgentConversation } from "../../src/agent/AgentConversation";
import { ClaudeCodeProvider } from "../../src/providers/ClaudeCodeProvider";
import { lastAssistantMessageIsCompleteWithApprovedResponses } from "../../src/utils/last-assistant-message-is-complete-with-approved-responses";
import type { UIMessage } from "../../src/types";
import { FakeBridge } from "./fakeBridge";

vi.mock("@beekeeperstudio/plugin", () => ({
  log: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
  request: vi.fn(),
  addNotificationListener: vi.fn(),
  removeNotificationListener: vi.fn(),
  appStorage: { getItem: vi.fn(async () => null), setItem: vi.fn() },
}));

const queries: string[] = [];

const tools = {
  get_tables: tool({
    description: "Get a list of all tables in the current database",
    inputSchema: z.object({ schema: z.string().nullish() }),
    needsApproval: false,
    execute: async () => JSON.stringify(["users", "orders"]),
  }),
  run_query: tool({
    description: "Run a SQL query and get the results",
    inputSchema: z.object({ query: z.string() }),
    needsApproval: true,
    execute: async ({ query }) => {
      queries.push(query);
      return JSON.stringify({ rows: [{ count: 3 }] });
    },
  }),
} satisfies ToolSet;

function setup(options: { modelId?: () => string; system?: () => string } = {}) {
  const bridge = new FakeBridge();
  const provider = new ClaudeCodeProvider(
    new AgentConversation(bridge, "claude-code"),
  );

  class Transport extends DefaultChatTransport<UIMessage> {
    protected fetch = async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(init!.body as string) as { messages: UIMessage[] };
      return provider.stream({
        modelId: options.modelId?.() ?? "claude-code:sonnet",
        messages: body.messages,
        signal: init!.signal ?? undefined,
        tools,
        systemPrompt: options.system?.() ?? "You help with a database.",
      });
    };
  }

  const chat = new Chat<UIMessage>({
    transport: new Transport(),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovedResponses,
  });

  return { bridge, chat };
}

function texts(message: UIMessage | undefined): string[] {
  return (message?.parts ?? []).flatMap((part) =>
    part.type === "text" ? [part.text] : [],
  );
}

function toolPart(message: UIMessage | undefined, type: string): any {
  return message?.parts.find((part) => part.type === type);
}

async function settled(chat: Chat<UIMessage>) {
  await vi.waitFor(() => {
    if (chat.status === "submitted" || chat.status === "streaming") {
      throw new Error(`still ${chat.status}`);
    }
  });
}

beforeEach(() => {
  setActivePinia(createPinia());
  queries.length = 0;
});

describe("a chat with an agent", () => {
  it("starts a session with the model, the instructions and the tools", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "Hello." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];

    await chat.sendMessage({ text: "hi" });

    expect(bridge.sessions).toHaveLength(1);
    expect(bridge.last.options.agent).toBe("claude-code");
    expect(bridge.last.options.model).toBe("sonnet");
    expect(bridge.last.options.systemPrompt).toBe("You help with a database.");
    expect(bridge.last.options.tools.map((t) => t.name)).toEqual([
      "get_tables",
      "run_query",
    ]);
    expect(bridge.last.options.tools[1]!.inputSchema).toMatchObject({
      type: "object",
      properties: { query: { type: "string" } },
    });
    expect(bridge.last.prompts).toEqual(["hi"]);
    expect(texts(chat.messages[1])).toEqual(["Hello."]);
    expect(chat.messages[1]!.metadata).toMatchObject({
      providerId: "claudeCode",
      modelId: "claude-code:sonnet",
    });
  });

  it("runs a tool the agent asks for and gives it the result", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "Looking." },
      { kind: "tool_call_request", toolCallId: "t1", name: "get_tables", input: {} },
    ];
    bridge.onToolResult = () => [
      { kind: "agent_message_chunk", text: "Two tables." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];

    await chat.sendMessage({ text: "list the tables" });

    expect(bridge.sessions).toHaveLength(1);
    expect(bridge.last.prompts).toEqual(["list the tables"]);
    expect(bridge.last.toolResults).toEqual([
      { toolCallId: "t1", result: { content: '["users","orders"]' } },
    ]);
    const answer = chat.messages[1];
    expect(texts(answer)).toEqual(["Looking.", "Two tables."]);
    expect(toolPart(answer, "tool-get_tables")).toMatchObject({
      state: "output-available",
      toolCallId: "t1",
      output: '["users","orders"]',
    });
  });

  it("sends only the new message to a session that knows the rest", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "Looking." },
      { kind: "tool_call_request", toolCallId: "t1", name: "get_tables", input: {} },
    ];
    bridge.onToolResult = () => [
      { kind: "agent_thought_chunk", text: "Counting." },
      { kind: "agent_message_chunk", text: "Two tables." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    await chat.sendMessage({ text: "list the tables" });

    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "Any time." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    await chat.sendMessage({ text: "thanks" });

    expect(bridge.sessions).toHaveLength(1);
    expect(bridge.last.prompts).toEqual(["list the tables", "thanks"]);
    expect(texts(chat.messages[3])).toEqual(["Any time."]);
  });

  it("waits for approval, then runs the query and answers the agent", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      {
        kind: "tool_call_request",
        toolCallId: "t1",
        name: "run_query",
        input: { query: "select count(*) from users" },
      },
    ];
    bridge.onToolResult = () => [
      { kind: "agent_message_chunk", text: "Three users." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];

    await chat.sendMessage({ text: "how many users?" });

    const waiting = toolPart(chat.messages[1], "tool-run_query");
    expect(waiting.state).toBe("approval-requested");
    expect(queries).toEqual([]);
    expect(bridge.last.toolResults).toEqual([]);

    await chat.addToolApprovalResponse({ id: waiting.approval.id, approved: true });
    await vi.waitFor(() => expect(texts(chat.messages[1])).toEqual(["Three users."]));
    await settled(chat);

    expect(queries).toEqual(["select count(*) from users"]);
    expect(bridge.sessions).toHaveLength(1);
    expect(bridge.last.prompts).toEqual(["how many users?"]);
    expect(bridge.last.toolResults).toEqual([
      {
        toolCallId: "t1",
        result: { content: '{"rows":[{"count":3}]}' },
      },
    ]);
  });

  it("tells the agent about a rejected query along with what the user wrote next", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      {
        kind: "tool_call_request",
        toolCallId: "t1",
        name: "run_query",
        input: { query: "delete from users" },
      },
    ];
    await chat.sendMessage({ text: "clean up" });
    const waiting = toolPart(chat.messages[1], "tool-run_query");

    // What the AI Shell does when the user rejects a query.
    await chat.addToolApprovalResponse({
      id: waiting.approval.id,
      approved: false,
      reason: "User rejected",
    });
    await chat.addToolOutput({
      toolCallId: "t1",
      tool: "run_query",
      state: "output-error",
      errorText: "User rejected",
    });
    await settled(chat);
    expect(bridge.last.toolResults).toEqual([]);

    bridge.onToolResult = () => [
      { kind: "agent_message_chunk", text: "Understood." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    await chat.sendMessage({ text: "only the inactive ones" });

    expect(queries).toEqual([]);
    expect(bridge.sessions).toHaveLength(1);
    expect(bridge.last.prompts).toEqual(["clean up"]);
    expect(bridge.last.toolResults).toHaveLength(1);
    const { toolCallId, result } = bridge.last.toolResults[0]!;
    expect(toolCallId).toBe("t1");
    expect(result.isError).toBe(true);
    expect(result.content).toContain("User rejected");
    expect(result.content).toContain("While this tool call was waiting:");
    expect(result.content).toContain("User: only the inactive ones");
    expect(texts(chat.messages[3])).toEqual(["Understood."]);
  });

  it("passes on a query the user edited and ran instead", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      {
        kind: "tool_call_request",
        toolCallId: "t1",
        name: "run_query",
        input: { query: "select * from users" },
      },
    ];
    await chat.sendMessage({ text: "show users" });
    const waiting = toolPart(chat.messages[1], "tool-run_query");
    await chat.addToolApprovalResponse({
      id: waiting.approval.id,
      approved: false,
      reason: "User rejected",
    });
    await chat.addToolOutput({
      toolCallId: "t1",
      tool: "run_query",
      state: "output-error",
      errorText: "User rejected",
    });

    // The messages the AI Shell adds after running the edited query itself.
    chat.messages = [
      ...chat.messages,
      {
        id: "edited",
        role: "user",
        parts: [
          {
            type: "data-editedQuery",
            data: { query: "select * from users limit 5", targetToolCallId: "t1" },
          },
        ],
      },
      {
        id: "replacement",
        role: "assistant",
        parts: [
          { type: "step-start" },
          { type: "data-toolReplacement", data: { targetToolCallId: "t1" } },
          {
            type: "tool-run_query",
            state: "output-available",
            toolCallId: "t2",
            input: { query: "select * from users limit 5" },
            output: '{"rows":[{"id":1}]}',
          },
        ],
      },
    ];

    bridge.onToolResult = () => [
      { kind: "agent_message_chunk", text: "Here they are." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    await chat.sendMessage();

    expect(bridge.sessions).toHaveLength(1);
    expect(bridge.last.toolResults).toHaveLength(1);
    const { result } = bridge.last.toolResults[0]!;
    expect(result.isError).toBe(true);
    expect(result.content).toContain("User rejected");
    expect(result.content).toContain("select * from users limit 5");
    expect(result.content).toContain('{"rows":[{"id":1}]}');
    expect(texts(chat.messages[chat.messages.length - 1])).toContain(
      "Here they are.",
    );
  });

  it("interrupts the agent when the user stops the answer", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [{ kind: "agent_message_chunk", text: "Let me think" }];

    const sending = chat.sendMessage({ text: "a long question" });
    await vi.waitFor(() => expect(texts(chat.messages[1])).toEqual(["Let me think"]));
    await chat.stop();
    await sending;

    expect(bridge.last.cancels).toBe(1);

    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "Short answer." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    await chat.sendMessage({ text: "shorter please" });

    expect(bridge.sessions).toHaveLength(1);
    expect(bridge.last.prompts).toEqual(["a long question", "shorter please"]);
    expect(texts(chat.messages[3])).toEqual(["Short answer."]);
  });

  it("starts a new session with the story so far when the model changes", async () => {
    let modelId = "claude-code:sonnet";
    const { bridge, chat } = setup({ modelId: () => modelId });
    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "It has 3 rows." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    await chat.sendMessage({ text: "how big is users?" });

    modelId = "claude-code:opus";
    await chat.sendMessage({ text: "and orders?" });

    expect(bridge.sessions).toHaveLength(2);
    expect(bridge.sessions[0]!.stopped).toBe(true);
    expect(bridge.last.options.model).toBe("opus");
    expect(bridge.last.prompts).toHaveLength(1);
    const seed = bridge.last.prompts[0]!;
    expect(seed).toContain("User: how big is users?");
    expect(seed).toContain("Assistant: It has 3 rows.");
    expect(seed.endsWith("and orders?")).toBe(true);
  });

  it("starts over when the history was compacted", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "An answer." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    await chat.sendMessage({ text: "first question" });
    await chat.sendMessage({ text: "summarise this conversation" });

    // Compacting keeps the summary and drops what came before it.
    chat.messages = [chat.messages[chat.messages.length - 1]!];
    await chat.sendMessage({ text: "next question" });

    expect(bridge.sessions).toHaveLength(2);
    const seed = bridge.last.prompts[0]!;
    expect(seed).toContain("Assistant: An answer.");
    expect(seed).not.toContain("first question");
    expect(seed.endsWith("next question")).toBe(true);
  });

  it("starts over when the last answer is regenerated", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      { kind: "agent_message_chunk", text: "An answer." },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    await chat.sendMessage({ text: "a question" });
    await chat.regenerate();

    expect(bridge.sessions).toHaveLength(2);
    expect(bridge.last.prompts).toEqual(["a question"]);
    expect(chat.messages).toHaveLength(2);
  });

  it("shows the agent's error", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      { kind: "turn_end", stopReason: "error", error: "API Error: 529 Overloaded" },
    ];

    await chat.sendMessage({ text: "hi" });

    expect(chat.status).toBe("error");
    expect(chat.error?.message).toBe("API Error: 529 Overloaded");
  });

  it("says where to sign in when the agent is signed out", async () => {
    const { bridge, chat } = setup();
    bridge.onPrompt = () => [
      {
        kind: "turn_end",
        stopReason: "error",
        error: "Not logged in · Please run /login",
      },
    ];

    await chat.sendMessage({ text: "hi" });

    expect(chat.error?.message).toBe(
      "Claude Code is signed out. Sign in under Settings, Providers, then send the message again.",
    );
  });

  it("shows why a session could not start", async () => {
    const { bridge, chat } = setup();
    bridge.startError = new Error("Claude Code was not found on this computer.");

    await chat.sendMessage({ text: "hi" });

    expect(chat.status).toBe("error");
    expect(chat.error?.message).toBe(
      "Claude Code was not found on this computer.",
    );
  });
});
