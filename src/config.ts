export const defaultTemperature = 0.7;

export type AvailableProviders = keyof typeof providerConfigs;

export type AvailableProvidersWithDynamicModels = {
  [K in keyof typeof providerConfigs]: 'supportsRuntimeModels' extends keyof typeof providerConfigs[K]
    ? typeof providerConfigs[K]['supportsRuntimeModels'] extends true
      ? K
      : never
    : never;
}[keyof typeof providerConfigs];

export type AvailableModels<T extends AvailableProviders | unknown = unknown> =
  T extends AvailableProviders
  ? (typeof providerConfigs)[T]["models"][number]
  : (typeof providerConfigs)[AvailableProviders]["models"][number];

export type ModelInfo = {
  id: string;
  displayName: string;
  contextWindow?: number;
};

export const providerConfigs = {
  anthropic: {
    displayName: "Anthropic",
    /** @link https://docs.anthropic.com/en/docs/about-claude/models/overview */
    /**
     * `adaptiveThinking` marks the models that think by default. Those are the
     * only ones we send a thinking config for - see AnthropicProvider.
     */
    models: [
      {
        id: 'claude-fable-5-2',
        displayName: 'claude-fable-5-2',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: true,
      },
      {
        id: 'claude-haiku-5-5',
        displayName: 'claude-haiku-5-5',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: true,
      },
      {
        id: 'claude-sonnet-5-5',
        displayName: 'claude-sonnet-5-5',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: true,
      },
      {
        id: 'claude-opus-5-5',
        displayName: 'claude-opus-5-5',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: true,
      },
      {
        id: 'claude-fable-5-1',
        displayName: 'claude-fable-5-1',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: true,
      },
      {
        id: 'claude-fable-5',
        displayName: 'claude-fable-5',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: true,
      },
      {
        id: 'claude-opus-5',
        displayName: 'claude-opus-5',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: true,
      },
      {
        id: 'claude-sonnet-5',
        displayName: 'claude-sonnet-5',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: true,
      },
      {
        id: 'claude-opus-4-8',
        displayName: 'claude-opus-4-8',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: false,
      },
      {
        id: 'claude-opus-4-7',
        displayName: 'claude-opus-4-7',
        contextWindow: 1_000_000,
        temperature: 1,
        adaptiveThinking: false,
      },
      {
        id: "claude-sonnet-4-6",
        displayName: "claude-sonnet-4-6",
        contextWindow: 1_000_000,
        temperature: defaultTemperature,
        adaptiveThinking: false,
      },
      {
        id: "claude-opus-4-6",
        displayName: "claude-opus-4-6",
        contextWindow: 1_000_000,
        temperature: defaultTemperature,
        adaptiveThinking: false,
      },
      {
        id: "claude-opus-4-5-20251101",
        displayName: "claude-opus-4-5",
        contextWindow: 200_000,
        temperature: defaultTemperature,
        adaptiveThinking: false,
      },
      {
        id: "claude-sonnet-4-5-20250929",
        displayName: "claude-sonnet-4-5",
        contextWindow: 200_000,
        temperature: defaultTemperature,
        adaptiveThinking: false,
      },
      {
        id: "claude-haiku-4-5-20251001",
        displayName: "claude-haiku-4-5",
        contextWindow: 200_000,
        temperature: defaultTemperature,
        adaptiveThinking: false,
      },
    ],
    supportsRuntimeModels: false,
  },
  google: {
    displayName: "Google",
    /** @link https://ai.google.dev/gemini-api/docs/models */
    models: [
      {
        id: "gemini-4-hydrogen",
        displayName: "gemini-4-hydrogen",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-4-carbon",
        displayName: "gemini-4-carbon",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-4-argon",
        displayName: "gemini-4-argon",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-3.8-flash",
        displayName: "gemini-3.8-flash",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-3.7-flash",
        displayName: "gemini-3.7-flash",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-3.6-flash",
        displayName: "gemini-3.6-flash",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-3.5-flash",
        displayName: "gemini-3.5-flash",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-3.5-flash-lite",
        displayName: "gemini-3.5-flash-lite",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-3.1-pro-preview",
        displayName: "gemini-3.1-pro-preview",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-3-flash-preview",
        displayName: "gemini-3-flash-preview",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-3.1-flash-lite",
        displayName: "gemini-3.1-flash-lite",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-2.5-pro",
        displayName: "gemini-2.5-pro",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-2.5-flash",
        displayName: "gemini-2.5-flash",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
      {
        id: "gemini-2.5-flash-lite",
        displayName: "gemini-2.5-flash-lite",
        contextWindow: 1_048_576,
        temperature: defaultTemperature,
      },
    ],
    supportsRuntimeModels: false,
  },
  zai: {
    displayName: "Z.AI (GLM)",
    /** @link https://docs.z.ai/devpack/overview */
    models: [
      {
        id: "glm-5.2",
        displayName: "glm-5.2",
        contextWindow: 1_000_000,
        temperature: defaultTemperature,
      },
      {
        id: "glm-5.1",
        displayName: "glm-5.1",
        contextWindow: 200_000,
        temperature: defaultTemperature,
      },
      {
        id: "glm-5",
        displayName: "glm-5",
        contextWindow: 200_000,
        temperature: defaultTemperature,
      },
      {
        id: "glm-5-turbo",
        displayName: "glm-5-turbo",
        contextWindow: 200_000,
        temperature: defaultTemperature,
      },
      {
        id: "glm-4.7",
        displayName: "glm-4.7",
        contextWindow: 200_000,
        temperature: defaultTemperature,
      },
      {
        id: "glm-4.7-flashx",
        displayName: "glm-4.7-flashx",
        contextWindow: 200_000,
        temperature: defaultTemperature,
      },
      {
        id: "glm-4.7-flash",
        displayName: "glm-4.7-flash",
        contextWindow: 200_000,
        temperature: defaultTemperature,
      },
      {
        id: "glm-4.5-air",
        displayName: "glm-4.5-air",
        contextWindow: 128_000,
        temperature: defaultTemperature,
      },
    ],
    supportsRuntimeModels: false,
  },
  openai: {
    displayName: "OpenAI",
    /** @link https://platform.openai.com/docs/models */
    models: [
      {
        id: "gpt-6.2-astra",
        displayName: "gpt-6.2-astra",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-6.2-sol",
        displayName: "gpt-6.2-sol",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-6.1-sol",
        displayName: "gpt-6.1-sol",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-6.1-terra",
        displayName: "gpt-6.1-terra",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-6-astra",
        displayName: "gpt-6-astra",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-6-sol",
        displayName: "gpt-6-sol",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-6-luna",
        displayName: "gpt-6-luna",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-5.6-sol",
        displayName: "gpt-5.6-sol",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-5.6-terra",
        displayName: "gpt-5.6-terra",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-5.6-luna",
        displayName: "gpt-5.6-luna",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-5.5-pro",
        displayName: "gpt-5.5-pro",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-5.5",
        displayName: "gpt-5.5",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-5.4-pro",
        displayName: "gpt-5.4-pro",
        contextWindow: 1_050_000,
        temperature: 1,
      },
      {
        id: "gpt-5.4",
        displayName: "gpt-5.4",
        contextWindow: 1_000_000,
        temperature: 1,
      },
      {
        id: "gpt-5.4-mini",
        displayName: "gpt-5.4-mini",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-5.4-nano",
        displayName: "gpt-5.4-nano",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-5.2-pro-2025-12-11",
        displayName: "gpt-5.2-pro",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-5.2-2025-12-11",
        displayName: "gpt-5.2",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-5.1",
        displayName: "gpt-5.1",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-5",
        displayName: "gpt-5",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-5-pro-2025-10-06",
        displayName: "gpt-5-pro",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-5-mini",
        displayName: "gpt-5-mini",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-5-nano",
        displayName: "gpt-5-nano",
        contextWindow: 400_000,
        temperature: 1,
      },
      {
        id: "gpt-4.1",
        displayName: "gpt-4.1",
        contextWindow: 1_047_576,
        temperature: defaultTemperature,
      },
      {
        id: "gpt-4.1-mini",
        displayName: "gpt-4.1-mini",
        contextWindow: 1_047_576,
        temperature: defaultTemperature,
      },
      {
        id: "gpt-4o-mini",
        displayName: "gpt-4o-mini",
        contextWindow: 128_000,
        temperature: defaultTemperature,
      },
      {
        id: "o3",
        displayName: "o3",
        contextWindow: 200_000,
        temperature: defaultTemperature,
      },
      {
        id: "o3-pro",
        displayName: "o3-pro",
        contextWindow: 200_000,
        temperature: defaultTemperature,
      },
    ],
    supportsRuntimeModels: false,
  },
  deepseek: {
    displayName: "DeepSeek",
    /** @link https://api-docs.deepseek.com/api/list-models */
    models: [
      {
        id: "deepseek-v4-flash",
        displayName: "deepseek-v4-flash",
        contextWindow: 1_000_000,
        temperature: defaultTemperature,
      },
      {
        id: "deepseek-v4-pro",
        displayName: "deepseek-v4-pro",
        contextWindow: 1_000_000,
        temperature: defaultTemperature,
      },
    ],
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
  /**
   * Not an API. The app runs the Claude Code installed on this computer,
   * with its own sign-in, and the AI Shell talks to it through the app's
   * agent bridge (see src/agent). A model id is one of Claude Code's own
   * model aliases behind a prefix, so that it cannot be mistaken for another
   * provider's model. No context window, because Claude Code manages its
   * own, and the temperature is not passed on.
   */
  claudeCode: {
    displayName: "Claude (runs Claude Code)",
    models: [
      {
        id: "claude-code:default",
        displayName: "Default via Claude Code",
        contextWindow: undefined,
        temperature: defaultTemperature,
      },
      {
        id: "claude-code:opus",
        displayName: "Opus via Claude Code",
        contextWindow: undefined,
        temperature: defaultTemperature,
      },
      {
        id: "claude-code:sonnet",
        displayName: "Sonnet via Claude Code",
        contextWindow: undefined,
        temperature: defaultTemperature,
      },
      {
        id: "claude-code:haiku",
        displayName: "Haiku via Claude Code",
        contextWindow: undefined,
        temperature: defaultTemperature,
      },
      {
        id: "claude-code:fable",
        displayName: "Fable via Claude Code",
        contextWindow: undefined,
        temperature: defaultTemperature,
      },
    ],
    supportsRuntimeModels: false,
  },
} as const;

/** The agent that the `claudeCode` provider talks to, as the app names it. */
export const claudeCodeAgentId = "claude-code";

/**
 * Deprecated models are disabled by default. They are still available for use,
 * but when the retirement date is met, they will be removed.
 **/
export const disabledModelsByDefault: {
  providerId: AvailableProviders;
  modelId: string;
}[] = [
    // ===== Google =====
    // https://ai.google.dev/gemini-api/docs/deprecations

    // Legacy since June 17, 2025; no shutdown date announced as of this writing
    {
      providerId: "google" as const,
      modelId: "gemini-2.5-pro",
    },

    // ===== OpenAI =====
    // https://platform.openai.com/docs/deprecations

    //
    //

    // ===== Anthropic =====
    // https://docs.claude.com/en/docs/about-claude/model-deprecations

    //
    //
  ];
