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
var RunsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.RunsService = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const api_schema_1 = require("../../common/contracts/phase2/api.schema");
const graph_schema_1 = require("../../common/contracts/phase2/graph.schema");
const fingerprint_1 = require("../../common/contracts/phase2/fingerprint");
const designs_service_1 = require("./designs.service");
const design_run_entity_1 = require("./entities/design-run.entity");
const simulation_service_1 = require("../simulation/simulation.service");
const executor_error_1 = require("../simulation/worker/executor-error");
let RunsService = RunsService_1 = class RunsService {
    db;
    designs;
    simulation;
    logger = new common_1.Logger(RunsService_1.name);
    submitting = new Map();
    active = new Map();
    timer;
    constructor(db, designs, simulation) {
        this.db = db;
        this.designs = designs;
        this.simulation = simulation;
    }
    async onApplicationBootstrap() {
        await this.reconcile(true);
        this.timer = setInterval(() => {
            void this.reconcile(false).catch(() => this.logger.warn("Run recovery deferred: database unavailable"));
        }, 15000);
        this.timer.unref();
    }
    onModuleDestroy() {
        clearInterval(this.timer);
        for (const { reservation } of this.active.values())
            reservation.release();
    }
    accepted(run) {
        return {
            run,
            statusUrl: "/v1/designs/" + run.designId + "/runs/" + run.id,
        };
    }
    match(run, kind, request) {
        if (run.kind !== kind || run.designRevision !== request.expectedRevision)
            throw new errors_1.AppException("CONFLICT", "Request id was already used for different inputs", { reason: "REQUEST_ID_REUSED" });
        return this.accepted(run);
    }
    async submit(owner, designId, kind, request) {
        const current = await this.designs.owned(owner, designId);
        const existing = await this.db.getRepository(design_run_entity_1.SavedRun).findOneBy({
            designId,
            requestId: request.requestId,
        });
        if (existing)
            return this.match(existing.payload, kind, request);
        const key = designId + ":" + request.requestId;
        const pending = this.submitting.get(key);
        if (pending) {
            if (pending.kind !== kind ||
                pending.revision !== request.expectedRevision)
                throw new errors_1.AppException("CONFLICT", "Request id was already used for different inputs", { reason: "REQUEST_ID_REUSED" });
            return pending.promise;
        }
        this.designs.revision(current, request.expectedRevision);
        if (this.submitting.size >= 128)
            throw new errors_1.AppException("RATE_LIMITED", "Too many submissions; retry with the same request id");
        const promise = this.admit(owner, designId, kind, request);
        this.submitting.set(key, {
            kind,
            revision: request.expectedRevision,
            promise,
        });
        try {
            return await promise;
        }
        finally {
            this.submitting.delete(key);
        }
    }
    async admit(owner, designId, kind, request) {
        const repo = this.db.getRepository(design_run_entity_1.SavedRun);
        const existing = await repo.findOneBy({
            designId,
            requestId: request.requestId,
        });
        if (existing)
            return this.match(existing.payload, kind, request);
        const pendingForOwner = await repo
            .createQueryBuilder("r")
            .innerJoin("designs", "d", "d.id=r.design_id")
            .where("d.owner_id=:owner AND r.status=:status", {
            owner,
            status: "pending",
        })
            .getExists();
        if (pendingForOwner)
            throw new errors_1.AppException("RATE_LIMITED", "An accepted calculation is still pending for this account");
        const d = await this.designs.owned(owner, designId);
        this.designs.revision(d, request.expectedRevision);
        const snapshot = graph_schema_1.snapshotSchema.parse({
            schemaVersion: d.schemaVersion,
            graph: d.graph,
            traffic: d.traffic,
        });
        const validation = this.simulation.validate(snapshot);
        if (!validation.ok)
            throw new errors_1.AppException("VALIDATION_FAILED", "Fix the graph before running", { validation });
        let reservation;
        try {
            reservation = this.simulation.executor.reserve(owner, "durable");
        }
        catch (error) {
            const winner = await repo.findOneBy({
                designId,
                requestId: request.requestId,
            });
            if (winner)
                return this.match(winner.payload, kind, request);
            throw new errors_1.AppException(error instanceof executor_error_1.ExecutionError && error.code === "RATE_LIMITED"
                ? "RATE_LIMITED"
                : "UNAVAILABLE", "Calculation capacity is unavailable. Retry with the same request id.");
        }
        try {
            const run = await this.db.transaction(async (m) => {
                const current = await this.designs.owned(owner, designId, m, true);
                const winner = await m.findOneBy(design_run_entity_1.SavedRun, {
                    designId,
                    requestId: request.requestId,
                });
                if (winner)
                    return {
                        inserted: false,
                        run: this.match(winner.payload, kind, request).run,
                    };
                this.designs.revision(current, request.expectedRevision);
                if (Date.now() >= reservation.expiresAt)
                    throw new errors_1.AppException("UNAVAILABLE", "Calculation admission expired; retry with the same request id");
                const payload = api_schema_1.runSchema.parse({
                    id: (0, node_crypto_1.randomUUID)(),
                    designId,
                    requestId: request.requestId,
                    designRevision: d.revision,
                    fingerprint: (0, fingerprint_1.inputFingerprint)(snapshot),
                    engineVersion: graph_schema_1.MODEL_VERSION,
                    kind,
                    snapshot,
                    createdAt: new Date().toISOString(),
                    status: "pending",
                    completedAt: null,
                    result: null,
                    failure: null,
                });
                await m.insert(design_run_entity_1.SavedRun, {
                    id: payload.id,
                    designId,
                    requestId: request.requestId,
                    status: "pending",
                    createdAt: new Date(payload.createdAt),
                    completedAt: null,
                    payload,
                });
                return { inserted: true, run: payload };
            });
            if (!run.inserted) {
                reservation.release();
                return this.accepted(run.run);
            }
            this.active.set(run.run.id, { designId, reservation });
            void reservation.result
                .then((result) => this.finish(run.run, result), (error) => this.finish(run.run, undefined, error))
                .catch(() => this.logger.warn("Run finalization deferred to recovery"))
                .finally(() => {
                this.active.delete(run.run.id);
                reservation.release();
            });
            try {
                reservation.start({ kind, snapshot });
            }
            catch {
                reservation.release();
            }
            return this.accepted(run.run);
        }
        catch (error) {
            reservation.release();
            throw error;
        }
    }
    async finish(run, result, error) {
        let payload;
        const completedAt = new Date().toISOString();
        if (result?.output)
            payload = api_schema_1.runSchema.parse({
                ...run,
                status: "completed",
                completedAt,
                result: result.output,
                failure: null,
            });
        else {
            const code = error instanceof executor_error_1.ExecutionError &&
                ["TIMEOUT", "WORKER_CRASH", "COMPLEXITY_LIMIT"].includes(error.code)
                ? error.code
                : "COMPUTE_FAILED";
            payload = api_schema_1.runSchema.parse({
                ...run,
                status: "failed",
                completedAt,
                result: null,
                failure: {
                    code,
                    message: code === "COMPLEXITY_LIMIT"
                        ? "Simplify branching paths and run again."
                        : "Calculation did not finish. Start a new run to retry.",
                },
            });
        }
        await this.db
            .getRepository(design_run_entity_1.SavedRun)
            .update({ id: run.id, status: "pending" }, { status: payload.status, completedAt: new Date(completedAt), payload });
        await this.prune(run.designId);
    }
    async get(owner, designId, runId) {
        await this.designs.owned(owner, designId);
        const r = await this.db
            .getRepository(design_run_entity_1.SavedRun)
            .findOneBy({ id: runId, designId });
        if (!r)
            throw new errors_1.AppException("NOT_FOUND", "Run not found");
        return api_schema_1.runSchema.parse(r.payload);
    }
    cancelDesign(designId) {
        for (const slot of this.active.values())
            if (slot.designId === designId)
                slot.reservation.release();
    }
    async prune(designId) {
        await this.db.query(`DELETE FROM design_runs WHERE id IN (
      SELECT id FROM (SELECT id, created_at, row_number() OVER(PARTITION BY design_id ORDER BY created_at DESC,id DESC) AS position
      FROM design_runs WHERE status <> 'pending' AND ($1::uuid IS NULL OR design_id=$1)) r
      WHERE position>50 AND created_at < now()-interval '24 hours')`, [designId ?? null]);
    }
    async reconcile(startup) {
        const pending = await this.db
            .getRepository(design_run_entity_1.SavedRun)
            .findBy({ status: "pending" });
        for (const row of pending) {
            if (!startup &&
                (this.active.has(row.id) ||
                    Date.now() - row.createdAt.getTime() < 30000))
                continue;
            const payload = api_schema_1.runSchema.parse({
                ...row.payload,
                status: "failed",
                completedAt: new Date().toISOString(),
                result: null,
                failure: {
                    code: "INTERRUPTED",
                    message: "The server interrupted this calculation. Start a new run to retry.",
                },
            });
            await this.db.getRepository(design_run_entity_1.SavedRun).update({ id: row.id, status: "pending" }, {
                status: "failed",
                completedAt: new Date(payload.completedAt),
                payload,
            });
        }
        await this.prune();
    }
};
exports.RunsService = RunsService;
exports.RunsService = RunsService = RunsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService,
        simulation_service_1.SimulationService])
], RunsService);
