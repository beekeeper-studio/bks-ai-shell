/**
 * The AI SDK's language model types, taken from what `ai` exports. The
 * package that declares them (`@ai-sdk/provider`) is not a dependency of
 * this plugin.
 */
import type { LanguageModel } from "ai";

export type LanguageModelV3 = Extract<
  LanguageModel,
  { specificationVersion: "v3" }
>;

export type LanguageModelV3CallOptions = Parameters<
  LanguageModelV3["doStream"]
>[0];

export type ModelMessage = LanguageModelV3CallOptions["prompt"][number];

export type ToolResultPart = Extract<
  Extract<ModelMessage, { role: "tool" }>["content"][number],
  { type: "tool-result" }
>;

export type StreamResult = Awaited<ReturnType<LanguageModelV3["doStream"]>>;

export type GenerateResult = Awaited<ReturnType<LanguageModelV3["doGenerate"]>>;

export type StreamPart =
  StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

export type ModelUsage = Extract<StreamPart, { type: "finish" }>["usage"];

export type ProviderMetadata = NonNullable<
  Extract<StreamPart, { type: "text-start" }>["providerMetadata"]
>;
