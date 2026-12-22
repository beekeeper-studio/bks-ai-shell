import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@beekeeperstudio/plugin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@beekeeperstudio/plugin")>()),
  appStorage: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
  },
}));

import { useConfigurationStore } from "../../src/stores/configuration";

const current = { id: "gemini-current" };
const deprecated = { id: "gemini-old", status: "deprecated" as const };

describe("which models are enabled", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useConfigurationStore().$patch({ disabledModels: [], enabledModels: [] });
  });

  it("turns a model on until the user turns it off", async () => {
    const config = useConfigurationStore();

    expect(config.isModelEnabled("google", current)).toBe(true);

    await config.disableModel("google", current.id);
    expect(config.isModelEnabled("google", current)).toBe(false);

    await config.enableModel("google", current.id);
    expect(config.isModelEnabled("google", current)).toBe(true);
  });

  it("turns a deprecated model off until the user turns it on", async () => {
    const config = useConfigurationStore();

    expect(config.isModelEnabled("google", deprecated)).toBe(false);

    await config.enableModel("google", deprecated.id);
    expect(config.isModelEnabled("google", deprecated)).toBe(true);

    await config.disableModel("google", deprecated.id);
    expect(config.isModelEnabled("google", deprecated)).toBe(false);
  });

  it("keeps a model on when it becomes deprecated after the user chose it", async () => {
    const config = useConfigurationStore();
    await config.disableModel("google", current.id);
    await config.enableModel("google", current.id);

    expect(
      config.isModelEnabled("google", { ...current, status: "deprecated" }),
    ).toBe(true);
  });

  it("keeps a model off when it stops being deprecated after the user turned it off", async () => {
    const config = useConfigurationStore();
    await config.enableModel("google", deprecated.id);
    await config.disableModel("google", deprecated.id);

    expect(config.isModelEnabled("google", { id: deprecated.id })).toBe(false);
  });

  it("tells two providers' models with the same id apart", async () => {
    const config = useConfigurationStore();

    await config.disableModel("openai", current.id);

    expect(config.isModelEnabled("openai", current)).toBe(false);
    expect(config.isModelEnabled("google", current)).toBe(true);
  });

  it("records each choice once", async () => {
    const config = useConfigurationStore();

    await config.enableModel("google", deprecated.id);
    await config.enableModel("google", deprecated.id);
    expect(config.enabledModels).toEqual([
      { providerId: "google", modelId: deprecated.id },
    ]);

    await config.disableModel("google", deprecated.id);
    await config.disableModel("google", deprecated.id);
    expect(config.enabledModels).toEqual([]);
    expect(config.disabledModels).toEqual([
      { providerId: "google", modelId: deprecated.id },
    ]);
  });
});
