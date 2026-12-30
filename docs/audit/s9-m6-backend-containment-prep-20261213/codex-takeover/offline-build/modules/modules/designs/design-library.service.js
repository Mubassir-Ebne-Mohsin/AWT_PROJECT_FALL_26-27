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
exports.DesignLibraryService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const response_envelope_interceptor_1 = require("../../common/interceptors/response-envelope.interceptor");
const designs_service_1 = require("./designs.service");
const design_entity_1 = require("./entities/design.entity");
const library_schema_1 = require("../../common/contracts/phase3/library.schema");
const VERDICT = `CASE WHEN r.payload->>'status' = 'completed'
  THEN COALESCE(r.payload #>> '{result,summary,verdict}', r.payload #>> '{result,current,verdict}') END`;
const FROM = `FROM designs d LEFT JOIN LATERAL (
  SELECT payload, created_at FROM design_runs WHERE design_id = d.id ORDER BY created_at DESC, id DESC LIMIT 1
) r ON true`;
const ORDER = {
    updated: "d.updated_at DESC, d.id DESC",
    name: "lower(d.name) ASC, d.id ASC",
    lastRun: "r.created_at DESC NULLS LAST, d.updated_at DESC, d.id DESC",
};
let DesignLibraryService = class DesignLibraryService {
    db;
    designs;
    constructor(db, designs) {
        this.db = db;
        this.designs = designs;
    }
    async list(owner, raw) {
        const parsed = library_schema_1.libraryQuerySchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid design list query");
        const { q, sort, verdict, archived, page, pageSize } = parsed.data;
        const params = [owner];
        const where = ["d.owner_id = $1"];
        if (archived === "active")
            where.push("d.archived_at IS NULL");
        if (archived === "archived")
            where.push("d.archived_at IS NOT NULL");
        if (q) {
            params.push("%" + q.replace(/[\\%_]/g, "\\$&") + "%");
            const n = params.length;
            where.push(`(d.name ILIKE $${n} ESCAPE '\\' OR d.description ILIKE $${n} ESCAPE '\\')`);
        }
        if (verdict === "none")
            where.push(`(${VERDICT}) IS NULL`);
        else if (verdict) {
            params.push(verdict);
            where.push(`(${VERDICT}) = $${params.length}`);
        }
        const clause = where.join(" AND ");
        const total = (await this.db.query(`SELECT count(*)::int AS n ${FROM} WHERE ${clause}`, params))[0].n;
        const rows = (await this.db.query(`SELECT d.id, d.name, d.description, d.revision, d.created_at AS "createdAt", d.updated_at AS "updatedAt",
        d.archived_at AS "archivedAt", jsonb_array_length(d.graph->'nodes') AS "nodeCount",
        jsonb_array_length(d.graph->'edges') AS "edgeCount", d.graph AS "previewGraph", r.payload AS run
       ${FROM} WHERE ${clause} ORDER BY ${ORDER[sort]} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, pageSize, (page - 1) * pageSize]));
        const data = rows.map((row) => library_schema_1.libraryItemSchema.parse({
            id: row.id,
            name: row.name,
            description: row.description,
            revision: row.revision,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
            nodeCount: row.nodeCount,
            edgeCount: row.edgeCount,
            ...(row.previewGraph ? { preview: {
                    nodes: row.previewGraph.nodes.map(({ id, type, label, x, y }) => ({ id, type, label, x, y })),
                    edges: row.previewGraph.edges.map(({ id, from, to }) => ({ id, from, to })),
                } } : {}),
            latestRun: row.run ? this.designs.runSummary({ payload: row.run }) : null,
        }));
        return new response_envelope_interceptor_1.WithMeta(data, { page, pageSize, total });
    }
    async duplicate(owner, id) {
        const d = await this.designs.owned(owner, id);
        const name = ("Copy of " + d.name).slice(0, 100).trimEnd();
        return this.designs.create(owner, {
            schemaVersion: d.schemaVersion,
            name,
            description: d.description,
            source: d.source,
            templateId: d.templateId,
            graph: d.graph,
            traffic: d.traffic,
        });
    }
    async setArchived(owner, id, archived) {
        return this.db.transaction(async (m) => {
            const design = await this.designs.owned(owner, id, m, true);
            const archivedAt = archived ? (design.archivedAt ?? new Date()) : null;
            if ((design.archivedAt?.getTime() ?? null) !== (archivedAt?.getTime() ?? null))
                await m.update(design_entity_1.SavedDesign, { id }, { archivedAt });
            return library_schema_1.archiveStateSchema.parse({
                designId: id,
                archived: archivedAt !== null,
                archivedAt: archivedAt ? archivedAt.toISOString() : null,
            });
        });
    }
};
exports.DesignLibraryService = DesignLibraryService;
exports.DesignLibraryService = DesignLibraryService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService])
], DesignLibraryService);
