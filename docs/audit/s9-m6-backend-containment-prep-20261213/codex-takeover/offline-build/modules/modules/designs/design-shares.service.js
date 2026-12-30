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
exports.DesignSharesService = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const designs_service_1 = require("./designs.service");
const design_share_entity_1 = require("./entities/design-share.entity");
const report_service_1 = require("./report.service");
const share_schema_1 = require("../../common/contracts/phase3/share.schema");
const DAY_MS = 86_400_000;
const hashOf = (token) => (0, node_crypto_1.createHash)("sha256").update(token).digest("hex");
const iso = (d) => (d ? d.toISOString() : null);
let DesignSharesService = class DesignSharesService {
    db;
    designs;
    reports;
    constructor(db, designs, reports) {
        this.db = db;
        this.designs = designs;
        this.reports = reports;
    }
    status(row, now = new Date()) {
        if (row.revokedAt)
            return "revoked";
        if (row.expiresAt && row.expiresAt.getTime() <= now.getTime())
            return "expired";
        return "active";
    }
    dto(row) {
        return share_schema_1.shareSchema.parse({
            id: row.id,
            designId: row.designId,
            scope: row.scope,
            revision: row.revision,
            runId: row.runId,
            includeDecisions: row.includeDecisions,
            createdAt: iso(row.createdAt),
            expiresAt: iso(row.expiresAt),
            revokedAt: iso(row.revokedAt),
            lastOpenedAt: iso(row.lastOpenedAt),
            openCount: row.openCount,
            status: this.status(row),
        });
    }
    async create(owner, designId, raw) {
        const parsed = share_schema_1.createShareRequestSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid share request");
        const body = parsed.data;
        const design = await this.designs.owned(owner, designId);
        const revision = body.revision ?? design.revision;
        let report = await this.reports.assemble(designId, revision, body.run ?? null, body.scope === "design_report" && body.includeDecisions ? "decisions" : "none");
        if (body.scope === "design")
            report = { ...report, run: null, limits: null, noteScope: "none", notes: [] };
        const token = (0, node_crypto_1.randomBytes)(32).toString("base64url");
        return this.db.transaction(async (m) => {
            await this.designs.owned(owner, designId, m, true);
            const active = await m
                .getRepository(design_share_entity_1.DesignShare)
                .createQueryBuilder("s")
                .where("s.design_id = :designId AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > now())", { designId })
                .getCount();
            if (active >= share_schema_1.SHARE_MAX_ACTIVE)
                throw new errors_1.AppException("VALIDATION_FAILED", "This design already has the maximum number of active links", {
                    reason: "SHARE_LIMIT_REACHED",
                    limit: share_schema_1.SHARE_MAX_ACTIVE,
                });
            const now = new Date();
            const row = await m.save(m.create(design_share_entity_1.DesignShare, {
                designId,
                tokenHash: hashOf(token),
                scope: body.scope,
                revision,
                runId: report.run?.id ?? null,
                includeDecisions: body.scope === "design_report" && body.includeDecisions,
                report,
                createdAt: now,
                expiresAt: body.expiresInDays === null ? null : new Date(now.getTime() + body.expiresInDays * DAY_MS),
                revokedAt: null,
                lastOpenedAt: null,
                openCount: 0,
            }));
            return share_schema_1.shareCreatedSchema.parse({ ...this.dto(row), token });
        });
    }
    async list(owner, designId) {
        await this.designs.owned(owner, designId);
        const rows = await this.db.getRepository(design_share_entity_1.DesignShare).find({ where: { designId }, order: { createdAt: "DESC", id: "DESC" }, take: 50 });
        return rows.map((row) => this.dto(row));
    }
    async revoke(owner, designId, shareId) {
        return this.db.transaction(async (m) => {
            await this.designs.owned(owner, designId, m, true);
            const row = await m.findOneBy(design_share_entity_1.DesignShare, { id: shareId, designId });
            if (!row)
                throw new errors_1.AppException("NOT_FOUND", "Link not found");
            if (!row.revokedAt) {
                row.revokedAt = new Date();
                await m.save(row);
            }
            return this.dto(row);
        });
    }
    async open(raw) {
        const parsed = share_schema_1.openShareRequestSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("NOT_FOUND", "This link is no longer available");
        const result = await this.db.query(`UPDATE design_shares SET open_count = open_count + 1, last_opened_at = now()
       WHERE token_hash = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
       RETURNING scope, created_at AS "createdAt", expires_at AS "expiresAt", report`, [hashOf(parsed.data.token)]);
        const rows = (Array.isArray(result[0]) ? result[0] : result);
        const row = rows[0];
        if (!row)
            throw new errors_1.AppException("NOT_FOUND", "This link is no longer available");
        const { designId: _internal, ...report } = row.report;
        return share_schema_1.sharedViewSchema.parse({ scope: row.scope, sharedAt: iso(row.createdAt), expiresAt: iso(row.expiresAt), report });
    }
};
exports.DesignSharesService = DesignSharesService;
exports.DesignSharesService = DesignSharesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService,
        report_service_1.ReportService])
], DesignSharesService);
