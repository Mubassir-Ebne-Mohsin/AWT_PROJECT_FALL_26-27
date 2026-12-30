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
exports.AiService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const node_crypto_1 = require("node:crypto");
const errors_1 = require("../../common/errors");
const ai_schema_1 = require("../../common/contracts/phase3/ai.schema");
const fingerprint_1 = require("../../common/contracts/phase2/fingerprint");
const designs_service_1 = require("../designs/designs.service");
const design_run_entity_1 = require("../designs/entities/design-run.entity");
const design_version_entity_1 = require("../designs/entities/design-version.entity");
const ai_job_entity_1 = require("./entities/ai-job.entity");
const provider_1 = require("./provider");
const ai_memory_1 = require("./ai-memory");
const ai_quota_1 = require("./ai-quota");
const groq_provider_1 = require("./groq.provider");
const ai_settings_1 = require("./ai.settings");
const grounding_1 = require("./grounding");
let AiService = class AiService {
    db;
    designs;
    provider;
    memory;
    quota;
    settings;
    lease;
    instanceReady = false;
    admitting = false;
    active;
    timer;
    constructor(db, designs, provider, memory, quota, settings) {
        this.db = db;
        this.designs = designs;
        this.provider = provider;
        this.memory = memory;
        this.quota = quota;
        this.settings = settings;
    }
    get explanationsOn() {
        return this.settings.enabled && this.settings.explanations !== false;
    }
    async onApplicationBootstrap() {
        if (!this.explanationsOn)
            return;
        const lease = this.db.createQueryRunner();
        try {
            await lease.connect();
            const [state] = await lease.query("SELECT pg_try_advisory_lock(97311) AS acquired");
            if (!state.acquired) {
                await lease.release();
                return;
            }
            this.lease = lease;
            await this.db.query(`UPDATE ai_jobs SET status='interrupted', payload=jsonb_set(jsonb_set(jsonb_set(jsonb_set(payload,'{status}','"interrupted"'),'{completedAt}',to_jsonb(to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))),'{result}','null'),'{failure}','{"reason":"INTERRUPTED","message":"API restarted; explicitly submit a new request."}') WHERE status='pending'`);
            this.instanceReady = true;
            this.timer = setInterval(() => {
                void this.reconcile().catch(() => undefined);
            }, 5000);
            this.timer.unref();
        }
        catch {
            if (this.lease)
                await this.releaseLease();
            else
                await lease.release().catch(() => undefined);
        }
    }
    async releaseLease() {
        const lease = this.lease;
        this.lease = undefined;
        this.instanceReady = false;
        if (!lease)
            return;
        try {
            await lease.query("SELECT pg_advisory_unlock(97311)");
        }
        finally {
            await lease.release();
        }
    }
    async onModuleDestroy() {
        clearInterval(this.timer);
        if (this.active) {
            this.active.reason = "INTERRUPTED";
            this.active.controller.abort();
            await this.active.promise;
        }
        await this.releaseLease();
    }
    async enoughMemory(running = false) {
        try {
            const sample = await this.memory.sample();
            return (sample.physicalMiB >= (running ? 512 : this.settings.minFreeMiB) &&
                sample.commitMiB >= (running ? 1024 : this.settings.minCommitMiB));
        }
        catch {
            return false;
        }
    }
    async readiness() {
        const base = {
            enabled: this.explanationsOn,
            model: this.provider.model,
            provider: this.provider.kind,
            ready: false,
        };
        if (!this.explanationsOn)
            return { ...base, reason: "DISABLED" };
        if (!this.instanceReady)
            return { ...base, reason: "INSTANCE_BUSY" };
        if (this.active || this.admitting)
            return { ...base, reason: "BUSY" };
        if (this.provider.needsHostMemory && !(await this.enoughMemory()))
            return { ...base, reason: "MEMORY_PRESSURE" };
        try {
            if (!(await this.provider.identity()))
                return { ...base, reason: "MODEL_MISSING" };
            if (!(await this.provider.idle()))
                return { ...base, reason: "BUSY" };
            if (this.provider.kind === "groq") {
                const wait = await this.quota.waitSeconds(undefined, (0, ai_quota_1.estimateTokens)(1400, groq_provider_1.GROQ_MAX_COMPLETION_TOKENS));
                if (wait.seconds > 0)
                    return { ...base, reason: "QUOTA_EXHAUSTED", retryAfterSeconds: wait.seconds };
            }
            return { ...base, ready: true, reason: "AVAILABLE" };
        }
        catch {
            return { ...base, reason: "PROVIDER_UNAVAILABLE" };
        }
    }
    accepted(payload) {
        return {
            job: ai_schema_1.aiJobSchema.parse(payload),
            statusUrl: "/v1/ai/jobs/" + payload.id,
        };
    }
    match(row, request) {
        if (row.payload.designRevision !== request.expectedRevision ||
            row.payload.runId !== request.runId)
            throw new errors_1.AppException("CONFLICT", "AI request id was already used for different inputs", { reason: "REQUEST_ID_REUSED" });
        return this.accepted(row.payload);
    }
    async get(owner, id) {
        const row = await this.db.getRepository(ai_job_entity_1.AiJobRecord).findOneBy({ id });
        if (!row)
            throw new errors_1.AppException("NOT_FOUND", "AI job not found");
        await this.designs.owned(owner, row.designId);
        return ai_schema_1.aiJobSchema.parse(row.payload);
    }
    verifiedFacts(facts) {
        const parsed = ai_schema_1.aiFactsSchema.safeParse({
            verdict: facts.verdict,
            p95Ms: facts.p95Ms,
            p95TargetMs: facts.p95TargetMs,
            errorRateFraction: facts.errorRateFraction,
            errorBudgetFraction: facts.errorBudgetFraction,
            bottleneck: facts.bottleneck,
        });
        return parsed.success ? parsed.data : null;
    }
    async evidence(owner, id) {
        const row = await this.db.getRepository(ai_job_entity_1.AiJobRecord).findOneBy({ id });
        if (!row)
            throw new errors_1.AppException("NOT_FOUND", "AI job not found");
        await this.designs.owned(owner, row.designId);
        const job = ai_schema_1.aiJobSchema.parse(row.payload);
        const legacy = job.promptVersion === ai_schema_1.LEGACY_AI_PROMPT_VERSION;
        const facts = legacy ? null : this.verifiedFacts(row.facts);
        return ai_schema_1.aiEvidenceSchema.parse({
            jobId: job.id,
            designId: job.designId,
            runId: job.runId,
            designRevision: job.designRevision,
            fingerprint: job.fingerprint,
            engineVersion: String(row.facts.engine ?? row.facts.model ?? "unknown"),
            structured: facts !== null,
            facts,
            evidenceIds: Array.isArray(row.facts.evidenceIds)
                ? row.facts.evidenceIds
                : [],
            statements: facts
                ? (job.result?.claims ?? []).map((claim) => (0, grounding_1.renderClaim)(claim, facts)).filter(Boolean)
                : [],
            limitations: [...(facts ? grounding_1.EXPLANATION_LIMITATIONS : grounding_1.LEGACY_LIMITATIONS)],
        });
    }
    async submit(owner, request) {
        const current = await this.designs.owned(owner, request.designId);
        const repository = this.db.getRepository(ai_job_entity_1.AiJobRecord);
        const existing = await repository.findOneBy({
            designId: request.designId,
            requestId: request.requestId,
        });
        if (existing)
            return this.match(existing, request);
        this.designs.revision(current, request.expectedRevision);
        if (!this.explanationsOn || !this.instanceReady)
            throw new errors_1.AppException("UNAVAILABLE", "Experimental AI is disabled or unavailable", { reason: this.explanationsOn ? "INSTANCE_BUSY" : "AI_DISABLED" });
        if (this.active || this.admitting)
            throw new errors_1.AppException("RATE_LIMITED", "One AI request is already active", { reason: "AI_BUSY" });
        this.admitting = true;
        try {
            const run = await this.db
                .getRepository(design_run_entity_1.SavedRun)
                .findOneBy({ id: request.runId, designId: request.designId });
            if (!run)
                throw new errors_1.AppException("NOT_FOUND", "Recorded run not found");
            const payload = run.payload;
            if (payload.status !== "completed" ||
                payload.result.kind !== "simulation")
                throw new errors_1.AppException("VALIDATION_FAILED", "AI foundation requires a completed simulation", { reason: "AI_RUN_REQUIRED" });
            if (payload.designRevision !== current.revision ||
                payload.fingerprint !==
                    (0, fingerprint_1.inputFingerprint)({
                        schemaVersion: current.schemaVersion,
                        graph: current.graph,
                        traffic: current.traffic,
                    }))
                throw new errors_1.AppException("CONFLICT", "Recorded result is not for this revision", { reason: "AI_STALE_RUN" });
            const s = payload.result.summary;
            const bottleneck = s.bottleneckId
                ? s.nodes.find((n) => n.id === s.bottleneckId)
                : undefined;
            const verified = {
                verdict: s.verdict,
                p95Ms: s.p95,
                p95TargetMs: s.traffic.sloP95,
                errorRateFraction: s.errorRate,
                errorBudgetFraction: s.traffic.errorBudget,
                bottleneck: bottleneck
                    ? {
                        id: bottleneck.id,
                        label: bottleneck.label.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 40) || bottleneck.id,
                        utilizationFraction: bottleneck.rho,
                    }
                    : null,
            };
            const facts = (0, grounding_1.providerFacts)(verified, current.revision, payload.engineVersion);
            const messages = (0, provider_1.explanationMessages)(facts);
            if (Buffer.byteLength(JSON.stringify(messages), "utf8") > 1400)
                throw new errors_1.AppException("VALIDATION_FAILED", "Evidence exceeds the tested context budget", { reason: "AI_CONTEXT_TOO_LARGE" });
            const ready = await this.readinessForAdmission();
            const estimate = (0, ai_quota_1.estimateTokens)(Buffer.byteLength(JSON.stringify(messages), "utf8"), groq_provider_1.GROQ_MAX_COMPLETION_TOKENS);
            const ticket = this.provider.kind === "groq" ? await this.quota.reserve(owner, estimate) : undefined;
            const now = new Date();
            const row = await this.db.transaction(async (m) => {
                const design = await this.designs.owned(owner, request.designId, m, true);
                const winner = await m.findOneBy(ai_job_entity_1.AiJobRecord, {
                    designId: request.designId,
                    requestId: request.requestId,
                });
                if (winner)
                    return winner;
                this.designs.revision(design, request.expectedRevision);
                await m.query("DELETE FROM ai_jobs WHERE expires_at < now() AND status <> 'pending'");
                if (await m.existsBy(ai_job_entity_1.AiJobRecord, { status: "pending" }))
                    throw new errors_1.AppException("RATE_LIMITED", "A retained AI request is still pending", { reason: "AI_BUSY" });
                if ((await m.count(ai_job_entity_1.AiJobRecord)) >= 500)
                    throw new errors_1.AppException("RATE_LIMITED", "AI artifact retention capacity is full", { reason: "AI_STORAGE_LIMIT" });
                const version = await m.findOneBy(design_version_entity_1.DesignVersion, {
                    designId: request.designId,
                    revision: design.revision,
                });
                if (!version)
                    throw new errors_1.AppException("UNAVAILABLE", "Design version baseline is missing", { reason: "AI_VERSION_MISSING" });
                const job = ai_schema_1.aiJobSchema.parse({
                    id: (0, node_crypto_1.randomUUID)(),
                    designId: design.id,
                    requestId: request.requestId,
                    designRevision: design.revision,
                    versionId: version.id,
                    runId: request.runId,
                    fingerprint: payload.fingerprint,
                    model: ready.name,
                    modelDigest: ready.digest,
                    promptVersion: ai_schema_1.AI_PROMPT_VERSION,
                    schemaVersion: ai_schema_1.AI_SCHEMA_VERSION,
                    status: "pending",
                    createdAt: now.toISOString(),
                    completedAt: null,
                    expiresAt: new Date(now.getTime() + 86400000).toISOString(),
                    result: null,
                    failure: null,
                    experimental: true,
                    provider: this.provider.kind,
                    returnedModel: null,
                    usage: null,
                    latencyMs: null,
                });
                return m.save(ai_job_entity_1.AiJobRecord, {
                    id: job.id,
                    designId: design.id,
                    versionId: version.id,
                    requestId: job.requestId,
                    status: job.status,
                    payload: job,
                    facts,
                    createdAt: now,
                    expiresAt: new Date(job.expiresAt),
                });
            });
            const slot = {
                id: row.id,
                controller: new AbortController(),
                settled: false,
            };
            this.active = slot;
            slot.promise = this.execute(slot, row, ticket);
            return this.accepted(row.payload);
        }
        finally {
            this.admitting = false;
        }
    }
    async readinessForAdmission() {
        if (this.provider.needsHostMemory && !(await this.enoughMemory()))
            throw new errors_1.AppException("UNAVAILABLE", "Insufficient host memory headroom for local AI", { reason: "MEMORY_PRESSURE" });
        try {
            const model = await this.provider.identity();
            if (!model)
                throw new errors_1.AppException("UNAVAILABLE", "Configured model is not available", { reason: "MODEL_MISSING" });
            if (!(await this.provider.idle()))
                throw new errors_1.AppException("RATE_LIMITED", "Local inference capacity is already in use", { reason: "AI_BUSY" });
            return model;
        }
        catch (e) {
            if (e instanceof errors_1.AppException)
                throw e;
            throw new errors_1.AppException("UNAVAILABLE", this.provider.needsHostMemory ? "Local AI provider is unavailable" : "Hosted AI provider is unavailable", { reason: "PROVIDER_UNAVAILABLE" });
        }
    }
    async finish(id, status, result, reason, provenance) {
        await this.db.transaction(async (m) => {
            const row = await m.findOne(ai_job_entity_1.AiJobRecord, {
                where: { id },
                lock: { mode: "pessimistic_write" },
            });
            if (!row || row.status !== "pending")
                return;
            row.status = status;
            row.payload = ai_schema_1.aiJobSchema.parse({
                ...row.payload,
                status,
                completedAt: new Date().toISOString(),
                result,
                ...(provenance ?? {}),
                failure: reason
                    ? {
                        reason,
                        message: "AI request did not complete. No design changes were made.",
                    }
                    : null,
            });
            await m.save(row);
        });
    }
    async execute(slot, row, ticket) {
        const started = Date.now();
        let seen = {};
        const provenance = () => ({ returnedModel: seen.returnedModel ?? null, usage: seen.usage ?? null, latencyMs: seen.latencyMs ?? Date.now() - started });
        const deadline = setTimeout(() => {
            slot.reason = "DEADLINE";
            slot.controller.abort();
        }, this.settings.deadlineMs);
        let checking = false;
        const monitor = setInterval(() => {
            if (!this.provider.needsHostMemory || checking || slot.controller.signal.aborted)
                return;
            checking = true;
            void this.enoughMemory(true)
                .then((ok) => {
                if (!ok) {
                    slot.reason = "MEMORY_PRESSURE";
                    slot.controller.abort();
                }
            })
                .finally(() => {
                checking = false;
            });
        }, 5000);
        try {
            const result = await this.provider.generate(row.facts, row.facts.evidenceIds, row.payload.modelDigest, slot.controller.signal, (observation) => {
                seen = { ...seen, ...observation };
            });
            if (slot.controller.signal.aborted)
                throw new Error("Aborted");
            const verified = this.verifiedFacts(row.facts);
            const violation = verified
                ? (!result.claims?.length
                    ? "no typed claims supplied"
                    : result.claims.find((claim) => !(0, grounding_1.claimIsSupported)(claim, verified))
                        ? "a claim is not supported by the verified facts"
                        : null) ??
                    (0, grounding_1.groundingViolation)(result.summary, verified, row.payload.designRevision)
                : null;
            if (violation)
                throw new errors_1.AppException("VALIDATION_FAILED", "Generated explanation contradicts the verified facts: " + violation, { reason: "INVALID_OUTPUT" });
            await this.finish(row.id, "completed", result, undefined, provenance());
        }
        catch (e) {
            let reason = slot.reason ?? "PROVIDER_UNAVAILABLE";
            if (!slot.reason && e instanceof errors_1.AppException) {
                const detail = e.details;
                reason =
                    detail?.reason === "MODEL_CHANGED"
                        ? "MODEL_CHANGED"
                        : detail?.reason === "PROVIDER_RATE_LIMITED"
                            ? "PROVIDER_RATE_LIMITED"
                            : e.code === "VALIDATION_FAILED"
                                ? "INVALID_OUTPUT"
                                : "PROVIDER_UNAVAILABLE";
            }
            if (reason === "PROVIDER_RATE_LIMITED")
                await this.quota.backoff(seen.retryAfterSeconds ?? 60).catch(() => undefined);
            await this.finish(row.id, reason === "CANCELLED"
                ? "cancelled"
                : reason === "INTERRUPTED"
                    ? "interrupted"
                    : "failed", null, reason, provenance()).catch(() => undefined);
        }
        finally {
            clearTimeout(deadline);
            clearInterval(monitor);
            if (ticket)
                await this.quota.settle(ticket, seen.usage?.totalTokens).catch(() => undefined);
            if (slot.controller.signal.aborted)
                await this.provider.unload().catch(() => undefined);
            slot.settled = true;
            await this.reconcile().catch(() => undefined);
        }
    }
    async cancel(owner, id) {
        const previous = await this.get(owner, id);
        if (previous.status !== "pending")
            return previous;
        if (this.active?.id === id) {
            this.active.reason = "CANCELLED";
            this.active.controller.abort();
        }
        await this.finish(id, "cancelled", null, "CANCELLED");
        return this.get(owner, id);
    }
    async reconcile() {
        if (this.lease && this.instanceReady) {
            try {
                await this.lease.query("SELECT 1");
            }
            catch {
                this.instanceReady = false;
                if (this.active) {
                    this.active.reason = "INTERRUPTED";
                    this.active.controller.abort();
                }
                return;
            }
        }
        if (this.active?.settled && (await this.provider.idle()))
            this.active = undefined;
        const rows = (await this.db.query("SELECT id FROM ai_jobs WHERE status='pending' AND created_at < now() - interval '2 minutes'"));
        for (const row of rows)
            if (row.id !== this.active?.id)
                await this.finish(row.id, "interrupted", null, "INTERRUPTED");
    }
};
exports.AiService = AiService;
exports.AiService = AiService = __decorate([
    (0, common_1.Injectable)(),
    __param(2, (0, common_1.Inject)(provider_1.EXPLANATION_PROVIDER)),
    __param(5, (0, common_1.Inject)(ai_settings_1.AI_SETTINGS)),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService, Object, ai_memory_1.AiMemory,
        ai_quota_1.AiQuota, Object])
], AiService);
