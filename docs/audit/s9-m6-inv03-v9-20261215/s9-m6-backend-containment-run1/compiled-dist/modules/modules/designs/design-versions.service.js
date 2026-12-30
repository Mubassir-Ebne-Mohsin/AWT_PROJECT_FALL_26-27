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
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesignVersionsService = void 0;
const common_1 = require("@nestjs/common");
const fingerprint_1 = require("../../common/contracts/phase2/fingerprint");
const record_version_1 = require("./record-version");
const typeorm_1 = require("typeorm");
const design_run_entity_1 = require("./entities/design-run.entity");
const compare_schema_1 = require("../../common/contracts/phase3/compare.schema");
const stable = (value) => JSON.stringify(value, (_k, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)))
    : v);
const errors_1 = require("../../common/errors");
const designs_service_1 = require("./designs.service");
const design_version_entity_1 = require("./entities/design-version.entity");
const version_schema_1 = require("../../common/contracts/phase3/version.schema");
let DesignVersionsService = class DesignVersionsService {
    db;
    designs;
    constructor(db, designs) {
        this.db = db;
        this.designs = designs;
    }
    async list(owner, id, raw) {
        await this.designs.owned(owner, id);
        const q = version_schema_1.versionListQuerySchema.safeParse(raw);
        if (!q.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid version pagination");
        const rows = await this.db
            .getRepository(design_version_entity_1.DesignVersion)
            .find({
            where: {
                designId: id,
                ...(q.data.beforeRevision
                    ? { revision: (0, typeorm_1.LessThan)(q.data.beforeRevision) }
                    : {}),
            },
            order: { revision: "DESC" },
            take: q.data.limit,
        });
        return rows.map((row) => version_schema_1.designVersionSchema.parse({
            ...row,
            createdAt: row.createdAt.toISOString(),
        }));
    }
    async compare(owner, id, raw) {
        await this.designs.owned(owner, id);
        const parsed = compare_schema_1.compareQuerySchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid comparison request");
        const { a, b } = parsed.data;
        const versionRows = await this.db.getRepository(design_version_entity_1.DesignVersion).find({ where: { designId: id, revision: (0, typeorm_1.In)([a, b]) } });
        for (const revision of [a, b])
            if (!versionRows.some((row) => row.revision === revision))
                throw new errors_1.AppException("NOT_FOUND", "That version is no longer retained", { reason: "VERSION_NOT_RETAINED", revision });
        const repo = this.db.getRepository(design_run_entity_1.SavedRun);
        const recent = await repo.find({ where: { designId: id }, order: { createdAt: "DESC", id: "DESC" }, take: 200 });
        const pick = async (revision, explicit) => {
            if (explicit) {
                const row = recent.find((r) => r.id === explicit) ?? (await repo.findOneBy({ id: explicit, designId: id }));
                if (!row)
                    throw new errors_1.AppException("NOT_FOUND", "Run not found");
                return row.payload;
            }
            return recent.map((r) => r.payload).find((p) => p.kind === "simulation" && p.status === "completed" && p.designRevision === revision) ?? null;
        };
        const runA = await pick(a, parsed.data.runA);
        const runB = await pick(b, parsed.data.runB);
        const reasons = [];
        const check = (run, revision, side) => {
            const missing = side === "A" ? "RUN_MISSING_A" : "RUN_MISSING_B";
            if (!run)
                return void reasons.push(missing);
            const version = versionRows.find((row) => row.revision === revision);
            let matches = run.designRevision === revision;
            if (matches) {
                try {
                    matches = run.fingerprint === (0, fingerprint_1.inputFingerprint)({ schemaVersion: version.snapshot.schemaVersion, graph: version.snapshot.graph, traffic: version.snapshot.traffic }, run.engineVersion);
                }
                catch {
                    matches = false;
                }
            }
            if (!matches)
                reasons.push(side === "A" ? "RUN_NOT_FOR_VERSION_A" : "RUN_NOT_FOR_VERSION_B");
            if (run.kind !== "simulation")
                reasons.push(side === "A" ? "RUN_NOT_SIMULATION_A" : "RUN_NOT_SIMULATION_B");
            else if (run.status !== "completed")
                reasons.push(side === "A" ? "RUN_NOT_COMPLETED_A" : "RUN_NOT_COMPLETED_B");
        };
        check(runA, a, "A");
        check(runB, b, "B");
        const metrics = (run) => {
            if (!run || run.status !== "completed" || run.result.kind !== "simulation")
                return null;
            const s = run.result.summary;
            const hot = s.bottleneckId ? s.nodes.find((n) => n.id === s.bottleneckId) : undefined;
            return {
                verdict: s.verdict, p50: s.p50, p95: s.p95, p99: s.p99, errorRate: s.errorRate, throughput: s.throughput,
                p95Target: s.traffic.sloP95, errorBudget: s.traffic.errorBudget, bottleneckLabel: hot?.label ?? null,
            };
        };
        const ma = metrics(runA), mb = metrics(runB);
        if (runA && runB && ma && mb) {
            if (stable(runA.snapshot.traffic) !== stable(runB.snapshot.traffic))
                reasons.push("TRAFFIC_DIFFERS");
            if (runA.engineVersion !== runB.engineVersion)
                reasons.push("ENGINE_DIFFERS");
        }
        const comparable = reasons.length === 0 && !!ma && !!mb;
        const side = (revision, run, m) => ({
            revision,
            run: run ? { id: run.id, kind: run.kind, status: run.status, designRevision: run.designRevision, engineVersion: run.engineVersion, createdAt: run.createdAt, metrics: m } : null,
        });
        return compare_schema_1.comparisonSchema.parse({
            designId: id,
            a: side(a, runA, ma),
            b: side(b, runB, mb),
            comparable,
            reasons,
            deltas: comparable && ma && mb
                ? { p50: mb.p50 - ma.p50, p95: mb.p95 - ma.p95, p99: mb.p99 - ma.p99, errorRate: mb.errorRate - ma.errorRate, throughput: mb.throughput - ma.throughput }
                : null,
        });
    }
    async restore(owner, id, revision, expectedRevision) {
        if (!Number.isInteger(revision) || revision < 1)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid version revision");
        return this.db.transaction(async (m) => {
            const design = await this.designs.owned(owner, id, m, true);
            this.designs.revision(design, expectedRevision);
            const row = await m.findOneBy(design_version_entity_1.DesignVersion, { designId: id, revision });
            if (!row)
                throw new errors_1.AppException("NOT_FOUND", "That version is no longer retained", {
                    reason: "VERSION_NOT_RETAINED",
                });
            const old = version_schema_1.designVersionSchema.parse({
                ...row,
                createdAt: row.createdAt.toISOString(),
            }).snapshot;
            if (old.schemaVersion !== design.schemaVersion)
                throw new errors_1.AppException("VALIDATION_FAILED", "That version uses an older design format", {
                    reason: "RESTORE_SCHEMA_MISMATCH",
                });
            const identical = old.name === design.name &&
                old.description === design.description &&
                (0, fingerprint_1.inputFingerprint)({ schemaVersion: old.schemaVersion, graph: old.graph, traffic: old.traffic }) ===
                    (0, fingerprint_1.inputFingerprint)({ schemaVersion: design.schemaVersion, graph: design.graph, traffic: design.traffic });
            if (identical)
                throw new errors_1.AppException("VALIDATION_FAILED", "That version is identical to the current design", {
                    reason: "RESTORE_NO_CHANGES",
                });
            Object.assign(design, {
                name: old.name,
                description: old.description,
                graph: old.graph,
                traffic: old.traffic,
                revision: design.revision + 1,
                updatedAt: new Date(),
            });
            const value = this.designs.dto(await m.save(design));
            await (0, record_version_1.recordVersion)(m, value, "restore", revision);
            return value;
        });
    }
};
exports.DesignVersionsService = DesignVersionsService;
exports.DesignVersionsService = DesignVersionsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService])
], DesignVersionsService);
