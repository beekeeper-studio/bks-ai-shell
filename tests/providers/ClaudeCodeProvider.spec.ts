import { describe, expect, it, vi } from "vitest";
import { AgentConversation } from "../../src/agent/AgentConversation";
import {
  ClaudeCodeProvider,
  titleFromText,
} from "../../src/providers/ClaudeCodeProvider";
import { providerConfigs } from "../../src/config";
import { FakeBridge } from "../agent/fakeBridge";

vi.mock("@beekeeperstudio/plugin", () => ({
  log: { error: vi.fn() },
  request: vi.fn(),
  addNotificationListener: vi.fn(),
  removeNotificationListener: vi.fn(),
  appStorage: { getItem: vi.fn(async () => null), setItem: vi.fn() },
}));

function build() {
  return new ClaudeCodeProvider(
    new AgentConversation(new FakeBridge(), "claude-code"),
  );
}

describe("ClaudeCodeProvider", () => {
  it("hands the agent its own name for a model", () => {
    const model = build().getModel("claude-code:opus") as {
      provider: string;
      modelId: string;
    };

    expect(model.provider).toBe("claudeCode");
    expect(model.modelId).toBe("opus");
  });

  it("lists the configured models", async () => {
    const models = await build().listModels();

    expect(models.map((m) => m.id)).toEqual(
      providerConfigs.claudeCode.models.map((m) => m.id),
    );
    expect(models.every((m) => m.id.startsWith("claude-code:"))).toBe(true);
  });

  it("titles a conversation from the user's first words, without asking the agent", async () => {
    const provider = build();

    expect(
      await provider.generateTitle({
        modelId: "claude-code:sonnet",
        firstUserText: "How many users signed up last week, by country?",
        prompt: "ignored",
      }),
    ).toBe("How many users signed up last…");
    expect(
      await provider.generateTitle({
        modelId: "claude-code:sonnet",
        firstUserText: "",
        prompt: "ignored",
      }),
    ).toBe("Conversation");
  });

  it("shortens a title at a word, and leaves a short one alone", () => {
    expect(titleFromText("  list\n the   tables ")).toBe("list the tables");
    expect(titleFromText("a".repeat(40))).toBe("a".repeat(30) + "…");
  });
});
