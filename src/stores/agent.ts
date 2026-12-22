/**
 * What the AI Shell knows about the agent behind the `claudeCode` provider:
 * whether the app can run it, whether it is installed and signed in, and
 * whether the user chose to use it.
 *
 * Signing in happens in the agent itself. The AI Shell asks the app to start
 * the agent's own sign-in and is told the outcome. It never sees a token.
 */
import { defineStore } from "pinia";
import { log } from "@beekeeperstudio/plugin";
import {
  type AgentSupport,
  cancelAgentLogin,
  detectAgents,
  getAgentStatus,
  loginAgent,
} from "@/agent/bridge";
import { endTabConversation } from "@/agent/conversation";
import type { AgentStatus } from "@/agent/types";
import { claudeCodeAgentId } from "@/config";
import { useChatStore } from "./chat";
import { useConfigurationStore } from "./configuration";
import { useInternalDataStore } from "./internalData";

type AgentState = {
  /** `unknown` until the app was asked. */
  support: AgentSupport | "unknown";
  status?: AgentStatus;
  checking: boolean;
  signingIn: boolean;
  /** The page the agent opened for signing in. */
  signInUrl?: string;
  /** Why the last check or sign-in failed. */
  error?: string;
};

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const useAgentStore = defineStore("agent", {
  state: (): AgentState => ({
    support: "unknown",
    status: undefined,
    checking: false,
    signingIn: false,
    signInUrl: undefined,
    error: undefined,
  }),

  getters: {
    /** The app can run the agent for this plugin. */
    supported: (state) => state.support === "available",
    /** The user turned the provider on, and the app can still run it. */
    connected(state): boolean {
      return (
        state.support === "available" &&
        useConfigurationStore().providers_claudeCode_enabled
      );
    },
    ready: (state) => state.status?.availability === "ready",
  },

  actions: {
    /** Asks the app whether agents can be used. Never throws. */
    async detect() {
      const { support } = await detectAgents();
      this.support = support;
    },

    /** Looks for the agent and reads its sign-in state. */
    async refresh() {
      if (this.support !== "available" || this.checking) return;
      this.checking = true;
      this.error = undefined;
      try {
        this.status = await getAgentStatus(claudeCodeAgentId, {
          refresh: true,
        });
      } catch (e) {
        log.error(e as Error);
        this.error = message(e);
      } finally {
        this.checking = false;
      }
    },

    /** Runs the agent's own sign-in, then turns the provider on. */
    async signIn() {
      if (this.support !== "available" || this.signingIn) return;
      this.signingIn = true;
      this.signInUrl = undefined;
      this.error = undefined;
      try {
        this.status = await loginAgent(claudeCodeAgentId, (url) => {
          this.signInUrl = url;
        });
        if (this.ready) await this.connect();
      } catch (e) {
        log.error(e as Error);
        this.error = message(e);
      } finally {
        this.signingIn = false;
        this.signInUrl = undefined;
      }
    },

    async cancelSignIn() {
      if (!this.signingIn) return;
      await cancelAgentLogin(claudeCodeAgentId).catch(log.error);
    },

    /** Turns the provider on. Its models then show up in the model list. */
    async connect() {
      await useConfigurationStore().configure(
        "providers_claudeCode_enabled",
        true,
      );
      // With nothing else to pick from, the new models are what was wanted.
      const chat = useChatStore();
      if (!chat.model) {
        const model = chat.models.find(
          (m) => m.provider === "claudeCode" && m.enabled,
        );
        if (model) {
          chat.model = model;
          await useInternalDataStore().setInternal("lastUsedModelId", model.id);
        }
      }
    },

    /** Turns the provider off. The agent stays signed in. */
    async disconnect() {
      await useConfigurationStore().configure(
        "providers_claudeCode_enabled",
        false,
      );
      const chat = useChatStore();
      if (chat.model?.provider === "claudeCode") {
        chat.model = chat.models.find((m) => m.enabled);
      }
      await endTabConversation(claudeCodeAgentId);
    },
  },
});
