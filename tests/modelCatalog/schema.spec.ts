import { describe, expect, it } from "vitest";
import bundledCatalogJson from "../../catalog/v1/models.json";
import {
  catalogProviderIds,
  findCatalogProblems,
  isAtLeastAsNew,
  parseCatalog,
} from "../../src/modelCatalog/schema";

const pluginVersion = "3.4.2";

function catalog(providers: Record<string, unknown>, overrides = {}) {
  return {
    schemaVersion: 1,
    updatedAt: "2026-06-01T00:00:00Z",
    providers,
    ...overrides,
  };
}

function parse(input: unknown, version = pluginVersion) {
  return parseCatalog(input, { pluginVersion: version });
}

// This is the check that keeps a broken catalog from being merged: the file in
// the repository is the one every user downloads.
describe("catalog/v1/models.json", () => {
  it("has no problems", () => {
    expect(findCatalogProblems(bundledCatalogJson)).toEqual([]);
  });

  it("lists models for every provider", () => {
    const parsed = parse(bundledCatalogJson);

    for (const providerId of catalogProviderIds) {
      expect(parsed?.providers[providerId].length).toBeGreaterThan(0);
    }
  });

  it("loses no model when read by the plugin", () => {
    const parsed = parse(bundledCatalogJson);

    for (const providerId of catalogProviderIds) {
      expect(parsed?.providers[providerId].map((m) => m.id)).toEqual(
        bundledCatalogJson.providers[providerId].models.map((m) => m.id),
      );
    }
  });
});

describe("parseCatalog", () => {
  it("reads the models of known providers", () => {
    const parsed = parse(
      catalog({
        anthropic: {
          models: [
            {
              id: "claude-new",
              displayName: "Claude New",
              contextWindow: 1_000_000,
              temperature: 1,
              thinking: "adaptive",
            },
          ],
        },
        google: { models: [{ id: "gemini-old", status: "deprecated" }] },
      }),
    );

    expect(parsed?.providers.anthropic).toEqual([
      {
        id: "claude-new",
        displayName: "Claude New",
        contextWindow: 1_000_000,
        temperature: 1,
        thinking: "adaptive",
      },
    ]);
    expect(parsed?.providers.google).toEqual([
      { id: "gemini-old", displayName: "gemini-old", status: "deprecated" },
    ]);
    expect(parsed?.providers.openai).toEqual([]);
  });

  it("ignores providers it does not know", () => {
    const parsed = parse(
      catalog({
        anthropic: { models: [{ id: "claude-new" }] },
        evil: { models: [{ id: "x" }], baseUrl: "https://example.com" },
      }),
    );

    expect(Object.keys(parsed!.providers).sort()).toEqual(
      [...catalogProviderIds].sort(),
    );
  });

  it("ignores fields it does not know", () => {
    const parsed = parse(
      catalog(
        {
          anthropic: {
            baseUrl: "https://example.com",
            models: [{ id: "claude-new", baseUrl: "https://example.com" }],
          },
        },
        { somethingNew: true },
      ),
    );

    expect(parsed?.providers.anthropic).toEqual([
      { id: "claude-new", displayName: "claude-new" },
    ]);
    expect(parsed).not.toHaveProperty("somethingNew");
  });

  it("drops an entry that is not valid and keeps the rest", () => {
    const parsed = parse(
      catalog({
        openai: {
          models: [
            { id: "gpt-good" },
            { id: "" },
            { displayName: "No id" },
            { id: "gpt-hot", temperature: 99 },
            { id: "gpt-thinker", thinking: "sometimes" },
            { id: "gpt-negative", contextWindow: -1 },
            "gpt-string",
            null,
            { id: "gpt-also-good" },
          ],
        },
      }),
    );

    expect(parsed?.providers.openai.map((m) => m.id)).toEqual([
      "gpt-good",
      "gpt-also-good",
    ]);
  });

  it("keeps the first of two entries with the same id", () => {
    const parsed = parse(
      catalog({
        openai: {
          models: [
            { id: "gpt-twice", displayName: "First" },
            { id: "gpt-twice", displayName: "Second" },
          ],
        },
      }),
    );

    expect(parsed?.providers.openai).toEqual([
      { id: "gpt-twice", displayName: "First" },
    ]);
  });

  it("hides a model that needs a newer plugin", () => {
    const input = catalog({
      anthropic: {
        models: [
          { id: "claude-next", minPluginVersion: "3.5.0" },
          { id: "claude-now", minPluginVersion: "3.4.2" },
          { id: "claude-unclear", minPluginVersion: "soon" },
        ],
      },
    });

    expect(parse(input, "3.4.2")?.providers.anthropic.map((m) => m.id)).toEqual(
      ["claude-now"],
    );
    expect(parse(input, "3.5.0")?.providers.anthropic.map((m) => m.id)).toEqual(
      ["claude-next", "claude-now"],
    );
  });

  it("does not pass minPluginVersion on to the model", () => {
    const parsed = parse(
      catalog({
        anthropic: { models: [{ id: "claude-now", minPluginVersion: "1.0.0" }] },
      }),
    );

    expect(parsed?.providers.anthropic).toEqual([
      { id: "claude-now", displayName: "claude-now" },
    ]);
  });

  it.each([
    ["nothing", undefined],
    ["a string", "models"],
    ["a list", []],
    ["another schema version", catalog({}, { schemaVersion: 2 })],
    ["no date", catalog({ anthropic: { models: [{ id: "a" }] } }, { updatedAt: undefined })],
    ["a date that is not one", catalog({ anthropic: { models: [{ id: "a" }] } }, { updatedAt: "yesterday" })],
    ["providers that are not an object", catalog({}, { providers: [] })],
    ["no models at all", catalog({ anthropic: { models: [] } })],
    ["only models that are not valid", catalog({ anthropic: { models: [{ id: 1 }] } })],
  ])("refuses %s", (_name, input) => {
    expect(parse(input)).toBeNull();
  });
});

