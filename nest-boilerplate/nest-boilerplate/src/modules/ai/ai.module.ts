import { ChatModule } from "./chat/chat.module";
import { InvestigationModelController } from "./investigation/investigation-model.controller";
import { InvestigationModelService, INVESTIGATION_MODEL_SETTINGS, INVESTIGATION_MODEL_TRANSPORT, INVESTIGATION_MODEL_CURRENT, INVESTIGATION_MODEL_CLOCK } from "./investigation/investigation-model.service";
import { PostgresModelRequestStore, INVESTIGATION_MODEL_STORE } from "./investigation/investigation-model.store";
import { INVESTIGATION_GEMINI_CONFIGURATION, investigationGeminiConfiguration } from "@/config/investigation-gemini.settings";
import { GeminiInvestigationProvider } from "./investigation/gemini-investigation.provider";
import { appConfig } from "@/config";
import { SimulationModule } from "@/modules/simulation/simulation.module";
import { SimulationService } from "@/modules/simulation/simulation.service";
import { InvestigationController } from "./investigation/investigation.controller";
import { InvestigationService, INVESTIGATION_SETTINGS, INVESTIGATION_EXECUTOR, INVESTIGATION_CLOCK } from "./investigation/investigation.service";
import { PostgresInvestigationStore, INVESTIGATION_STORE } from "./investigation/investigation.store";
import { CurrentInvestigationSource, INVESTIGATION_SOURCE } from "./investigation/investigation.source";
import { Module } from "@nestjs/common";
import { DesignsModule } from "@/modules/designs/designs.module";
import { AiController } from "@/modules/ai/ai.controller";
import { AiService } from "@/modules/ai/ai.service";
import { AiDescribeService } from "@/modules/ai/ai-describe.service";
import { AiFixIntentService } from "@/modules/ai/ai-fix-intent.service";
import { AiWhatIfService } from "@/modules/ai/ai-what-if.service";
import { AiTasksController } from "@/modules/ai/ai-tasks.controller";
import { AiTaskService } from "@/modules/ai/ai-task.service";
import { AiMemory } from "@/modules/ai/ai-memory";
import { AiQuota } from "@/modules/ai/ai-quota";
import { OllamaProvider } from "@/modules/ai/ollama.provider";
import { EXPLANATION_PROVIDER } from "@/modules/ai/provider";
import { selectProvider } from "@/modules/ai/provider.factory";
import { AI_FETCH, AI_SETTINGS, GROQ_CREDENTIALS, AiSettings, aiSettings, groqCredentials } from "@/modules/ai/ai.settings";
@Module({
  imports: [DesignsModule, SimulationModule, ChatModule],
  controllers: [AiController, AiTasksController, InvestigationController, InvestigationModelController],
  providers: [
    InvestigationService,
    InvestigationModelService,
    { provide: INVESTIGATION_MODEL_STORE, useClass: PostgresModelRequestStore },
    { provide: INVESTIGATION_GEMINI_CONFIGURATION, useFactory: () => investigationGeminiConfiguration(appConfig.env) },
    { provide: INVESTIGATION_MODEL_TRANSPORT, inject: [INVESTIGATION_GEMINI_CONFIGURATION], useFactory: (config: ReturnType<typeof investigationGeminiConfiguration>) => new GeminiInvestigationProvider(config.provider) },
    { provide: INVESTIGATION_MODEL_SETTINGS, inject: [INVESTIGATION_GEMINI_CONFIGURATION], useFactory: (config: ReturnType<typeof investigationGeminiConfiguration>) => config.settings },
    { provide: INVESTIGATION_MODEL_CURRENT, useExisting: INVESTIGATION_SOURCE },
    { provide: INVESTIGATION_MODEL_CLOCK, useValue: () => new Date() },
    { provide: INVESTIGATION_STORE, useClass: PostgresInvestigationStore },
    { provide: INVESTIGATION_SOURCE, useClass: CurrentInvestigationSource },
    { provide: INVESTIGATION_EXECUTOR, useExisting: SimulationService },
    { provide: INVESTIGATION_SETTINGS, useFactory: () => ({ enabled: appConfig.env.AI_ENABLED && appConfig.env.AI_INVESTIGATION_ENABLED }) },
    { provide: INVESTIGATION_CLOCK, useValue: () => new Date() },
    AiService,
    AiTaskService,
    AiDescribeService,
    AiFixIntentService,
    AiWhatIfService,
    AiMemory,
    AiQuota,
    OllamaProvider,
    { provide: AI_SETTINGS, useFactory: aiSettings },
    { provide: AI_FETCH, useValue: globalThis.fetch.bind(globalThis) },
    { provide: GROQ_CREDENTIALS, useFactory: groqCredentials },
    {
      // The provider is chosen by configuration and never switches silently to another.
      provide: EXPLANATION_PROVIDER,
      inject: [AI_SETTINGS, OllamaProvider, GROQ_CREDENTIALS, AI_FETCH],
      useFactory: (settings: AiSettings, ollama: OllamaProvider, credentials: { apiKey: string }, fetcher: typeof fetch) =>
        selectProvider(settings, ollama, credentials, fetcher),
    },
  ],
  exports: [AiService, AiTaskService],
})
export class AiModule {}
