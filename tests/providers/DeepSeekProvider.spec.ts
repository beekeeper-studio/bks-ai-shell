import { DeepSeekProvider } from "../../src/providers/DeepSeekProvider";
import { bundledCatalog } from "../../src/stores/modelCatalog";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";

describe("DeepSeekProvider", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("creates DeepSeek language models through the AI SDK provider", () => {
    const provider = new DeepSeekProvider({
      apiKey: "test-key",
    });

    const model = provider.getModel("deepseek-v4-flash");

    expect(model.provider).toBe("deepseek.chat");
    expect(model.modelId).toBe("deepseek-v4-flash");
  });

  it("lists the DeepSeek models of the catalog", async () => {
    const provider = new DeepSeekProvider({
      apiKey: "test-key",
    });

    await expect(provider.listModels()).resolves.toEqual(
      bundledCatalog.providers.deepseek,
    );
  });
});
