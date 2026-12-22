/**
 * The app's agent bridge, as this plugin sees it. The bridge lets the AI
 * Shell hold a conversation with a coding agent installed on the computer
 * (Claude Code), signed in by the person using it. These types mirror
 * `src/services/agent/types.ts` in the app.
 */

export interface AgentModel {
  id: string;
  name: string;
}

export interface AgentInfo {
  id: string;
  name: string;
  models: AgentModel[];
}

export type AgentAvailability =
  | "ready"
  | "not_installed"
  | "signed_out"
  | "unsupported"
  | "disabled"
  | "error";

export interface AgentStatus {
  agent: string;
  availability: AgentAvailability;
  version?: string;
  executablePath?: string;
  authMethod?: string;
  account?: {
    email?: string;
    organization?: string;
    plan?: string;
  };
  message?: string;
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface AgentToolResult {
  content: string;
  isError?: boolean;
}

export interface AgentStartOptions {
  agent: string;
  model?: string;
  systemPrompt?: string;
  tools: AgentToolDefinition[];
}

export type AgentStopReason =
  | "end_turn"
  | "max_tokens"
  | "max_turn_requests"
  | "refusal"
  | "cancelled"
  | "error";

export interface AgentUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
}

export type AgentUpdate =
  | { kind: "agent_message_chunk"; text: string }
  | { kind: "agent_thought_chunk"; text: string }
  | { kind: "tool_call_request"; toolCallId: string; name: string; input: unknown }
  | { kind: "tool_call_cancelled"; toolCallId: string }
  | { kind: "usage_update"; usage: AgentUsage }
  | {
      kind: "retry";
      attempt: number;
      maxRetries: number;
      delayMs: number;
      error: string;
      status?: number;
    }
  | { kind: "turn_end"; stopReason: AgentStopReason; error?: string }
  | { kind: "session_end"; error?: string };

/** What the conversation needs from the bridge. Faked in tests. */
export interface AgentBridgeClient {
  start(options: AgentStartOptions): Promise<{ sessionId: string }>;
  prompt(sessionId: string, text: string): Promise<void>;
  cancel(sessionId: string): Promise<void>;
  toolResult(
    sessionId: string,
    toolCallId: string,
    result: AgentToolResult,
  ): Promise<void>;
  stop(sessionId: string): Promise<void>;
  /** Returns a function that removes the listener. */
  onUpdate(
    listener: (event: { sessionId: string; update: AgentUpdate }) => void,
  ): () => void;
}
