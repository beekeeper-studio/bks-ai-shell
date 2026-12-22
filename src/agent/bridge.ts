import {
  addNotificationListener,
  removeNotificationListener,
  request,
} from "@beekeeperstudio/plugin";
import type {
  AgentBridgeClient,
  AgentInfo,
  AgentStartOptions,
  AgentStatus,
  AgentToolResult,
  AgentUpdate,
} from "./types";

/**
 * - `available`: the app has the bridge and lets this plugin use it.
 * - `unsupported`: the app is older than the bridge.
 * - `denied`: the app has the bridge, but this is not the copy of the AI
 *   Shell that shipped with it (for example one installed by hand).
 */
export type AgentSupport = "available" | "unsupported" | "denied";

// The agent requests are newer than the types of @beekeeperstudio/plugin.
const send = request as unknown as (raw: {
  name: string;
  args: unknown;
}) => Promise<any>;
const listen = addNotificationListener as unknown as (
  name: string,
  handler: (args: any) => void,
) => void;
const unlisten = removeNotificationListener as unknown as (
  name: string,
  handler: (args: any) => void,
) => void;

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String((e as any)?.message ?? e);
}

/** Finds out whether agents can be used, and which. */
export async function detectAgents(): Promise<{
  support: AgentSupport;
  agents: AgentInfo[];
}> {
  try {
    const agents: AgentInfo[] = await send({ name: "agent.list", args: {} });
    return { support: "available", agents: agents ?? [] };
  } catch (e) {
    const message = errorMessage(e);
    if (message.includes("Permission denied")) {
      return { support: "denied", agents: [] };
    }
    // "Unknown request" from an app that has no bridge, or anything else
    // that leaves it unusable.
    return { support: "unsupported", agents: [] };
  }
}

export function getAgentStatus(
  agent: string,
  options: { refresh?: boolean } = {},
): Promise<AgentStatus> {
  return send({
    name: "agent.status",
    args: { agent, refresh: !!options.refresh },
  });
}

/**
 * Runs the agent's own sign-in. Resolves when it is over, with the status
 * afterwards. `onUrl` gets the page the agent opened, if it printed one.
 */
export async function loginAgent(
  agent: string,
  onUrl: (url: string) => void,
): Promise<AgentStatus> {
  const handler = (args: { agent: string; url?: string }) => {
    if (args.agent === agent && args.url) onUrl(args.url);
  };
  listen("agent.loginUpdate", handler);
  try {
    return await send({ name: "agent.login", args: { agent } });
  } finally {
    unlisten("agent.loginUpdate", handler);
  }
}

export function cancelAgentLogin(agent: string): Promise<void> {
  return send({ name: "agent.cancelLogin", args: { agent } });
}

export const agentBridge: AgentBridgeClient = {
  start(options: AgentStartOptions) {
    return send({ name: "agent.start", args: options });
  },
  prompt(sessionId: string, text: string) {
    return send({ name: "agent.prompt", args: { sessionId, text } });
  },
  cancel(sessionId: string) {
    return send({ name: "agent.cancel", args: { sessionId } });
  },
  toolResult(sessionId: string, toolCallId: string, result: AgentToolResult) {
    return send({
      name: "agent.toolResult",
      args: { sessionId, toolCallId, result },
    });
  },
  stop(sessionId: string) {
    return send({ name: "agent.stop", args: { sessionId } });
  },
  onUpdate(listener: (event: { sessionId: string; update: AgentUpdate }) => void) {
    listen("agent.update", listener);
    return () => unlisten("agent.update", listener);
  },
};
