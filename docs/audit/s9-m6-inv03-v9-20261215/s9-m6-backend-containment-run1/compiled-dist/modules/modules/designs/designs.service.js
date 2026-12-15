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
exports.DesignsService = void 0;
const record_version_1 = require("./record-version");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const history_schema_1 = require("../../common/contracts/phase3/history.schema");
const errors_1 = require("../../common/errors");
const response_envelope_interceptor_1 = require("../../common/interceptors/response-envelope.interceptor");
const api_schema_1 = require("../../common/contracts/phase2/api.schema");
const design_entity_1 = require("./entities/design.entity");
const design_run_entity_1 = require("./entities/design-run.entity");
let DesignsService = class DesignsService {
    db;
    constructor(db) {
        this.db = db;
    }
    async owned(owner, id, manager = this.db.manager, lock = false) {
        const d = await manager.findOne(design_entity_1.SavedDesign, {
            where: { id },
            ...(lock ? { lock: { mode: "pessimistic_write" } } : {}),
        });
        if (!d)
            throw new errors_1.AppException("NOT_FOUND", "Design not found");
        if (d.ownerId !== owner)
            throw new errors_1.AppException("FORBIDDEN", "This design belongs to another account");
        return d;
    }
    revision(d, expected) {
        if (d.revision !== expected)
            throw new errors_1.AppException("CONFLICT", "The saved design changed. Your draft has been retained.", { reason: "REVISION_MISMATCH", currentRevision: d.revision });
    }
    dto(d) {
        const { ownerId: _owner, archivedAt: _archived, ...value } = d;
        return api_schema_1.designSchema.parse({
            ...value,
            createdAt: d.createdAt.toISOString(),
            updatedAt: d.updatedAt.toISOString(),
        });
    }
    async create(ownerId, dto) {
        return this.db.transaction(async (m) => {
            const now = new Date();
            const repo = m.getRepository(design_entity_1.SavedDesign);
            const design = await repo.save(repo.create({ ...dto, ownerId, revision: 1, createdAt: now, updatedAt: now }));
            const value = this.dto(design);
            await (0, record_version_1.recordVersion)(m, value, "create");
            return value;
        });
    }
    async get(owner, id) {
        return this.dto(await this.owned(owner, id));
    }
    async patch(owner, id, dto) {
        return this.db.transaction(async (m) => {
            const d = await this.owned(owner, id, m, true);
            this.revision(d, dto.expectedRevision);
            const { expectedRevision: _expected, ...fields } = dto;
            Object.assign(d, fields, {
                revision: d.revision + 1,
                updatedAt: new Date(),
            });
            const value = this.dto(await m.save(d));
            await (0, record_version_1.recordVersion)(m, value, "edit");
            return value;
        });
    }
    async remove(owner, id) {
        await this.db.transaction(async (m) => {
            await this.owned(owner, id, m, true);
            await m.delete(design_entity_1.SavedDesign, id);
        });
    }
    async summaries(owner, page, pageSize, includePreview = false) {
        const [designs, total] = await this.db
            .getRepository(design_entity_1.SavedDesign)
            .findAndCount({
            where: { ownerId: owner, archivedAt: (0, typeorm_1.IsNull)() },
            order: { updatedAt: "DESC", id: "DESC" },
            skip: (page - 1) * pageSize,
            take: pageSize,
        });
        const data = await Promise.all(designs.map(async (d) => {
            const latest = await this.db
                .getRepository(design_run_entity_1.SavedRun)
                .findOne({
                where: { designId: d.id },
                order: { createdAt: "DESC", id: "DESC" },
            });
            const { graph: _g, traffic: _t, schemaVersion: _v, ...record } = this.dto(d);
            return api_schema_1.designSummarySchema.parse({
                ...record,
                nodeCount: d.graph.nodes.length,
                edgeCount: d.graph.edges.length,
                latestRun: latest ? this.runSummary(latest) : null,
                ...(includePreview ? { preview: {
                        nodes: d.graph.nodes.map(({ id, type, label, x, y }) => ({ id, type, label, x, y })),
                        edges: d.graph.edges.map(({ id, from, to }) => ({ id, from, to })),
                    } } : {}),
            });
        }));
        return { data, total };
    }
    async runList(owner, id, raw) {
        await this.owned(owner, id);
        const q = history_schema_1.runListQuerySchema.safeParse(raw);
        if (!q.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid run list query");
        const rows = await this.db.getRepository(design_run_entity_1.SavedRun).find({
            where: {
                designId: id,
                ...(q.data.before ? { createdAt: (0, typeorm_1.LessThan)(new Date(q.data.before)) } : {}),
            },
            order: { createdAt: "DESC", id: "DESC" },
            take: q.data.limit,
        });
        return rows.map((row) => history_schema_1.runSummarySchema.parse(this.runSummary(row)));
    }
    runSummary(row) {
        const r = row.payload, summary = r.status === "completed"
            ? r.result.kind === "simulation"
                ? r.result.summary
                : r.result.current
            : null;
        return {
            id: r.id,
            kind: r.kind,
            status: r.status,
            designRevision: r.designRevision,
            createdAt: r.createdAt,
            verdict: summary?.verdict ?? null,
            p95: summary?.p95 ?? null,
        };
    }
    async list(owner, raw) {
        const parsed = api_schema_1.listQuerySchema.safeParse(Object.fromEntries(Object.entries(raw).map(([k, v]) => [
            k,
            typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v,
        ])));
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid pagination");
        const { page, pageSize } = parsed.data, result = await this.summaries(owner, page, pageSize);
        return new response_envelope_interceptor_1.WithMeta(result.data, { page, pageSize, total: result.total });
    }
    async dashboard(owner) {
        const { data: designs, total } = await this.summaries(owner, 1, 10, true);
        const query = () => this.db
            .getRepository(design_run_entity_1.SavedRun)
            .createQueryBuilder("r")
            .innerJoin(design_entity_1.SavedDesign, "d", "d.id=r.design_id AND d.owner_id=:owner AND d.archived_at IS NULL", {
            owner,
        });
        const recent = await query()
            .addSelect("d.name", "designName")
            .orderBy("r.createdAt", "DESC")
            .addOrderBy("r.id", "DESC")
            .limit(10)
            .getRawAndEntities();
        const retainedRuns = await query().getCount();
        const names = new Map(recent.raw.map((row) => [row.r_id, row.designName]));
        const recentRuns = recent.entities.map((r) => ({
            ...this.runSummary(r),
            designId: r.designId,
            designName: names.get(r.id),
        }));
        return {
            designs,
            recentRuns,
            counts: { designs: total, retainedRuns },
            countsLabel: "Runs in the retained window",
        };
    }
};
exports.DesignsService = DesignsService;
exports.DesignsService = DesignsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource])
], DesignsService);
