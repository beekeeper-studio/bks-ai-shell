import { AgentConversation } from "./AgentConversation";
import { agentBridge } from "./bridge";

/**
 * A tab is one chat, and the agent session behind it has to outlive the
 * requests the chat is made of. So the conversation is kept here, one per
 * agent, for as long as the tab lives.
 */
const conversations = new Map<string, AgentConversation>();

export function tabConversation(agent: string): AgentConversation {
  let conversation = conversations.get(agent);
  if (!conversation) {
    conversation = new AgentConversation(agentBridge, agent);
    conversations.set(agent, conversation);
  }
  return conversation;
}

/** Ends the agent's session, if it has one. The next message starts another. */
export async function endTabConversation(agent: string): Promise<void> {
  await conversations.get(agent)?.reset();
}
