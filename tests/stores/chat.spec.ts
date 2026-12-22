import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@beekeeperstudio/plugin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@beekeeperstudio/plugin")>()),
  appStorage: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
  },
}));

import { useChatStore } from "../../src/stores/chat";
import { useConfigurationStore } from "../../src/stores/configuration";
import { bundledCatalog } from "../../src/stores/modelCatalog";

const newer = new Date(
  Date.parse(bundledCatalog.updatedAt) + 24 * 60 * 60 * 1000,
).toISOString();

const fetchMock = vi.fn<typeof fetch>();

function serve(providers: Record<string, { id: string; status?: string }[]>) {
  const catalog = {
    schemaVersion: 1,
    updatedAt: newer,
    providers: Object.fromEntries(
      Object.entries(providers).map(([id, models]) => [id, { models }]),
    ),
  };
  fetchMock.mockImplementation(
    async () => new Response(JSON.stringify(catalog)),
  );
}

function modelsOf(providerId: string) {
  return useChatStore().models.filter((m) => m.provider === providerId);
}

describe("models in the chat store", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    setActivePinia(createPinia());
    useConfigurationStore().$patch({
      "providers.anthropic.apiKey": "test-key",
      "providers.google.apiKey": "test-key",
      "providers.openai.apiKey": "",
      disabledModels: [],
      enabledModels: [],
      updateModelListAutomatically: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists the models of the catalog for each API key provider", () => {
    expect(modelsOf("anthropic").map((m) => m.id)).toEqual(
      bundledCatalog.providers.anthropic.map((m) => m.id),
    );
    expect(modelsOf("anthropic").every((m) => m.enabled)).toBe(true);
    expect(modelsOf("anthropic")[0]).toMatchObject({
      providerDisplayName: "Anthropic",
      available: true,
      removable: false,
    });
  });

  it("turns off the models of a provider without an API key", () => {
    expect(modelsOf("openai").length).toBeGreaterThan(0);
    expect(modelsOf("openai").some((m) => m.available || m.enabled)).toBe(false);
  });

  it("turns off a deprecated model until the user turns it on", async () => {
    const deprecated = () =>
      modelsOf("google").find((m) => m.status === "deprecated")!;

    expect(deprecated().enabled).toBe(false);

    await useConfigurationStore().enableModel("google", deprecated().id);

    expect(deprecated().enabled).toBe(true);
  });

  describe("when a newer catalog is downloaded", () => {
    it("shows a new model without a restart", async () => {
      serve({ anthropic: [{ id: "claude-brand-new" }, { id: "claude-opus-5" }] });
      const chat = useChatStore();

      await expect(chat.refreshModelCatalog()).resolves.toBe(true);

      expect(modelsOf("anthropic").map((m) => m.id)).toEqual([
        "claude-brand-new",
        "claude-opus-5",
      ]);
      expect(modelsOf("anthropic")[0].enabled).toBe(true);
    });

    it("keeps the selected model", async () => {
      serve({ anthropic: [{ id: "claude-brand-new" }, { id: "claude-opus-5" }] });
      const chat = useChatStore();
      chat.model = chat.models.find((m) => m.id === "claude-opus-5");

      await chat.refreshModelCatalog();

      expect(chat.model?.id).toBe("claude-opus-5");
    });

    it("selects another model when the selected one is gone", async () => {
      serve({ anthropic: [{ id: "claude-brand-new" }] });
      const chat = useChatStore();
      chat.model = chat.models.find((m) => m.id === "claude-opus-5");

      await chat.refreshModelCatalog();

      expect(chat.model?.id).toBe("claude-brand-new");
    });

    it("leaves the selection alone when nothing changed", async () => {
      fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const chat = useChatStore();
      const selected = chat.models.find((m) => m.id === "claude-opus-5");
      chat.model = selected;

      await expect(chat.refreshModelCatalog()).resolves.toBe(false);

      expect(chat.model).toEqual(selected);
    });
  });
});
