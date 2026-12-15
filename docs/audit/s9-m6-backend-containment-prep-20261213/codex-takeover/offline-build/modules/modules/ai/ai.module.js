"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiModule = void 0;
const common_1 = require("@nestjs/common");
const designs_module_1 = require("../designs/designs.module");
const ai_controller_1 = require("./ai.controller");
const ai_service_1 = require("./ai.service");
const ai_describe_service_1 = require("./ai-describe.service");
const ai_fix_intent_service_1 = require("./ai-fix-intent.service");
const ai_what_if_service_1 = require("./ai-what-if.service");
const ai_tasks_controller_1 = require("./ai-tasks.controller");
const ai_task_service_1 = require("./ai-task.service");
const ai_memory_1 = require("./ai-memory");
const ai_quota_1 = require("./ai-quota");
const ollama_provider_1 = require("./ollama.provider");
const provider_1 = require("./provider");
const provider_factory_1 = require("./provider.factory");
const ai_settings_1 = require("./ai.settings");
let AiModule = class AiModule {
};
exports.AiModule = AiModule;
exports.AiModule = AiModule = __decorate([
    (0, common_1.Module)({
        imports: [designs_module_1.DesignsModule],
        controllers: [ai_controller_1.AiController, ai_tasks_controller_1.AiTasksController],
        providers: [
            ai_service_1.AiService,
            ai_task_service_1.AiTaskService,
            ai_describe_service_1.AiDescribeService,
            ai_fix_intent_service_1.AiFixIntentService,
            ai_what_if_service_1.AiWhatIfService,
            ai_memory_1.AiMemory,
            ai_quota_1.AiQuota,
            ollama_provider_1.OllamaProvider,
            { provide: ai_settings_1.AI_SETTINGS, useFactory: ai_settings_1.aiSettings },
            { provide: ai_settings_1.AI_FETCH, useValue: globalThis.fetch.bind(globalThis) },
            { provide: ai_settings_1.GROQ_CREDENTIALS, useFactory: ai_settings_1.groqCredentials },
            {
                provide: provider_1.EXPLANATION_PROVIDER,
                inject: [ai_settings_1.AI_SETTINGS, ollama_provider_1.OllamaProvider, ai_settings_1.GROQ_CREDENTIALS, ai_settings_1.AI_FETCH],
                useFactory: (settings, ollama, credentials, fetcher) => (0, provider_factory_1.selectProvider)(settings, ollama, credentials, fetcher),
            },
        ],
        exports: [ai_service_1.AiService, ai_task_service_1.AiTaskService],
    })
], AiModule);
