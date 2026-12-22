import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const { storage } = vi.hoisted(() => ({
  storage: new Map<string, unknown>(),
}));

vi.mock("@beekeeperstudio/plugin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@beekeeperstudio/plugin")>()),
  appStorage: {
    getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: unknown) => {
      storage.set(key, value);
    }),
  },
}));

import {
  bundledCatalog,
  CHECK_INTERVAL_MS,
  MODEL_CATALOG_URL,
  useModelCatalogStore,
} from "../../src/stores/modelCatalog";
import { useConfigurationStore } from "../../src/stores/configuration";

const STORAGE_KEY = "internal.modelCatalog";
const DAY = 24 * 60 * 60 * 1000;

const bundledAt = Date.parse(bundledCatalog.updatedAt);
const newer = new Date(bundledAt + DAY).toISOString();
const evenNewer = new Date(bundledAt + 2 * DAY).toISOString();
const older = new Date(bundledAt - DAY).toISOString();

function catalogWith(updatedAt: string, ...anthropicIds: string[]) {
  return {
    schemaVersion: 1,
    updatedAt,
    providers: {
      anthropic: { models: anthropicIds.map((id) => ({ id })) },
    },
  };
}

const fetchMock = vi.fn<typeof fetch>();

function serve(body: unknown, status = 200) {
  fetchMock.mockImplementation(
    async () =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
      }),
  );
}

function anthropicIds() {
  return useModelCatalogStore()
    .modelsFor("anthropic")
    .map((m) => m.id);
}

const bundledAnthropicIds = bundledCatalog.providers.anthropic.map((m) => m.id);

