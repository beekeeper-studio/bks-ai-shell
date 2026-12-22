import { defineStore } from "pinia";
import { markRaw, type Raw } from "vue";
import type {
  AvailableProviders,
  AvailableProvidersWithDynamicModels,
  ModelInfo,
} from "@/config";
import { providerConfigs } from "@/config";
import type { CatalogProviderId } from "@/modelCatalog/schema";
import { useConfigurationStore } from "./configuration";
import { useInternalDataStore } from "./internalData";
import { useModelCatalogStore } from "./modelCatalog";
import { useTabState } from "./tabState";
import { createProvider } from "@/providers";
import _ from "lodash";
import { ProviderSyncError } from "@/utils/ProviderSyncError";
import { matchModel } from "@/utils";
import {
  type ConnectionInfo,
  getAppVersion,
  getConnectionInfo,
  getTables,
  getViewContext,
  log,
  type PluginViewContext,
} from "@beekeeperstudio/plugin";
import type { Entity } from "@beekeeperstudio/ui-kit";
import gt from "semver/functions/gt";
import { getDefaultInstructions } from "@/instructions";

/** How often an open tab looks for a newer model catalog. */
const MODEL_CATALOG_POLL_MS = 10 * 60 * 1000;

export type Model = ModelInfo & {
  provider: AvailableProviders;
  providerDisplayName: (typeof providerConfigs)[AvailableProviders]["displayName"];
  enabled: boolean;
  /** Available if the api key is set. */
  available: boolean;
  removable: boolean;
};

export type ModelProvider = {
  id: AvailableProviders;
  displayName: string;
  models: Model[];
};

type ChatState = {
  /** The active model. E.g. Claude 4 Sonnet, Claude 3.5, etc. */
  model?: Model;
  errors: ProviderSyncError[];
  defaultInstructions: string;
  entities: Entity[];
  connectionInfo: ConnectionInfo;
  appVersion: Awaited<ReturnType<typeof getAppVersion>>;
  viewContext?: Raw<PluginViewContext>;
};

