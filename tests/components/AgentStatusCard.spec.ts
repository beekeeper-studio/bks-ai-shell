import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import type { AgentStatus } from "../../src/agent/types";

const bridge = vi.hoisted(() => ({
  detectAgents: vi.fn(),
  getAgentStatus: vi.fn(),
  loginAgent: vi.fn(),
  cancelAgentLogin: vi.fn(async () => {}),
  agentBridge: {
    start: vi.fn(),
    prompt: vi.fn(),
    cancel: vi.fn(),
    toolResult: vi.fn(),
    stop: vi.fn(),
    onUpdate: vi.fn(() => () => {}),
  },
}));
const storage = vi.hoisted(() => ({
  getItem: vi.fn(async () => null),
  setItem: vi.fn(async () => {}),
}));
const openExternal = vi.hoisted(() => vi.fn());

vi.mock("../../src/agent/bridge", () => bridge);
vi.mock("@beekeeperstudio/plugin", () => ({
  log: { error: vi.fn() },
  appStorage: storage,
  openExternal,
}));

import AgentStatusCard from "../../src/components/AgentStatusCard.vue";
import { useAgentStore } from "../../src/stores/agent";
import { useChatStore } from "../../src/stores/chat";
import { useConfigurationStore } from "../../src/stores/configuration";

const signedOut: AgentStatus = {
  agent: "claude-code",
  availability: "signed_out",
  version: "2.1.355 (Claude Code)",
  authMethod: "none",
};
const ready: AgentStatus = {
  agent: "claude-code",
  availability: "ready",
  version: "2.1.355 (Claude Code)",
  authMethod: "claude.ai",
  account: { email: "ada@example.com", plan: "max" },
};

async function build(status: AgentStatus | Error, support = "available") {
  const pinia = createPinia();
  setActivePinia(pinia);
  // The configuration store hands every pinia the same state object.
  useConfigurationStore().$patch({ providers_claudeCode_enabled: false });
  useAgentStore().support = support as "available";
  if (status instanceof Error) bridge.getAgentStatus.mockRejectedValue(status);
  else bridge.getAgentStatus.mockResolvedValue(status);
  const wrapper = mount(AgentStatusCard, { global: { plugins: [pinia] } });
  await flushPromises();
  return wrapper;
}

const button = (wrapper: ReturnType<typeof mount>, id: string) =>
  wrapper.find(`[test-id="${id}"]`);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AgentStatusCard", () => {
  it("offers the install guide when Claude Code is missing", async () => {
    const wrapper = await build({
      agent: "claude-code",
      availability: "not_installed",
    });

    expect(wrapper.text()).toContain("Claude Code was not found on this computer.");
    expect(wrapper.find("a").attributes("href")).toBe(
      "https://code.claude.com/docs/en/quickstart",
    );
    expect(button(wrapper, "agent-sign-in").exists()).toBe(false);
    expect(button(wrapper, "agent-connect").exists()).toBe(false);
    expect(bridge.getAgentStatus).toHaveBeenCalledWith("claude-code", {
      refresh: true,
    });
  });

  it("signs in with one click and turns the provider on", async () => {
    const wrapper = await build(signedOut);
    expect(wrapper.text()).toContain("Claude Code 2.1.355 is installed and signed out.");

    let finish!: (status: AgentStatus) => void;
    bridge.loginAgent.mockImplementation(
      (_agent: string, onUrl: (url: string) => void) => {
        onUrl("https://claude.ai/oauth/authorize?code=true");
        return new Promise<AgentStatus>((resolve) => (finish = resolve));
      },
    );
    await button(wrapper, "agent-sign-in").trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain("Waiting for the sign-in to finish in the browser.");
    const link = wrapper.find('[test-id="agent-status"] a');
    expect(link.attributes("href")).toBe("https://claude.ai/oauth/authorize?code=true");
    await link.trigger("click");
    expect(openExternal).toHaveBeenCalledWith(
      "https://claude.ai/oauth/authorize?code=true",
    );

    finish(ready);
    await flushPromises();

    expect(wrapper.text()).toContain(
      "Claude Code 2.1.355 is signed in as ada@example.com (Max plan).",
    );
    expect(useConfigurationStore().providers_claudeCode_enabled).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith(
      "providers_claudeCode_enabled",
      true,
      { encrypted: false },
    );
    expect(wrapper.emitted("connected")).toHaveLength(1);
    // The models appear, and the first of them is picked.
    expect(useChatStore().model?.id).toBe("claude-code:default");
    expect(button(wrapper, "agent-disconnect").exists()).toBe(true);
  });

  it("can cancel a sign-in that is under way", async () => {
    const wrapper = await build(signedOut);
    let finish!: (status: AgentStatus) => void;
    bridge.loginAgent.mockImplementation(
      () => new Promise<AgentStatus>((resolve) => (finish = resolve)),
    );
    await button(wrapper, "agent-sign-in").trigger("click");
    await flushPromises();

    await wrapper.find(".agent-actions button").trigger("click");
    expect(bridge.cancelAgentLogin).toHaveBeenCalledWith("claude-code");

    finish(signedOut);
    await flushPromises();
    expect(useConfigurationStore().providers_claudeCode_enabled).toBe(false);
    expect(wrapper.emitted("connected")).toBeUndefined();
    expect(button(wrapper, "agent-sign-in").exists()).toBe(true);
  });

  it("needs one click when Claude Code is already signed in", async () => {
    const wrapper = await build(ready);
    const agentModels = () =>
      useChatStore().models.filter((m) => m.provider === "claudeCode");
    expect(agentModels()).toEqual([]);

    await button(wrapper, "agent-connect").trigger("click");
    await flushPromises();

    expect(bridge.loginAgent).not.toHaveBeenCalled();
    expect(useConfigurationStore().providers_claudeCode_enabled).toBe(true);
    expect(wrapper.emitted("connected")).toHaveLength(1);
    expect(agentModels().map((m) => m.displayName)).toContain(
      "Sonnet via Claude Code",
    );
    expect(agentModels().every((m) => m.enabled)).toBe(true);
  });

  it("stops using Claude Code without signing it out", async () => {
    const wrapper = await build(ready);
    await button(wrapper, "agent-connect").trigger("click");
    await flushPromises();

    await button(wrapper, "agent-disconnect").trigger("click");
    await flushPromises();

    expect(useConfigurationStore().providers_claudeCode_enabled).toBe(false);
    expect(useChatStore().model).toBeUndefined();
    expect(bridge.loginAgent).not.toHaveBeenCalled();
    expect(button(wrapper, "agent-connect").exists()).toBe(true);
  });

  it("says whose credentials are used when it is not a subscription", async () => {
    const wrapper = await build({
      ...ready,
      authMethod: "api_key",
      account: undefined,
    });

    expect(wrapper.text()).toContain(
      "Claude Code 2.1.355 is set up with its own credentials (an API key), not a subscription sign-in.",
    );
  });

  it("explains a copy of the AI Shell that the app does not trust", async () => {
    const wrapper = await build(ready, "denied");

    expect(wrapper.text()).toContain("Not available in this copy of the AI Shell.");
    expect(bridge.getAgentStatus).not.toHaveBeenCalled();
    expect(button(wrapper, "agent-connect").exists()).toBe(false);
  });

  it("shows why a check failed and lets it be tried again", async () => {
    const wrapper = await build(new Error("The app did not answer."));
    expect(wrapper.text()).toContain(
      "Claude Code could not be checked. The app did not answer.",
    );

    bridge.getAgentStatus.mockResolvedValue(ready);
    await button(wrapper, "agent-check-again").trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain("is signed in as ada@example.com");
  });
});
