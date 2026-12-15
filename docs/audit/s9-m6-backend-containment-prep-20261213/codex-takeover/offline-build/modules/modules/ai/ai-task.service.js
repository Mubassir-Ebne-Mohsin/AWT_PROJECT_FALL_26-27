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
var AiTaskService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiTaskService = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const ai_quota_1 = require("./ai-quota");
const ai_settings_1 = require("./ai.settings");
const ai_task_call_entity_1 = require("./entities/ai-task-call.entity");
const groq_provider_1 = require("./groq.provider");
const provider_1 = require("./provider");
const reasonOf = (e) => (e?.details?.reason ?? null);
let AiTaskService = AiTaskService_1 = class AiTaskService {
    db;
    provider;
    quota;
    settings;
    log = new common_1.Logger(AiTaskService_1.name);
    constructor(db, provider, quota, settings) {
        this.db = db;
        this.provider = provider;
        this.quota = quota;
        this.settings = settings;
    }
    switchedOn(task) {
        return this.settings.enabled && (this.settings.features ?? []).includes(task);
    }
    async readiness(task, owner) {
        const base = { task, enabled: this.switchedOn(task), provider: this.settings.provider ?? "ollama", model: this.settings.model };
        if (!base.enabled)
            return { ...base, available: false, reason: "DISABLED" };
        if (!(0, provider_1.isStructuredProvider)(this.provider))
            return { ...base, available: false, reason: "PROVIDER_NOT_CONFIGURED" };
        try {
            await this.provider.identity();
        }
        catch {
            return { ...base, available: false, reason: "PROVIDER_NOT_CONFIGURED" };
        }
        const wait = await this.quota.waitSeconds(owner, (0, ai_quota_1.estimateTokens)(1500, groq_provider_1.GROQ_TASK_MAX_COMPLETION_TOKENS));
        if (wait.seconds > 0)
            return { ...base, available: false, reason: "QUOTA_EXHAUSTED", retryAfterSeconds: wait.seconds };
        return { ...base, available: true, reason: "AVAILABLE" };
    }
    async run(run) {
        if (!this.switchedOn(run.task))
            throw new errors_1.AppException("UNAVAILABLE", "This AI feature is switched off", { reason: "AI_DISABLED" });
        const provider = this.provider;
        if (!(0, provider_1.isStructuredProvider)(provider))
            throw new errors_1.AppException("UNAVAILABLE", "No hosted model is configured for this feature", { reason: "PROVIDER_NOT_CONFIGURED" });
        const ticket = await this.quota.reserve(run.owner, (0, ai_quota_1.estimateTokens)(Buffer.byteLength(JSON.stringify(run.request.messages), "utf8"), run.request.maxCompletionTokens ?? groq_provider_1.GROQ_TASK_MAX_COMPLETION_TOKENS));
        let seen = {};
        const started = Date.now();
        let outcome = "completed";
        try {
            return await provider.structured(run.request, run.parse, run.signal, (o) => {
                seen = { ...seen, ...o };
            });
        }
        catch (e) {
            outcome = run.signal.aborted ? "CANCELLED" : (reasonOf(e) ?? "FAILED").slice(0, 32);
            if (reasonOf(e) === "PROVIDER_RATE_LIMITED")
                await this.quota.backoff(seen.retryAfterSeconds ?? 60).catch(() => undefined);
            throw e;
        }
        finally {
            await this.quota.settle(ticket, seen.usage?.totalTokens).catch(() => undefined);
            await this.record(run, outcome, seen, Date.now() - started).catch((e) => this.log.warn("Could not record an AI task call: " + e.message));
        }
    }
    record(run, outcome, seen, elapsedMs) {
        const row = {
            id: (0, node_crypto_1.randomUUID)(),
            ownerId: run.owner,
            task: run.task,
            provider: this.settings.provider ?? "groq",
            model: this.provider.model,
            returnedModel: seen.returnedModel ?? null,
            outcome,
            promptTokens: seen.usage?.promptTokens ?? null,
            completionTokens: seen.usage?.completionTokens ?? null,
            totalTokens: seen.usage?.totalTokens ?? null,
            latencyMs: seen.latencyMs ?? elapsedMs,
            inputLength: run.userText.length,
            inputHash: (0, node_crypto_1.createHash)("sha256").update(run.userText).digest("hex"),
            createdAt: new Date(),
        };
        return this.db.getRepository(ai_task_call_entity_1.AiTaskCall).insert(row);
    }
};
exports.AiTaskService = AiTaskService;
exports.AiTaskService = AiTaskService = AiTaskService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(provider_1.EXPLANATION_PROVIDER)),
    __param(3, (0, common_1.Inject)(ai_settings_1.AI_SETTINGS)),
    __metadata("design:paramtypes", [typeorm_1.DataSource, Object, ai_quota_1.AiQuota, Object])
], AiTaskService);
