import type { AvailableProviders, ModelInfo } from "@/config";
import { useModelCatalogStore } from "@/stores/modelCatalog";
import { BaseProvider } from "@/providers/BaseProvider";
import { createDeepSeek } from "@ai-sdk/deepseek";

export class DeepSeekProvider extends BaseProvider {
  constructor(private options: { apiKey: string }) {
    super();
  }

  get providerId(): AvailableProviders {
    return "deepseek";
  }

  getModel(id: string) {
    return createDeepSeek({
      apiKey: this.options.apiKey,
    }).languageModel(id);
  }

  async listModels(): Promise<ModelInfo[]> {
    return useModelCatalogStore().modelsFor("deepseek");
  }
}
