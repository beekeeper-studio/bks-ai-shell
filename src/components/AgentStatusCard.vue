<template>
  <div class="agent-status-card" test-id="agent-status-card">
    <p class="description">
      Runs the Claude Code installed on this computer, with Claude Code's own
      sign-in. No API key is needed, and Beekeeper Studio never sees the
      sign-in. Usage counts against the plan Claude Code is signed in with.
    </p>

    <div v-if="support === 'denied'" class="alert alert-warning">
      <span class="material-symbols-outlined">block</span>
      <span>
        Not available in this copy of the AI Shell. Only the AI Shell that
        ships with Beekeeper Studio can run Claude Code. Updating Beekeeper
        Studio brings a copy that can.
      </span>
    </div>

    <div v-else-if="!status && !error" class="alert">
      <span class="material-symbols-outlined">hourglass_empty</span>
      <span>Looking for Claude Code…</span>
    </div>

    <template v-else>
      <div class="alert" :class="alertClass" test-id="agent-status">
        <span class="material-symbols-outlined">{{ icon }}</span>
        <span>
          {{ summary }}
          <template v-if="availability === 'not_installed'">
            <ExternalLink href="https://code.claude.com/docs/en/quickstart">
              Install Claude Code</ExternalLink
            >, then check again.
          </template>
          <template v-if="signingIn">
            <ExternalLink v-if="signInUrl" :href="signInUrl">
              Open the sign-in page
            </ExternalLink>
          </template>
        </span>
      </div>

      <p v-if="availability === 'signed_out' && !signingIn" class="helper">
        Signing in opens Claude Code's sign-in page in the browser. If that
        does not finish, run <code>claude auth login</code> in a terminal,
        then check again.
      </p>
      <p v-if="availability === 'ready' && connected" class="helper">
        The models are in the model list. Claude Code's own tools (files,
        shell, web) are switched off here. It only gets the AI Shell's
        database tools, with the same approval rules.
      </p>

      <div class="agent-actions">
        <button
          v-if="signingIn"
          type="button"
          class="btn btn-flat"
          @click="cancelSignIn"
        >
          Cancel
        </button>
        <template v-else>
          <button
            v-if="availability === 'signed_out'"
            type="button"
            class="btn btn-primary"
            test-id="agent-sign-in"
            @click="handleSignIn"
          >
            Sign in to Claude Code
          </button>
          <button
            v-if="availability === 'ready' && !connected"
            type="button"
            class="btn btn-primary"
            test-id="agent-connect"
            @click="handleConnect"
          >
            Use Claude Code
          </button>
          <button
            v-if="connected"
            type="button"
            class="btn btn-flat"
            test-id="agent-disconnect"
            title="Claude Code stays signed in"
            @click="disconnect"
          >
            Stop using Claude Code
          </button>
          <button
            type="button"
            class="btn btn-flat"
            test-id="agent-check-again"
            :disabled="checking"
            @click="refresh"
          >
            <span class="material-symbols-outlined">refresh</span>
            Check again
          </button>
        </template>
      </div>
    </template>
  </div>
</template>

<script lang="ts">
import { mapActions, mapState } from "pinia";
import { useAgentStore } from "@/stores/agent";
import ExternalLink from "./common/ExternalLink.vue";

const PLAN_NAMES: Record<string, string> = {
  pro: "Pro",
  max: "Max",
  ultra: "Ultra",
  team: "Team",
  enterprise: "Enterprise",
  free: "Free",
};

/**
 * Shows whether Claude Code can be used, and lets the user sign in to it and
 * turn the provider on.
 */
export default {
  name: "AgentStatusCard",

  components: { ExternalLink },

  /** `connected` is emitted when the provider was turned on from here. */
  emits: ["connected"],

  computed: {
    ...mapState(useAgentStore, [
      "support",
      "status",
      "checking",
      "signingIn",
      "signInUrl",
      "error",
      "connected",
    ]),
    availability() {
      return this.status?.availability;
    },
    version(): string {
      // "2.1.3 (Claude Code)" says the name twice in a sentence about it.
      const version = this.status?.version?.split(" ")[0];
      return version ? ` ${version}` : "";
    },
    account(): string {
      const account = this.status?.account;
      const plan = account?.plan
        ? (PLAN_NAMES[account.plan.toLowerCase()] ?? account.plan)
        : undefined;
      if (account?.email && plan) return `${account.email} (${plan} plan)`;
      return account?.email ?? (plan ? `a ${plan} plan` : "");
    },
    summary(): string {
      if (this.signingIn) {
        return "Waiting for the sign-in to finish in the browser.";
      }
      if (!this.status) {
        return `Claude Code could not be checked. ${this.error ?? ""}`.trim();
      }
      switch (this.status.availability) {
        case "ready":
          if (this.status.authMethod === "claude.ai") {
            return this.account
              ? `Claude Code${this.version} is signed in as ${this.account}.`
              : `Claude Code${this.version} is signed in.`;
          }
          return `Claude Code${this.version} is set up with its own credentials (${this.authMethodName}), not a subscription sign-in. Usage is billed to those credentials.`;
        case "signed_out":
          return `Claude Code${this.version} is installed and signed out.`;
        case "not_installed":
          return (
            this.status.message ?? "Claude Code was not found on this computer."
          );
        case "unsupported":
          return (
            this.status.message ??
            "This build of Beekeeper Studio cannot run Claude Code."
          );
        case "disabled":
          return (
            this.status.message ??
            "Agents are switched off in the app configuration."
          );
        default:
          return (
            this.status.message ??
            this.error ??
            "Claude Code could not be checked."
          );
      }
    },
    authMethodName(): string {
      const method = this.status?.authMethod ?? "";
      if (method.includes("api_key") || method.includes("apiKey")) {
        return "an API key";
      }
      return method.replace(/_/g, " ") || "unknown";
    },
    alertClass(): string {
      if (this.signingIn) return "alert-info";
      switch (this.availability) {
        case "ready":
          return "alert-success";
        case "signed_out":
          return "alert-info";
        case "not_installed":
        case "unsupported":
        case "disabled":
          return "alert-warning";
        default:
          return "alert-danger";
      }
    },
    icon(): string {
      if (this.signingIn) return "open_in_new";
      switch (this.availability) {
        case "ready":
          return "check_circle";
        case "signed_out":
          return "login";
        case "not_installed":
          return "download";
        case "unsupported":
        case "disabled":
          return "block";
        default:
          return "error_outline";
      }
    },
  },

  mounted() {
    this.refresh();
  },

  methods: {
    ...mapActions(useAgentStore, [
      "refresh",
      "signIn",
      "cancelSignIn",
      "connect",
      "disconnect",
    ]),
    async handleSignIn() {
      await this.signIn();
      if (this.connected) this.$emit("connected");
    },
    async handleConnect() {
      await this.connect();
      if (this.connected) this.$emit("connected");
    },
  },
};
</script>

<style scoped>
.agent-status-card {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;

  p {
    margin: 0;
  }

  .description {
    font-size: 0.831rem;
    text-align: left;
  }

  .helper {
    font-size: 0.74375rem;
    color: var(--text-light);
    padding-inline: 0.5rem;
  }

  code {
    user-select: text;
  }

  .agent-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.25rem;
    padding-inline: 0.5rem;

    .btn {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
    }

    .material-symbols-outlined {
      font-size: 1.1em;
    }
  }
}
</style>