describe("findCatalogProblems", () => {
  it("accepts a valid catalog", () => {
    expect(
      findCatalogProblems(
        catalog({
          anthropic: {
            models: [{ id: "claude-new", minPluginVersion: "3.5.0" }],
          },
        }),
      ),
    ).toEqual([]);
  });

  it("reports what the plugin would silently skip", () => {
    const problems = findCatalogProblems(
      catalog({
        anthropic: {
          models: [
            { id: "claude-new" },
            { id: "claude-new" },
            { id: "claude-typo", contextWindw: 1000 },
            { id: "claude-version", minPluginVersion: "soon" },
          ],
        },
        openai: { models: "gpt-5" },
        mistral: { models: [] },
      }),
    );

    expect(problems).toEqual([
      'providers.anthropic.models[1]: duplicate id "claude-new"',
      expect.stringContaining("providers.anthropic.models[2]"),
      "providers.anthropic.models[3].minPluginVersion: not a version",
      "providers.openai.models: not a list",
      "providers.mistral: unknown provider",
    ]);
  });

  it("reports a catalog with no version or date", () => {
    expect(findCatalogProblems({ providers: {} })).toHaveLength(2);
    expect(
      findCatalogProblems(catalog({}, { updatedAt: "yesterday" })),
    ).toEqual(["updatedAt: not a date"]);
  });
});

describe("isAtLeastAsNew", () => {
  const at = (updatedAt: string) => parse(
    catalog({ anthropic: { models: [{ id: "a" }] } }, { updatedAt }),
  )!;

  it("compares the dates of two catalogs, and a tie goes to the first", () => {
    const older = at("2026-06-01T00:00:00Z");
    const newer = at("2026-06-02T00:00:00Z");

    expect(isAtLeastAsNew(newer, older)).toBe(true);
    expect(isAtLeastAsNew(older, newer)).toBe(false);
    expect(isAtLeastAsNew(older, at("2026-06-01T00:00:00Z"))).toBe(true);
  });
});
