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
exports.ReviewGrantsService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const designs_service_1 = require("../designs/designs.service");
const report_service_1 = require("../designs/report.service");
const account_roles_service_1 = require("../roles/account-roles.service");
const review_grant_entity_1 = require("./entities/review-grant.entity");
const user_entity_1 = require("../users/entities/user.entity");
const users_service_1 = require("../users/users.service");
const reviews_schema_1 = require("../../common/contracts/phase3/reviews.schema");
const iso = (d) => (d ? d.toISOString() : null);
let ReviewGrantsService = class ReviewGrantsService {
    db;
    designs;
    reports;
    roles;
    constructor(db, designs, reports, roles) {
        this.db = db;
        this.designs = designs;
        this.reports = reports;
        this.roles = roles;
    }
    dto(row, reviewer, commentCount = 0) {
        return reviews_schema_1.reviewGrantSchema.parse({
            commentCount,
            id: row.id,
            designId: row.designId,
            reviewer: { displayName: reviewer.displayName, email: reviewer.email },
            revision: row.revision,
            runId: row.runId,
            createdAt: iso(row.createdAt),
            revokedAt: iso(row.revokedAt),
            status: row.revokedAt ? "revoked" : "active",
        });
    }
    async create(owner, designId, raw) {
        const parsed = reviews_schema_1.createReviewRequestSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid review request");
        const body = parsed.data;
        const design = await this.designs.owned(owner, designId);
        const reviewer = await this.db.manager.findOneBy(user_entity_1.User, { email: (0, users_service_1.normalizeEmail)(body.email) });
        if (reviewer && reviewer.id === owner)
            throw new errors_1.AppException("CONFLICT", "You cannot share a design with yourself", { reason: "SELF" });
        const eligible = !!reviewer && reviewer.accountStatus !== "suspended" && (await this.roles.rolesOf(reviewer.id)).includes(account_role_enum_1.AccountRole.REVIEWER);
        if (!reviewer || !eligible)
            throw new errors_1.AppException("NOT_FOUND", "No Reviewer account matches that email", { reason: "NO_REVIEWER" });
        const revision = body.revision ?? design.revision;
        const report = await this.reports.assemble(designId, revision, body.run ?? null, "none");
        return this.db.transaction(async (m) => {
            await this.designs.owned(owner, designId, m, true);
            const [{ n }] = (await m.query("SELECT count(*)::int AS n FROM review_grants WHERE design_id = $1 AND revoked_at IS NULL", [designId]));
            if (n >= reviews_schema_1.REVIEW_MAX_ACTIVE)
                throw new errors_1.AppException("VALIDATION_FAILED", "This design already has the maximum number of active reviews", { reason: "REVIEW_LIMIT_REACHED", limit: reviews_schema_1.REVIEW_MAX_ACTIVE });
            const same = await m.query("SELECT 1 FROM review_grants WHERE design_id = $1 AND reviewer_id = $2 AND revision = $3 AND revoked_at IS NULL", [designId, reviewer.id, revision]);
            if (same.length)
                throw new errors_1.AppException("CONFLICT", "This revision is already shared with that Reviewer", { reason: "ALREADY_SHARED" });
            const row = await m.save(m.create(review_grant_entity_1.ReviewGrant, { designId, ownerId: owner, reviewerId: reviewer.id, revision, runId: report.run?.id ?? null, report, createdAt: new Date(), revokedAt: null }));
            return this.dto(row, reviewer);
        });
    }
    async list(owner, designId) {
        await this.designs.owned(owner, designId);
        const rows = await this.db.getRepository(review_grant_entity_1.ReviewGrant).find({ where: { designId }, order: { createdAt: "DESC", id: "DESC" }, take: 50 });
        const people = new Map();
        for (const row of rows)
            if (!people.has(row.reviewerId))
                people.set(row.reviewerId, await this.db.manager.findOneByOrFail(user_entity_1.User, { id: row.reviewerId }));
        const counts = new Map((await this.db.query('SELECT grant_id AS "grantId", count(*)::int AS n FROM review_comments WHERE grant_id = ANY($1::uuid[]) GROUP BY grant_id', [rows.map((r) => r.id)])).map((c) => [c.grantId, c.n]));
        return rows.map((row) => this.dto(row, people.get(row.reviewerId), counts.get(row.id) ?? 0));
    }
    async revoke(owner, designId, grantId) {
        return this.db.transaction(async (m) => {
            await this.designs.owned(owner, designId, m, true);
            const row = await m.findOneBy(review_grant_entity_1.ReviewGrant, { id: grantId, designId });
            if (!row)
                throw new errors_1.AppException("NOT_FOUND", "Review not found");
            if (!row.revokedAt) {
                row.revokedAt = new Date();
                await m.save(row);
            }
            const reviewer = await m.findOneByOrFail(user_entity_1.User, { id: row.reviewerId });
            const [{ n }] = (await m.query("SELECT count(*)::int AS n FROM review_comments WHERE grant_id = $1", [row.id]));
            return this.dto(row, reviewer, n);
        });
    }
    async sharedWithMe(reviewer) {
        const rows = (await this.db.query(`SELECT g.id, g.report ->> 'name' AS "designName", u.display_name AS "ownerDisplayName", g.revision,
              g.created_at AS "sharedAt", g.report #>> '{run,simulation,verdict}' AS verdict
         FROM review_grants g JOIN users u ON u.id = g.owner_id
        WHERE g.reviewer_id = $1 AND g.revoked_at IS NULL
        ORDER BY g.created_at DESC, g.id DESC LIMIT 100`, [reviewer]));
        return rows.map((r) => reviews_schema_1.reviewItemSchema.parse({ ...r, sharedAt: r.sharedAt.toISOString() }));
    }
    async view(reviewer, grantId) {
        const rows = (await this.db.query(`SELECT g.id, u.display_name AS "ownerDisplayName", g.created_at AS "sharedAt", g.report
         FROM review_grants g JOIN users u ON u.id = g.owner_id
        WHERE g.id = $1 AND g.reviewer_id = $2 AND g.revoked_at IS NULL`, [grantId, reviewer]));
        const row = rows[0];
        if (!row)
            throw new errors_1.AppException("NOT_FOUND", "This review is no longer available");
        const { designId: _internal, ...report } = row.report;
        return reviews_schema_1.reviewViewSchema.parse({ id: row.id, ownerDisplayName: row.ownerDisplayName, sharedAt: row.sharedAt.toISOString(), report });
    }
};
exports.ReviewGrantsService = ReviewGrantsService;
exports.ReviewGrantsService = ReviewGrantsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService,
        report_service_1.ReportService,
        account_roles_service_1.AccountRolesService])
], ReviewGrantsService);
