import type { LanguageModel } from "ai";
import { BaseProvider } from "./BaseProvider";
import {
  type AvailableProviders,
  claudeCodeAgentId,
  type ModelInfo,
  providerConfigs,
} from "@/config";
import type { AgentConversation } from "@/agent/AgentConversation";
import { AgentLanguageModel } from "@/agent/AgentLanguageModel";
import { tabConversation } from "@/agent/conversation";
import { useAgentStore } from "@/stores/agent";

const MODEL_PREFIX = "claude-code:";
const MAX_TITLE_LENGTH = 30;

/** Shortens the user's first words to something that fits a tab. */
export function titleFromText(text: string): string {
  const words = text.replace(/\s+/g, " ").trim();
  if (words.length <= MAX_TITLE_LENGTH) return words;
  const cut = words.slice(0, MAX_TITLE_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 10 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…";
}

/**
 * Chats with the Claude Code that is installed on this computer, through the
 * app's agent bridge. There is no API key: Claude Code uses its own sign-in.
 */
export class ClaudeCodeProvider extends BaseProvider {
  constructor(
    private readonly conversation: AgentConversation = tabConversation(
      claudeCodeAgentId,
    ),
  ) {
    super();
  }

  get providerId(): AvailableProviders {
    return "claudeCode";
  }

  getModel(id: string): LanguageModel {
    const alias = id.startsWith(MODEL_PREFIX)
      ? id.slice(MODEL_PREFIX.length)
      : id;
    return new AgentLanguageModel({
      provider: this.providerId,
      modelId: alias,
      conversation: this.conversation,
    });
  }

  async listModels(): Promise<ModelInfo[]> {
    return [...providerConfigs.claudeCode.models];
  }

  /**
   * A title made here, from what the user wrote. Asking the agent would add
   * a turn to the conversation it is having.
   */
  async generateTitle(options: {
    modelId: string;
    firstUserText: string;
    prompt: string;
  }): Promise<string> {
    return titleFromText(options.firstUserText) || "Conversation";
  }

  getErrorMessage(error: any) {
    const message: string | undefined = error?.message;
    if (!message) {
      return super.getErrorMessage(error);
    }
    if (/not logged in|\/login/i.test(message)) {
      // The settings show the sign-in state, so have it read again.
      useAgentStore().refresh();
      return "Claude Code is signed out. Sign in under Settings, Providers, then send the message again.";
    }
    return message;
  }
}