describe("model catalog store", () => {
  beforeEach(() => {
    storage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    setActivePinia(createPinia());
    useConfigurationStore().$patch({ updateModelListAutomatically: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("starts with the catalog that ships with the plugin", () => {
    const store = useModelCatalogStore();

    expect(store.catalog).toEqual(bundledCatalog);
    expect(store.updatedAt).toEqual(new Date(bundledCatalog.updatedAt));
  });

  it("finds a model by provider and id", () => {
    const store = useModelCatalogStore();
    const model = bundledCatalog.providers.openai[0];

    expect(store.find("openai", model.id)).toEqual(model);
    expect(store.find("openai", "not-a-model")).toBeUndefined();
    expect(store.find("anthropic", model.id)).toBeUndefined();
  });

  it("finds the models that a provider defines in code", () => {
    const store = useModelCatalogStore();

    expect(store.find("mock", "mock-compact")).toMatchObject({
      id: "mock-compact",
      contextWindow: 64_000,
    });
    expect(store.modelsFor("mock")).toEqual([]);
    expect(store.find("ollama", "llama")).toBeUndefined();
  });

  describe("load", () => {
    it("uses the catalog downloaded earlier when it is newer", async () => {
      storage.set(STORAGE_KEY, {
        checkedAt: 123,
        catalog: catalogWith(newer, "claude-saved"),
      });
      const store = useModelCatalogStore();

      await store.load();

      expect(anthropicIds()).toEqual(["claude-saved"]);
      expect(store.checkedAt).toBe(123);
    });

    it("keeps the bundled catalog when the saved one is older", async () => {
      // The plugin was updated since the last download.
      storage.set(STORAGE_KEY, {
        checkedAt: 123,
        catalog: catalogWith(older, "claude-saved"),
      });

      await useModelCatalogStore().load();

      expect(anthropicIds()).toEqual(bundledAnthropicIds);
    });

    it.each([
      ["nothing is saved", undefined],
      ["the saved catalog is not valid", { checkedAt: 1, catalog: { schemaVersion: 7 } }],
      ["the saved value is not a catalog", "garbage"],
    ])("keeps the bundled catalog when %s", async (_name, saved) => {
      if (saved !== undefined) {
        storage.set(STORAGE_KEY, saved);
      }

      await useModelCatalogStore().load();

      expect(anthropicIds()).toEqual(bundledAnthropicIds);
    });
  });

  describe("refresh", () => {
    it("downloads the catalog and uses it", async () => {
      serve(catalogWith(newer, "claude-downloaded"));
      const store = useModelCatalogStore();

      await expect(store.refresh()).resolves.toBe(true);

      expect(anthropicIds()).toEqual(["claude-downloaded"]);
      expect(store.checking).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        MODEL_CATALOG_URL,
        expect.objectContaining({ cache: "no-cache", credentials: "omit" }),
      );
    });

    it("sends only headers that need no preflight request", async () => {
      serve(catalogWith(newer, "claude-downloaded"));

      await useModelCatalogStore().refresh();

      // A header outside the CORS safelist, such as If-None-Match, would make
      // the browser ask the server for permission before every download.
      const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
      expect(Object.keys(headers).map((h) => h.toLowerCase())).toEqual(["accept"]);
    });

    it("saves the catalog as it was downloaded", async () => {
      // Fields this version ignores are kept for a newer plugin to read.
      const downloaded = {
        ...catalogWith(newer, "claude-downloaded"),
        somethingNew: true,
      };
      serve(downloaded);
      const store = useModelCatalogStore();

      await store.refresh();

      expect(storage.get(STORAGE_KEY)).toEqual({
        checkedAt: store.checkedAt,
        catalog: downloaded,
      });
    });

    it("is used again after a restart", async () => {
      serve(catalogWith(newer, "claude-downloaded"));
      await useModelCatalogStore().refresh();

      setActivePinia(createPinia());
      expect(anthropicIds()).toEqual(bundledAnthropicIds);
      await useModelCatalogStore().load();

      expect(anthropicIds()).toEqual(["claude-downloaded"]);
    });

    it("reports no change when the catalog is the one in use", async () => {
      serve(catalogWith(newer, "claude-downloaded"));
      const store = useModelCatalogStore();
      await store.refresh();

      await expect(store.refresh({ force: true })).resolves.toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("ignores a catalog older than the bundled one", async () => {
      serve(catalogWith(older, "claude-stale"));

      await expect(useModelCatalogStore().refresh()).resolves.toBe(false);

      expect(anthropicIds()).toEqual(bundledAnthropicIds);
    });

    it("follows the server back to an earlier catalog", async () => {
      // A bad change was reverted: what the server has now wins over the
      // newer copy downloaded before.
      const store = useModelCatalogStore();
      serve(catalogWith(evenNewer, "claude-mistake"));
      await store.refresh({ force: true });
      serve(catalogWith(newer, "claude-good"));

      await expect(store.refresh({ force: true })).resolves.toBe(true);

      expect(anthropicIds()).toEqual(["claude-good"]);
    });

    it("checks at most once per interval", async () => {
      vi.useFakeTimers();
      serve(catalogWith(newer, "claude-first"));
      const store = useModelCatalogStore();
      await store.refresh();
      serve(catalogWith(evenNewer, "claude-second"));

      vi.advanceTimersByTime(CHECK_INTERVAL_MS - 1000);
      await expect(store.refresh()).resolves.toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1000);
      await expect(store.refresh()).resolves.toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(anthropicIds()).toEqual(["claude-second"]);
    });

    it("remembers the last check across restarts", async () => {
      storage.set(STORAGE_KEY, {
        checkedAt: Date.now() - 1000,
        catalog: catalogWith(newer, "claude-saved"),
      });
      const store = useModelCatalogStore();
      await store.load();

      await expect(store.refresh()).resolves.toBe(false);

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("uses what another tab downloaded instead of asking again", async () => {
      vi.useFakeTimers();
      serve(catalogWith(newer, "claude-first"));
      const store = useModelCatalogStore();
      await store.refresh();

      // This tab is due for a check, but another tab made one a moment ago.
      vi.advanceTimersByTime(CHECK_INTERVAL_MS + 1000);
      storage.set(STORAGE_KEY, {
        checkedAt: Date.now() - 5000,
        catalog: catalogWith(evenNewer, "claude-from-another-tab"),
      });

      await expect(store.refresh()).resolves.toBe(true);

      expect(anthropicIds()).toEqual(["claude-from-another-tab"]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("checks sooner when asked to", async () => {
      serve(catalogWith(newer, "claude-first"));
      const store = useModelCatalogStore();
      await store.refresh();
      serve(catalogWith(evenNewer, "claude-second"));

      await expect(store.refresh({ force: true })).resolves.toBe(true);

      expect(anthropicIds()).toEqual(["claude-second"]);
    });

    it("downloads nothing when automatic updates are off", async () => {
      serve(catalogWith(newer, "claude-downloaded"));
      useConfigurationStore().$patch({ updateModelListAutomatically: false });
      const store = useModelCatalogStore();

      await expect(store.refresh()).resolves.toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();

      // "Check for new models" still works.
      await expect(store.refresh({ force: true })).resolves.toBe(true);
      expect(anthropicIds()).toEqual(["claude-downloaded"]);
    });

    it.each([
      ["the server answers with an error", () => serve("Not found", 404)],
      ["the answer is not JSON", () => serve("<html>Sign in</html>")],
      ["the answer is not a catalog", () => serve({ schemaVersion: 2 })],
      ["the answer has no usable models", () => serve(catalogWith(newer))],
      [
        "the answer is too large",
        () => serve(JSON.stringify(catalogWith(newer, "a")) + " ".repeat(600_000)),
      ],
      [
        "the request fails",
        () => fetchMock.mockRejectedValue(new TypeError("Failed to fetch")),
      ],
    ])("keeps the current catalog when %s", async (_name, arrange) => {
      const store = useModelCatalogStore();
      serve(catalogWith(newer, "claude-good"));
      await store.refresh({ force: true });
      arrange();

      await expect(store.refresh({ force: true })).rejects.toThrow();

      expect(anthropicIds()).toEqual(["claude-good"]);
      expect(store.checking).toBe(false);
      expect((storage.get(STORAGE_KEY) as any).catalog).toEqual(
        catalogWith(newer, "claude-good"),
      );
    });

    it("does not throw in the background", async () => {
      fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
      const store = useModelCatalogStore();

      await expect(store.refresh()).resolves.toBe(false);

      expect(anthropicIds()).toEqual(bundledAnthropicIds);
      // A failed check is tried again next time, not an hour later.
      expect(store.checkedAt).toBeUndefined();
    });

    it("does not run two checks at once", async () => {
      let respond!: (response: Response) => void;
      fetchMock.mockImplementation(
        () => new Promise<Response>((resolve) => (respond = resolve)),
      );
      const store = useModelCatalogStore();

      const first = store.refresh();
      expect(store.checking).toBe(true);
      await expect(store.refresh({ force: true })).resolves.toBe(false);

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
      respond(
        new Response(JSON.stringify(catalogWith(newer, "claude-downloaded"))),
      );
      await expect(first).resolves.toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
