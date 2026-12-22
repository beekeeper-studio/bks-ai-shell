export const defaultTemperature = 0.7;

export type AvailableProviders = keyof typeof providerConfigs;

export type AvailableProvidersWithDynamicModels = {
  [K in keyof typeof providerConfigs]: 'supportsRuntimeModels' extends keyof typeof providerConfigs[K]
    ? typeof providerConfigs[K]['supportsRuntimeModels'] extends true
      ? K
      : never
    : never;
}[keyof typeof providerConfigs];

/**
 * What the plugin knows about one model.
 *
 * The models of the API key providers (Anthropic, Google, Z.AI, OpenAI and
 * DeepSeek) are not listed in this file. They come from the model catalog,
 * `catalog/v1/models.json`, which is bundled with the plugin and refreshed at
 * runtime - see `src/stores/modelCatalog.ts`. A provider whose models are fixed
 * in code, like the mock provider, keeps a `models` array in its entry below.
 */
export type ModelInfo = {
  id: string;
  displayName: string;
  contextWindow?: number;
  /** The temperature to send. Falls back to `defaultTemperature`. */
  temperature?: number;
  /**
   * `adaptive` marks the models that think by default. Those are the only ones
   * a thinking config is sent for - see AnthropicProvider.
   */
  thinking?: "adaptive";
  /** A deprecated model is off until the user turns it on. */
  status?: "active" | "deprecated";
};

export const providerConfigs = {
  anthropic: {
    displayName: "Anthropic",
    supportsRuntimeModels: false,
  },
  google: {
    displayName: "Google",
    supportsRuntimeModels: false,
  },
  zai: {
    displayName: "Z.AI (GLM)",
    supportsRuntimeModels: false,
  },
  openai: {
    displayName: "OpenAI",
    supportsRuntimeModels: false,
  },
  deepseek: {
    displayName: "DeepSeek",
    supportsRuntimeModels: false,
  },
  openaiCompat: {
    displayName: "OpenAI-Compatible",
    models: [],
    /** Models are fetched at runtime */
    supportsRuntimeModels: true,
  },
  ollama: {
    displayName: "Ollama",
    models: [],
    /** Models are fetched at runtime */
    supportsRuntimeModels: true,
  },
  mock: {
    displayName: "[DEV] Mock",
    models: [
      {
        id: "mock",
        displayName: "[DEV] Mock",
        contextWindow: 32_000,
        temperature: defaultTemperature,
      },
      {
        id: "mock-compact",
        displayName: "[DEV] Mock compact",
        contextWindow: 64_000,
        temperature: defaultTemperature,
      },
    ],
    supportsRuntimeModels: false,
  },
} as const;
