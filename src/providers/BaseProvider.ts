import { log } from "@beekeeperstudio/plugin";
import {
  convertToModelMessages,
  generateObject,
  type LanguageModel,
  stepCountIs,
  streamText,
  type ToolSet,
} from "ai";
import type {
  AvailableProviders,
  ModelInfo,
} from "@/config";
import { defaultTemperature, providerConfigs } from "@/config";
import type { UIMessage } from "@/types";
import { z } from "zod/v3";
import {
  APICallError,
  // InvalidToolArgumentsError,
  NoSuchModelError,
  NoSuchProviderError,
  NoSuchToolError,
  // ToolExecutionError,
} from "ai";
import type { ProviderOptions } from "@ai-sdk/provider-utils";

export type Messages = UIMessage[];

export type StreamOptions = {
  messages: Messages;
  signal?: AbortSignal;
  tools: ToolSet;
  modelId: string;
  temperature?: number;
  systemPrompt?: string;
};

export abstract class BaseProvider {
  abstract get providerId(): AvailableProviders;

  abstract getModel(id: string): LanguageModel;

  getProviderOptions(_modelId: string): ProviderOptions | undefined {
    return undefined;
  }

  async stream(options: StreamOptions) {
    const isCompactPrompt =
      options.messages[options.messages.length - 1]?.metadata?.isCompactPrompt;
    const config = providerConfigs[this.providerId]
      .models
      .find((m) => m.id === options.modelId);
    const result = streamText({
      model: this.getModel(options.modelId),
      messages: await this.convertToModelMessages(options.messages),
      abortSignal: options.signal,
      system: options.systemPrompt,
      // The tools stay declared so the history matches what Claude signed, but compacting must not call them.
      tools: options.tools,
      toolChoice: isCompactPrompt ? "none" : undefined,
      stopWhen: stepCountIs(100),
      temperature: options.temperature ?? config?.temperature ?? defaultTemperature,
      providerOptions: this.getProviderOptions(options.modelId),
    });
    return result.toUIMessageStreamResponse({
      originalMessages: options.messages,
      onError: (error) => {
        log.error(error as Error);
        return this.getErrorMessage(error);
      },
      messageMetadata: ({ part }) => {
        if (part.type === "start") {
          return {
            createdAt: Date.now(),
            modelId: options.modelId,
            providerId: this.providerId,
            compactStatus: isCompactPrompt ? "processing" as const : undefined,
          };
        }

        if (part.type === "finish") {
          return {
            usage: part.totalUsage,
            compactStatus: isCompactPrompt ? "complete" as const : undefined,
          };
        }
      },
    });
  }

  async generateObject<OBJECT>(options: {
    modelId: string;
    schema: z.Schema<OBJECT, z.ZodTypeDef, any>;
    prompt: string;
    temperature?: number;
  }) {
    return await generateObject({
      model: this.getModel(options.modelId),
      schema: options.schema,
      prompt: options.prompt,
      temperature: options.temperature,
    });
  }

  /** A short title for a conversation. */
  async generateTitle(options: {
    modelId: string;
    /** What the user wrote first. */
    firstUserText: string;
    /** The request for a title, with the conversation in it. */
    prompt: string;
  }): Promise<string> {
    const res = await this.generateObject({
      modelId: options.modelId,
      schema: z.object({
        title: z.string().describe("The title of the conversation"),
      }),
      prompt: options.prompt,
    });
    return res.object.title;
  }

  abstract listModels(): Promise<ModelInfo[]>;

  getErrorMessage(error: any) {
    if (NoSuchToolError.isInstance(error)) {
      return "The model tried to call a unknown tool.";
    // } else if (InvalidToolArgumentsError.isInstance(error)) {
    //   return "The model called a tool with invalid arguments.";
    } else if (APICallError.isInstance(error)) {
      if (
        (error.data as any)?.error?.code === "invalid_api_key" ||
        (error.data as any)?.error?.message === "invalid x-api-key"
      ) {
        return `The API key is invalid.`;
      }
      return `An error occurred during API call. (${error.message})`;
    } else if (NoSuchProviderError.isInstance(error)) {
      return `Provider ${error.providerId} does not exist.`;
    } else if (NoSuchModelError.isInstance(error)) {
      return `Model ${error.modelId} does not exist.`;
    }
    return  `An error occurred. (${error?.message ?? "Unknown error"})`;
  }

  private async convertToModelMessages(messages: UIMessage[]) {
    return await convertToModelMessages<UIMessage>(messages, {
      convertDataPart(part) {
        if (part.type === "data-editedQuery") {
          return {
            type: "text",
            text:
              "Please run the following code instead:\n```\n" +
              part.data.query +
              "\n```",
          };
        }
      },
    });
  }
}
