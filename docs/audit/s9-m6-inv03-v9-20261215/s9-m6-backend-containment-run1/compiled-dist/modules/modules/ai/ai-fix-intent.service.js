"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiFixIntentService = void 0;
const common_1 = require("@nestjs/common");
const ai_tasks_schema_1 = require("../../common/contracts/phase3/ai-tasks.schema");
const ai_task_service_1 = require("./ai-task.service");
const provider_1 = require("./provider");
const fix_intent_v3_1 = require("./tasks/fix-intent-v3");
let AiFixIntentService = class AiFixIntentService {
    tasks;
    provider;
    constructor(tasks, provider) {
        this.tasks = tasks;
        this.provider = provider;
    }
    async interpret(owner, goal, signal) {
        const reading = await (0, fix_intent_v3_1.readGoal)(goal, (cleaned) => this.tasks.run({ task: "fixes", owner, userText: cleaned, request: (0, fix_intent_v3_1.fixIntentV3Task)(cleaned), parse: fix_intent_v3_1.parseFixIntentV3, signal }));
        return ai_tasks_schema_1.aiFixIntentSchema.parse({
            understood: reading.status === "SUPPORTED",
            status: reading.status,
            clarification: reading.clarification,
            filter: reading.filter,
            interpretation: reading.interpretation,
            provider: "groq",
            model: this.provider.model,
        });
    }
};
exports.AiFixIntentService = AiFixIntentService;
exports.AiFixIntentService = AiFixIntentService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(provider_1.EXPLANATION_PROVIDER)),
    __metadata("design:paramtypes", [ai_task_service_1.AiTaskService, Object])
], AiFixIntentService);
