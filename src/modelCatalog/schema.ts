/**
 * The model catalog: the list of models for the API key providers.
 *
 * The same file, `catalog/v1/models.json`, is bundled with the plugin and
 * served to it at runtime, so a model change reaches users without a plugin
 * release. See `catalog/README.md` for the format.
 *
 * A downloaded catalog is remote input. It is read as data only: known
 * providers, known fields, bounded values. It cannot add a provider, a URL or
 * anything that runs.
 */
import z from "zod";
import semverGt from "semver/functions/gt";
import semverValid from "semver/functions/valid";
import type { ModelInfo } from "@/config";

export const CATALOG_SCHEMA_VERSION = 1;

/** The only providers a catalog can list models for. */
export const catalogProviderIds = [
  "anthropic",
  "google",
  "zai",
  "openai",
  "deepseek",
] as const;

export type CatalogProviderId = (typeof catalogProviderIds)[number];

export type ModelCatalog = {
  schemaVersion: typeof CATALOG_SCHEMA_VERSION;
  /** ISO 8601. The newer of two catalogs is the one in use. */
  updatedAt: string;
  providers: Record<CatalogProviderId, ModelInfo[]>;
};

/** A catalog larger than this is refused before it is parsed. */
export const MAX_CATALOG_BYTES = 512 * 1024;

const MAX_MODELS_PER_PROVIDER = 500;

const modelSchema = z.object({
  id: z.string().min(1).max(200),
  displayName: z.string().min(1).max(200).optional(),
  contextWindow: z.number().int().positive().max(1_000_000_000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  thinking: z.enum(["adaptive"]).optional(),
  status: z.enum(["active", "deprecated"]).optional(),
  minPluginVersion: z.string().max(50).optional(),
});

const envelopeSchema = z.object({
  schemaVersion: z.literal(CATALOG_SCHEMA_VERSION),
  updatedAt: z.string().max(50),
  providers: z.record(z.string(), z.unknown()),
});

export function isCatalogProviderId(id: string): id is CatalogProviderId {
  return (catalogProviderIds as readonly string[]).includes(id);
}

/** True when the plugin is too old for a model that names a minimum version. */
function needsNewerPlugin(minPluginVersion: string, pluginVersion: string) {
  if (!semverValid(minPluginVersion) || !semverValid(pluginVersion)) {
    // The requirement can't be checked, so the model stays hidden.
    return true;
  }
  return semverGt(minPluginVersion, pluginVersion);
}

/**
 * Read a catalog leniently, the way the plugin does at runtime.
 *
 * Unknown fields and unknown providers are ignored, and an entry that does not
 * validate is dropped on its own, so a newer catalog never breaks an older
 * plugin. Returns `null` when the file as a whole is unusable.
 */
export function parseCatalog(
  input: unknown,
  options: { pluginVersion: string },
): ModelCatalog | null {
  const envelope = envelopeSchema.safeParse(input);
  if (!envelope.success) {
    return null;
  }
  if (Number.isNaN(Date.parse(envelope.data.updatedAt))) {
    return null;
  }

  const providers = {} as ModelCatalog["providers"];
  let total = 0;

  for (const providerId of catalogProviderIds) {
    const models: ModelInfo[] = [];
    const seen = new Set<string>();
    const rawModels = (envelope.data.providers[providerId] as any)?.models;

    if (Array.isArray(rawModels)) {
      for (const rawModel of rawModels.slice(0, MAX_MODELS_PER_PROVIDER)) {
        const parsed = modelSchema.safeParse(rawModel);
        if (!parsed.success || seen.has(parsed.data.id)) {
          continue;
        }
        const { minPluginVersion, displayName, ...model } = parsed.data;
        if (
          minPluginVersion !== undefined &&
          needsNewerPlugin(minPluginVersion, options.pluginVersion)
        ) {
          continue;
        }
        seen.add(model.id);
        models.push({ ...model, displayName: displayName ?? model.id });
      }
    }

    providers[providerId] = models;
    total += models.length;
  }

  // An empty catalog would leave users with no models, so it counts as broken.
  if (total === 0) {
    return null;
  }

  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    updatedAt: envelope.data.updatedAt,
    providers,
  };
}

/**
 * Check a catalog strictly, the way CI does before a change is merged.
 *
 * Everything `parseCatalog` would silently skip is reported here instead.
 * Returns the list of problems, which is empty for a valid catalog.
 */
export function findCatalogProblems(input: unknown): string[] {
  const problems: string[] = [];

  const envelope = envelopeSchema.safeParse(input);
  if (!envelope.success) {
    return envelope.error.issues.map(
      (issue) => `${issue.path.join(".") || "catalog"}: ${issue.message}`,
    );
  }
  if (Number.isNaN(Date.parse(envelope.data.updatedAt))) {
    problems.push("updatedAt: not a date");
  }

  for (const [providerId, provider] of Object.entries(
    envelope.data.providers,
  )) {
    if (!isCatalogProviderId(providerId)) {
      problems.push(`providers.${providerId}: unknown provider`);
      continue;
    }
    const rawModels = (provider as any)?.models;
    if (!Array.isArray(rawModels)) {
      problems.push(`providers.${providerId}.models: not a list`);
      continue;
    }
    if (rawModels.length > MAX_MODELS_PER_PROVIDER) {
      problems.push(`providers.${providerId}.models: too many models`);
    }

    const seen = new Set<string>();
    rawModels.forEach((rawModel, index) => {
      const where = `providers.${providerId}.models[${index}]`;
      const parsed = modelSchema.strict().safeParse(rawModel);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          problems.push(`${[where, ...issue.path].join(".")}: ${issue.message}`);
        }
        return;
      }
      if (seen.has(parsed.data.id)) {
        problems.push(`${where}: duplicate id "${parsed.data.id}"`);
      }
      seen.add(parsed.data.id);
      if (
        parsed.data.minPluginVersion !== undefined &&
        !semverValid(parsed.data.minPluginVersion)
      ) {
        problems.push(`${where}.minPluginVersion: not a version`);
      }
    });
  }

  return problems;
}

/** Whether `a` should be used in place of `b`. A tie goes to `a`. */
export function isAtLeastAsNew(a: ModelCatalog, b: ModelCatalog) {
  return Date.parse(a.updatedAt) >= Date.parse(b.updatedAt);
}
