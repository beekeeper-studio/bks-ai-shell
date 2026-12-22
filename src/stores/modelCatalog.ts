/**
 * Holds the model catalog in use and keeps it up to date.
 *
 * Usage:
 *
 * 1. Call `load()` once at startup. It picks the newer of the bundled catalog
 *    and the one downloaded earlier.
 * 2. Call `refresh()` to look for a newer catalog, as often as you like. It
 *    asks the server at most once per `CHECK_INTERVAL_MS` unless forced, and
 *    never throws unless forced.
 * 3. Read models with `modelsFor()` and `find()`.
 *
 * Every AI Shell tab has its own copy of this store. They share what is saved
 * in `appStorage`, so one tab's download serves the others.
 *
 * Every failure leaves the current catalog in place, so the worst case is the
 * list that shipped with the plugin.
 */
import { defineStore } from "pinia";
import { appStorage } from "@beekeeperstudio/plugin";
import bundledCatalogJson from "../../catalog/v1/models.json";
import manifest from "../../manifest.json";
import { type ModelInfo, providerConfigs } from "@/config";
import {
  isAtLeastAsNew,
  isCatalogProviderId,
  MAX_CATALOG_BYTES,
  type ModelCatalog,
  parseCatalog,
} from "@/modelCatalog/schema";
import { useConfigurationStore } from "./configuration";

/**
 * Where the catalog is served. The endpoint returns `catalog/v1/models.json`
 * from the main branch of this repository - see `catalog/README.md`.
 */
export const MODEL_CATALOG_URL: string =
  import.meta.env.VITE_MODEL_CATALOG_URL ||
  "https://app.beekeeperstudio.io/api/plugins/bks-ai-shell/catalog/v1";

export const CHECK_INTERVAL_MS = 60 * 60 * 1000;

const REQUEST_TIMEOUT_MS = 10_000;

const STORAGE_KEY = "internal.modelCatalog";

/** What is kept between sessions. */
type StoredCatalog = {
  /** When the catalog was last downloaded successfully. */
  checkedAt: number;
  /** The catalog as downloaded, so a newer plugin can read it again. */
  catalog: unknown;
};

const pluginVersion = manifest.version;

function parseBundledCatalog(): ModelCatalog {
  const catalog = parseCatalog(bundledCatalogJson, { pluginVersion });
  if (!catalog) {
    throw new Error("The bundled model catalog is not valid.");
  }
  return catalog;
}

export const bundledCatalog = parseBundledCatalog();

async function downloadCatalog(): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(MODEL_CATALOG_URL, {
      // Revalidate with the server each time; an unchanged file is not sent again.
      cache: "no-cache",
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Model catalog request failed (${response.status})`);
    }
    const text = await response.text();
    if (text.length > MAX_CATALOG_BYTES) {
      throw new Error("Model catalog is too large");
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timeout);
  }
}

type ModelCatalogState = {
  catalog: ModelCatalog;
  /** When the catalog was last downloaded successfully. */
  checkedAt?: number;
  checking: boolean;
};

export const useModelCatalogStore = defineStore("modelCatalog", {
  state: (): ModelCatalogState => ({
    catalog: bundledCatalog,
    checkedAt: undefined,
    checking: false,
  }),

  getters: {
    /** The models of a catalog provider, newest first. */
    modelsFor: (state) => {
      return (providerId: string): ModelInfo[] => {
        return isCatalogProviderId(providerId)
          ? state.catalog.providers[providerId]
          : [];
      };
    },

    /**
     * Look up one model. Providers that are not in the catalog fall back to
     * the `models` array of their entry in `providerConfigs`, if they have one.
     */
    find: (state) => {
      return (providerId: string, modelId: string): ModelInfo | undefined => {
        const models: readonly ModelInfo[] | undefined = isCatalogProviderId(
          providerId,
        )
          ? state.catalog.providers[providerId]
          : (
              providerConfigs as Record<
                string,
                { models?: readonly ModelInfo[] }
              >
            )[providerId]?.models;
        return models?.find((model) => model.id === modelId);
      };
    },

    updatedAt: (state) => new Date(state.catalog.updatedAt),
  },

  actions: {
    /**
     * Use the catalog downloaded earlier, if it is newer than the bundled one.
     *
     * @returns true if the catalog in use changed
     */
    async load(): Promise<boolean> {
      try {
        const stored = await appStorage.getItem<StoredCatalog>(STORAGE_KEY);
        if (!stored) {
          return false;
        }
        if (typeof stored.checkedAt === "number") {
          this.checkedAt = stored.checkedAt;
        }
        return this.use(parseCatalog(stored.catalog, { pluginVersion }));
      } catch (e) {
        console.warn("Failed to read the saved model catalog", e);
        return false;
      }
    },

    /**
     * Download the catalog and use it if it is newer.
     *
     * Without `force`, this respects the user's setting and the check
     * interval, and failures are logged instead of thrown.
     *
     * @returns true if the catalog in use changed
     */
    async refresh(options?: { force?: boolean }): Promise<boolean> {
      const force = options?.force ?? false;

      if (this.checking) {
        return false;
      }
      if (!force && !useConfigurationStore().updateModelListAutomatically) {
        return false;
      }

      this.checking = true;
      let changed = false;
      try {
        if (!force) {
          // Another tab may have checked since this one did. Take what it
          // saved before asking the server again.
          changed = await this.load();
          if (
            this.checkedAt !== undefined &&
            Date.now() - this.checkedAt < CHECK_INTERVAL_MS
          ) {
            return changed;
          }
        }

        const downloaded = await downloadCatalog();
        const catalog = parseCatalog(downloaded, { pluginVersion });
        if (!catalog) {
          throw new Error("Model catalog is not valid");
        }

        this.checkedAt = Date.now();
        changed = this.use(catalog) || changed;
        await appStorage.setItem<StoredCatalog>(STORAGE_KEY, {
          checkedAt: this.checkedAt,
          catalog: downloaded,
        });
        return changed;
      } catch (e) {
        if (force) {
          throw e;
        }
        // Expected when offline or when the host is blocked, so not reported.
        console.warn("Failed to update the model catalog", e);
        return changed;
      } finally {
        this.checking = false;
      }
    },

    /** @returns true if the catalog in use changed */
    use(catalog: ModelCatalog | null): boolean {
      if (!catalog || !isAtLeastAsNew(catalog, bundledCatalog)) {
        return false;
      }
      if (JSON.stringify(catalog) === JSON.stringify(this.catalog)) {
        return false;
      }
      this.catalog = catalog;
      return true;
    },
  },
});