// the first argument is a unique id of the store across your application
export const useChatStore = defineStore("chat", {
  state: (): ChatState => ({
    model: undefined,
    errors: [],
    defaultInstructions: "",
    entities: [],
    connectionInfo: {
      id: -1,
      connectionType: "postgresql",
      databaseType: "mysql",
      workspaceId: -1,
      connectionName: "",
      databaseName: "",
      readOnlyMode: true,
    },
    appVersion: "900.0.0",
    viewContext: undefined,
  }),
  getters: {
    providers(): ModelProvider[] {
      const config = useConfigurationStore();
      const catalog = useModelCatalogStore();
      /** The models of an API key provider, which come from the catalog. */
      const catalogModels = (provider: CatalogProviderId, apiKey: string) =>
        catalog.modelsFor(provider).map((m) => ({
          ...m,
          provider,
          providerDisplayName: providerConfigs[provider].displayName,
          available: !!apiKey,
          enabled: !!apiKey && config.isModelEnabled(provider, m),
          removable: false,
        }));
      const openaiModels = catalogModels(
        "openai",
        config["providers.openai.apiKey"],
      );
      const anthropicModels = catalogModels(
        "anthropic",
        config["providers.anthropic.apiKey"],
      );
      const googleModels = catalogModels(
        "google",
        config["providers.google.apiKey"],
      );
      const deepseekModels = catalogModels(
        "deepseek",
        config["providers.deepseek.apiKey"],
      );
      const zaiModels = catalogModels("zai", config["providers.zai.apiKey"]);
      const userDefinedModels = config.models.map((m) => ({
        ...m,
        provider: m.providerId,
        providerDisplayName: providerConfigs[m.providerId].displayName,
        available: true,
        enabled: !config.disabledModels.some(
          (disabled) =>
            m.id === disabled.modelId && disabled.providerId === m.providerId,
        ),
        removable: false,
      }));

      const mockModels = import.meta.env.MODE === "development"
        ? providerConfigs.mock.models.map((m) => ({
            ...m,
            provider: "mock" as const,
            providerDisplayName: providerConfigs.mock.displayName,
            available: true,
            enabled: !config.disabledModels.some(
              (disabled) =>
                m.id === disabled.modelId && disabled.providerId === "mock",
            ),
            removable: false,
          }))
        : [];

      return [
        {
          id: "openai",
          displayName: providerConfigs.openai.displayName,
          models: openaiModels,
        },
        {
          id: "anthropic",
          displayName: providerConfigs.anthropic.displayName,
          models: anthropicModels,
        },
        {
          id: "google",
          displayName: providerConfigs.google.displayName,
          models: googleModels,
        },
        {
          id: "zai",
          displayName: providerConfigs.zai.displayName,
          models: zaiModels,
        },
        {
          id: "deepseek",
          displayName: providerConfigs.deepseek.displayName,
          models: deepseekModels,
        },
        {
          id: "openaiCompat",
          displayName: providerConfigs.openaiCompat.displayName,
          models: userDefinedModels.filter(
            (model) => model.provider === "openaiCompat",
          ),
        },
        {
          id: "ollama",
          displayName: providerConfigs.ollama.displayName,
          models: userDefinedModels.filter(
            (model) => model.provider === "ollama",
          ),
        },
        {
          id: "mock",
          displayName: providerConfigs.mock.displayName,
          models: mockModels,
        },
      ];
    },
    models(): Model[] {
      return this.providers.flatMap((provider) => provider.models);
    },
    systemPrompt(state) {
      const config = useConfigurationStore();
      return (
        state.defaultInstructions +
        "\n" +
        config.customInstructions +
        "\n" +
        config.currentConnectionInstructions
      ).trim();
    },
    // FIXME move this to UI Kit?
    formatterDialect(state) {
      const d = state.connectionInfo.databaseType;
      if (d === "sqlserver") return "tsql";
      if (d === "sqlite") return "sqlite";
      if (d === "oracle") return "plsql";
      if (d === "postgresql") return "postgresql";
      if (d === "redshift") return "redshift";
      if (d === "cassandra") return "sql";
      if (d === "duckdb") return "sql";
      if (d === "trino") return "trino";
      if (d === "surrealdb") return "sql";
      return "mysql"; // we want this as the default
    },
    // FIXME move this to UI Kit?
    identifierDialect(state) {
      const mappings: Record<string, string> = {
        sqlserver: "mssql",
        sqlite: "sqlite",
        cockroachdb: "psql",
        postgresql: "psql",
        mysql: "mysql",
        mariadb: "mysql",
        tidb: "mysql",
        redshift: "psql",
      };
      return mappings[state.connectionInfo.databaseType] || "generic";
    },
    languageId(state) {
      const d = state.connectionInfo.databaseType;
      if (d === "cassandra") return "text/x-cassandra";
      if (d === "clickhouse") return "text/x-mysql";
      if (d === "mysql" || d === "mariadb") return "text/x-mysql";
      if (d === "postgresql" || d === "redshift") return "text/x-pgsql";
      if (d === "redis") return "text/x-redis";
      if (d === "sqlite" || d === "libsql") return "text/x-sqlite";
      return "text/x-sql";
    },
    sqlOrCode(state) {
      if (
        state.connectionInfo.databaseType === "redis" ||
        state.connectionInfo.databaseType === "mongodb"
      ) {
        return "code";
      }
      return "sql";
    },
    queryOrCode() {
      if (this.sqlOrCode === "sql") {
        return "query";
      }
      return "code";
    },
    supportOpenInQueryEditor(state) {
      return gt(state.appVersion, "5.3.0");
    },
    /**
     * The context limit is the actual `contextWindow` - `outputTokens`.
     * For most models, reserved `outputTokens` are 32K. If the `contextWindow`
     * is less than 32K, we will reserve 25% of the `contextWindow` instead.
     **/
    contextLeftUntilAutoCompact(state): number {
      if (typeof state.model?.contextWindow !== "number") {
        return 100;
      }

      const totalTokens = useTabState().messages.findLast(
        (m) =>
          m.role === "assistant" &&
          typeof m.metadata?.usage?.totalTokens === "number",
      )?.metadata?.usage?.totalTokens;

      if (typeof totalTokens !== "number") {
        return 100;
      }

      // Reserve 32K tokens or 25% for output tokens
      const outputTokens = Math.min(
        32_000,
        Math.floor(state.model.contextWindow * 0.25)
      );
      const contextLimit = state.model.contextWindow - outputTokens;
      const contextUsage = totalTokens / contextLimit;
      return (1 - contextUsage) * 100;
    },
    contextOverflow(): boolean {
      return this.contextLeftUntilAutoCompact <= 0;
    },
  },
  actions: {
    async initialize() {
      const internal = useInternalDataStore();
      const config = useConfigurationStore();
      const tabState = useTabState();
      await config.sync();
      await internal.sync();
      await tabState.sync();
      await useModelCatalogStore().load();

      this.viewContext = markRaw(await getViewContext());

      this.model = (
        this.models.find(
          (m) => m.id === internal.lastUsedModelId && m.enabled,
        ) || this.models.find((m) => m.enabled)
      ) as Model | undefined;

      internal.lastUsedModelId = this.model?.id;

      this.refreshModelCatalog().catch(log.error);
      // A tab can stay open for days, so keep looking. Most runs only read
      // what is saved: the server is asked at most once per check interval.
      setInterval(() => {
        this.refreshModelCatalog().catch(log.error);
      }, MODEL_CATALOG_POLL_MS);
      this.syncProvider("openaiCompat");
      this.syncProvider("ollama");
      getDefaultInstructions()
        .then((instructions) => {
          this.defaultInstructions = instructions;
        })
        .catch(log.error);
      getTables()
        .then((tables) => {
          this.entities = tables.map((table) => ({
            name: table.name,
            schema: table.schema,
            entityType: "table",
          }));
        })
        .catch(log.error);
      getAppVersion()
        .then((version) => {
          this.appVersion = version;
        })
        .catch(log.error);
      getConnectionInfo()
        .then((info) => {
          this.connectionInfo = info;
        })
        .catch(log.error);
    },
    /**
     * Look for a newer model catalog. With `force`, the check runs now and a
     * failure is thrown; otherwise it follows the user's setting and stays quiet.
     *
     * @returns true if the list of models changed
     */
    async refreshModelCatalog(options?: { force?: boolean }) {
      const changed = await useModelCatalogStore().refresh(options);
      if (changed) {
        // Keep the selection, with the model's new details. A model that is no
        // longer in the catalog gives way to the first enabled one.
        const selected = this.model;
        this.model = ((selected &&
          this.models.find((m) => matchModel(m, selected))) ||
          this.models.find((m) => m.enabled)) as Model | undefined;
      }
      return changed;
    },
    /** List the models for a provider and store them in the internal data store. */
    async syncProvider(provider: AvailableProvidersWithDynamicModels) {
      const config = useConfigurationStore();
      try {
        const errorIdx = this.errors.findIndex(
          (e) => e.providerId === provider,
        );
        if (errorIdx !== -1) {
          this.errors.splice(errorIdx, 1);
        }

        // Get old models before fetching new ones
        const oldModels = config.getModelsByProvider(provider) || [];

        // Fetch new models
        const newModels = await createProvider(provider).listModels();

        // Find which models are actually NEW (not in old list)
        const newModelIds = newModels
          .filter(
            (newModel) => !oldModels.some((old) => old.id === newModel.id),
          )
          .map((m) => m.id);

        // Update the model list first
        await config.setModels(provider, newModels);

        // Disable ONLY the new models
        await config.disableModels(
          newModelIds.map((modelId) => ({
            modelId,
            providerId: provider,
          })),
        );
      } catch (e) {
        if (
          provider === "ollama" &&
          e instanceof TypeError &&
          e.message === "Failed to fetch"
        ) {
          this.errors.push(
            new ProviderSyncError("Failed to fetch models from Ollama. [1]", {
              providerId: provider,
              cause: e,
            }),
          );
        } else {
          console.error(e);
          const error = e as Error | undefined;
          this.errors.push(
            new ProviderSyncError(error?.message ?? "Unknown error", {
              providerId: provider,
              cause: e,
            }),
          );
        }
        config.setModels(provider, []);
      }
    },
  },
});
