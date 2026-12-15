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
exports.GalleryService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const designs_service_1 = require("../designs/designs.service");
const report_service_1 = require("../designs/report.service");
const gallery_post_entity_1 = require("./entities/gallery-post.entity");
const gallery_schema_1 = require("../../common/contracts/phase3/gallery.schema");
const iso = (d) => new Date(d).toISOString();
const rowsOf = (result) => (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result);
let GalleryService = class GalleryService {
    db;
    designs;
    reports;
    constructor(db, designs, reports) {
        this.db = db;
        this.designs = designs;
        this.reports = reports;
    }
    post(row, viewer) {
        return {
            id: row.id,
            title: row.title,
            description: row.description,
            ownerName: row.ownerName,
            ownerUsername: row.ownerUsername ?? null,
            isMine: row.ownerId === viewer,
            publishedAt: iso(row.publishedAt),
            revision: row.revision,
            verdict: row.verdict,
            p95: row.p95,
            p95Target: row.p95Target,
            tags: row.tags,
            nodeCount: row.nodeCount,
            remixCount: row.remixCount,
            allowRemix: row.allowRemix,
        };
    }
    async publish(owner, designId, raw) {
        const parsed = gallery_schema_1.publishRequestSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid gallery post");
        const body = parsed.data;
        const design = await this.designs.owned(owner, designId);
        const revision = body.revision ?? design.revision;
        const full = await this.reports.assemble(designId, revision, body.run ?? null, "none");
        const sim = full.run?.status === "completed" ? full.run.simulation : null;
        if (!full.run || !sim)
            throw new errors_1.AppException("VALIDATION_FAILED", "Run a completed test on this revision before publishing it", { reason: "NO_COMPLETED_RUN" });
        const report = { ...full, noteScope: "none", notes: [] };
        const tags = [...new Set(report.graph.nodes.map((n) => n.type))].sort().slice(0, 12);
        return this.db.transaction(async (m) => {
            await this.designs.owned(owner, designId, m, true);
            const counts = rowsOf(await m.query(`SELECT count(*) FILTER (WHERE unpublished_at IS NULL)::int AS active,
                  count(*) FILTER (WHERE published_at > now() - interval '24 hours')::int AS today
           FROM gallery_posts WHERE owner_id = $1`, [owner]));
            if (counts[0].active >= gallery_schema_1.GALLERY_MAX_ACTIVE)
                throw new errors_1.AppException("VALIDATION_FAILED", "You have reached the maximum number of published designs", {
                    reason: "GALLERY_LIMIT_REACHED",
                    limit: gallery_schema_1.GALLERY_MAX_ACTIVE,
                });
            if (counts[0].today >= gallery_schema_1.GALLERY_MAX_PER_DAY)
                throw new errors_1.AppException("VALIDATION_FAILED", "You can publish at most 5 designs a day", { reason: "GALLERY_DAILY_LIMIT", limit: gallery_schema_1.GALLERY_MAX_PER_DAY });
            const dup = rowsOf(await m.query("SELECT 1 FROM gallery_posts WHERE design_id = $1 AND revision = $2 AND unpublished_at IS NULL", [designId, revision]));
            if (dup.length)
                throw new errors_1.AppException("CONFLICT", "This revision is already published", { reason: "ALREADY_PUBLISHED" });
            const who = rowsOf(await m.query("SELECT display_name AS name, username FROM users WHERE id = $1", [owner]));
            const row = await m.save(m.create(gallery_post_entity_1.GalleryPost, {
                ownerId: owner,
                designId,
                title: body.title,
                description: body.description,
                revision,
                runId: report.run?.id ?? null,
                verdict: sim.verdict,
                p95: sim.p95,
                p95Target: sim.p95Target,
                tags,
                nodeCount: report.graph.nodes.length,
                allowRemix: body.allowRemix,
                remixCount: 0,
                report,
                publishedAt: new Date(),
                unpublishedAt: null,
            }));
            return gallery_schema_1.galleryPostSchema.parse(this.post({ ...row, ownerName: who[0]?.name ?? "", ownerUsername: who[0]?.username ?? null }, owner));
        });
    }
    async list(viewer, raw) {
        const parsed = gallery_schema_1.galleryQuerySchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid gallery query");
        const { q, verdict, tag, mine, bottleneck, like, page, pageSize } = parsed.data;
        const params = [];
        const where = ["p.unpublished_at IS NULL"];
        if (q) {
            params.push("%" + q.replace(/[\\%_]/g, "\\$&") + "%");
            where.push(`(p.title ILIKE $${params.length} ESCAPE '\\' OR p.description ILIKE $${params.length} ESCAPE '\\')`);
        }
        if (verdict) {
            params.push(verdict);
            where.push(`p.verdict = $${params.length}`);
        }
        if (tag) {
            params.push(tag);
            where.push(`$${params.length} = ANY(p.tags)`);
        }
        if (bottleneck) {
            params.push(bottleneck);
            where.push(`(SELECT c->>'type' FROM jsonb_array_elements(p.report->'run'->'simulation'->'components') c ORDER BY (c->>'rho')::float8 DESC, c->>'id' ASC LIMIT 1) = $${params.length}`);
        }
        if (mine === "true") {
            params.push(viewer);
            where.push(`p.owner_id = $${params.length}`);
        }
        const filterParams = [...params];
        let order = "p.published_at DESC, p.id DESC";
        if (like && like.length) {
            params.push(like);
            order = `cardinality(ARRAY(SELECT unnest(p.tags) INTERSECT SELECT unnest($${params.length}::text[]))) DESC, ${order}`;
        }
        const clause = where.join(" AND ");
        const total = rowsOf(await this.db.query(`SELECT count(*)::int AS n FROM gallery_posts p WHERE ${clause}`, filterParams))[0].n;
        const rows = rowsOf(await this.db.query(`SELECT p.id, p.owner_id AS "ownerId", p.title, p.description, p.revision, p.verdict, p.p95, p.p95_target AS "p95Target",
                p.tags, p.node_count AS "nodeCount", p.allow_remix AS "allowRemix", p.remix_count AS "remixCount",
                p.published_at AS "publishedAt", p.report->'graph' AS "previewGraph", u.display_name AS "ownerName", u.username AS "ownerUsername"
         FROM gallery_posts p JOIN users u ON u.id = p.owner_id
         WHERE ${clause} ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, pageSize, (page - 1) * pageSize]));
        return gallery_schema_1.galleryListSchema.parse({ items: rows.map((r) => ({ ...this.post(r, viewer), preview: this.preview(r.previewGraph) })), total, page, pageSize });
    }
    preview(graph) {
        if (!graph)
            return null;
        const result = gallery_schema_1.galleryPreviewSchema.safeParse({
            nodes: graph.nodes.map(({ id, type, label, x, y }) => ({ id, type, label, x, y })),
            edges: graph.edges.map(({ id, from, to }) => ({ id, from, to })),
        });
        return result.success ? result.data : null;
    }
    async load(id) {
        const rows = rowsOf(await this.db.query(`SELECT p.id, p.owner_id AS "ownerId", p.title, p.description, p.revision, p.verdict, p.p95, p.p95_target AS "p95Target",
                p.tags, p.node_count AS "nodeCount", p.allow_remix AS "allowRemix", p.remix_count AS "remixCount",
                p.published_at AS "publishedAt", p.report, u.display_name AS "ownerName", u.username AS "ownerUsername"
         FROM gallery_posts p JOIN users u ON u.id = p.owner_id WHERE p.id = $1 AND p.unpublished_at IS NULL`, [id]));
        if (!rows[0])
            throw new errors_1.AppException("NOT_FOUND", "This post is no longer available");
        return rows[0];
    }
    async get(viewer, id) {
        const row = await this.load(id);
        const { designId: _internal, ...report } = row.report;
        return gallery_schema_1.galleryDetailSchema.parse({ ...this.post(row, viewer), report });
    }
    async unpublish(owner, id) {
        const found = rowsOf(await this.db.query(`UPDATE gallery_posts SET unpublished_at = COALESCE(unpublished_at, now()) WHERE id = $1 AND owner_id = $2 RETURNING id, unpublished_at AS "unpublishedAt"`, [id, owner]));
        if (!found[0])
            throw new errors_1.AppException("NOT_FOUND", "This post is no longer available");
        return gallery_schema_1.galleryUnpublishedSchema.parse({ id: found[0].id, unpublishedAt: iso(found[0].unpublishedAt) });
    }
    async remix(viewer, id) {
        const row = await this.load(id);
        if (!row.allowRemix)
            throw new errors_1.AppException("FORBIDDEN", "The owner has not allowed remixing this design", { reason: "REMIX_NOT_ALLOWED" });
        const credit = `Remixed from "${row.title}" by ${row.ownerName}. Others may copy and change a published design in their own account, with credit.`;
        const design = await this.designs.create(viewer, {
            schemaVersion: 1,
            name: ("Remix of " + row.title).slice(0, 100).trimEnd(),
            description: row.description ? credit + "\n\n" + row.description : credit,
            source: "import",
            templateId: null,
            graph: row.report.graph,
            traffic: row.report.traffic,
        });
        const updated = rowsOf(await this.db.query("UPDATE gallery_posts SET remix_count = remix_count + 1 WHERE id = $1 RETURNING remix_count AS n", [id]));
        return gallery_schema_1.galleryRemixSchema.parse({ design, remixCount: updated[0]?.n ?? row.remixCount + 1 });
    }
};
exports.GalleryService = GalleryService;
exports.GalleryService = GalleryService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService,
        report_service_1.ReportService])
], GalleryService);
