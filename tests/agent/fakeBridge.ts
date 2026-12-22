import type {
  AgentBridgeClient,
  AgentStartOptions,
  AgentToolResult,
  AgentUpdate,
} from "../../src/agent/types";

export interface FakeSession {
  id: string;
  options: AgentStartOptions;
  prompts: string[];
  toolResults: { toolCallId: string; result: AgentToolResult }[];
  cancels: number;
  stopped: boolean;
}

type Listener = (event: { sessionId: string; update: AgentUpdate }) => void;

/**
 * Stands in for the app's agent bridge. A test says what the agent does
 * when it is prompted or handed a tool result, as a list of updates.
 */
export class FakeBridge implements AgentBridgeClient {
  readonly sessions: FakeSession[] = [];
  private readonly listeners = new Set<Listener>();

  /** What the agent says to each prompt, in order. */
  onPrompt: ((session: FakeSession, text: string) => AgentUpdate[]) | null = null;
  /** What the agent says once it has a tool result. */
  onToolResult:
    | ((
        session: FakeSession,
        toolCallId: string,
        result: AgentToolResult,
      ) => AgentUpdate[])
    | null = null;
  /** What the agent says when its turn is cancelled. */
  onCancel: ((session: FakeSession) => AgentUpdate[]) | null = (
    _session,
  ) => [{ kind: "turn_end", stopReason: "cancelled" }];
  startError: Error | null = null;

  get last(): FakeSession {
    const session = this.sessions[this.sessions.length - 1];
    if (!session) throw new Error("No session was started");
    return session;
  }

  emit(sessionId: string, ...updates: AgentUpdate[]) {
    for (const update of updates) {
      for (const listener of [...this.listeners]) {
        listener({ sessionId, update });
      }
    }
  }

  /** Like the app: updates arrive after the request that caused them. */
  private later(session: FakeSession, updates: AgentUpdate[] | undefined) {
    if (!updates?.length) return;
    setTimeout(() => this.emit(session.id, ...updates), 0);
  }

  private find(sessionId: string): FakeSession {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session || session.stopped) {
      throw new Error(`Unknown session ${sessionId}`);
    }
    return session;
  }

  async start(options: AgentStartOptions) {
    if (this.startError) throw this.startError;
    const session: FakeSession = {
      id: `session-${this.sessions.length + 1}`,
      options,
      prompts: [],
      toolResults: [],
      cancels: 0,
      stopped: false,
    };
    this.sessions.push(session);
    return { sessionId: session.id };
  }

  async prompt(sessionId: string, text: string) {
    const session = this.find(sessionId);
    session.prompts.push(text);
    this.later(session, this.onPrompt?.(session, text));
  }

  async cancel(sessionId: string) {
    const session = this.find(sessionId);
    session.cancels++;
    this.later(session, this.onCancel?.(session));
  }

  async toolResult(
    sessionId: string,
    toolCallId: string,
    result: AgentToolResult,
  ) {
    const session = this.find(sessionId);
    session.toolResults.push({ toolCallId, result });
    this.later(session, this.onToolResult?.(session, toolCallId, result));
  }

  async stop(sessionId: string) {
    const session = this.find(sessionId);
    session.stopped = true;
    this.emit(sessionId, { kind: "session_end" });
  }

  onUpdate(listener: Listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
