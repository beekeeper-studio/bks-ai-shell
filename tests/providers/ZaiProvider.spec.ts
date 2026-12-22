import { ZaiProvider } from "../../src/providers/ZaiProvider";
import { bundledCatalog } from "../../src/stores/modelCatalog";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";

describe("ZaiProvider", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("creates Z.AI language models through the AI SDK provider", () => {
    const provider = new ZaiProvider({
      apiKey: "test-key",
    });

    const model = provider.getModel("glm-5.1");

    expect(model.provider).toBe("zhipu.chat");
    expect(model.modelId).toBe("glm-5.1");
  });

  it("lists the Z.AI GLM models of the catalog", async () => {
    const provider = new ZaiProvider({
      apiKey: "test-key",
    });

    await expect(provider.listModels()).resolves.toEqual(
      bundledCatalog.providers.zai,
    );
  });
});
