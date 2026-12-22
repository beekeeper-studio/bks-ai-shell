import type { AvailableProviders, ModelInfo } from "@/config";
import { useModelCatalogStore } from "@/stores/modelCatalog";
import { BaseProvider } from "@/providers/BaseProvider";
import { createOpenAI } from "@ai-sdk/openai";

export class OpenAIProvider extends BaseProvider {
  constructor(private options: { apiKey: string }) {
    super();
  }

  get providerId(): AvailableProviders {
    return "openai";
  }

  getModel(id: string) {
    return createOpenAI({
      apiKey: this.options.apiKey,
    }).languageModel(id);
  }

  async listModels(): Promise<ModelInfo[]> {
    return useModelCatalogStore().modelsFor("openai");
  }
}
