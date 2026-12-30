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
exports.ReviewCommentsService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const designs_service_1 = require("../designs/designs.service");
const reviews_schema_1 = require("../../common/contracts/phase3/reviews.schema");
const clean = (raw) => (typeof raw.text === "string" ? { ...raw, text: raw.text.replace(/\r\n?/g, "\n") } : raw);
const GONE = "This review is no longer available";
let ReviewCommentsService = class ReviewCommentsService {
    db;
    designs;
    constructor(db, designs) {
        this.db = db;
        this.designs = designs;
    }
    dto(row) {
        const removed = row.removedAt !== null;
        return reviews_schema_1.reviewCommentSchema.parse({
            id: row.id,
            parentId: row.parentId,
            author: { role: row.authorId === row.ownerId ? "owner" : "reviewer", displayName: row.displayName },
            text: removed ? null : row.text,
            removed,
            createdAt: row.createdAt.toISOString(),
            editedAt: row.editedAt ? row.editedAt.toISOString() : null,
        });
    }
    async rows(m, grantId, commentId) {
        return (await m.query(`SELECT c.id, c.parent_id AS "parentId", c.author_id AS "authorId", u.display_name AS "displayName", c.text,
              c.created_at AS "createdAt", c.edited_at AS "editedAt", c.removed_at AS "removedAt", g.owner_id AS "ownerId"
         FROM review_comments c JOIN users u ON u.id = c.author_id JOIN review_grants g ON g.id = c.grant_id
        WHERE c.grant_id = $1 ${commentId ? "AND c.id = $2" : ""}
        ORDER BY c.created_at, c.id`, commentId ? [grantId, commentId] : [grantId]));
    }
    async thread(m, grantId) {
        return (await this.rows(m, grantId)).map((r) => this.dto(r));
    }
    async lockActiveForReviewer(m, reviewer, grantId) {
        const rows = (await m.query("SELECT id FROM review_grants WHERE id = $1 AND reviewer_id = $2 AND revoked_at IS NULL FOR UPDATE", [grantId, reviewer]));
        if (!rows.length)
            throw new errors_1.AppException("NOT_FOUND", GONE);
    }
    async assertRoom(m, grantId) {
        const [{ n }] = (await m.query("SELECT count(*)::int AS n FROM review_comments WHERE grant_id = $1", [grantId]));
        if (n >= reviews_schema_1.REVIEW_COMMENT_MAX)
            throw new errors_1.AppException("VALIDATION_FAILED", "This review already has the maximum number of comments", { reason: "COMMENT_LIMIT_REACHED", limit: reviews_schema_1.REVIEW_COMMENT_MAX });
    }
    async listForReviewer(reviewer, grantId) {
        return this.db.transaction(async (m) => {
            const rows = (await m.query("SELECT id FROM review_grants WHERE id = $1 AND reviewer_id = $2 AND revoked_at IS NULL", [grantId, reviewer]));
            if (!rows.length)
                throw new errors_1.AppException("NOT_FOUND", GONE);
            return this.thread(m, grantId);
        });
    }
    async create(reviewer, grantId, raw) {
        const parsed = reviews_schema_1.createCommentRequestSchema.safeParse(clean(raw));
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid comment");
        return this.db.transaction(async (m) => {
            await this.lockActiveForReviewer(m, reviewer, grantId);
            await this.assertRoom(m, grantId);
            const [{ id }] = (await m.query("INSERT INTO review_comments(grant_id, author_id, parent_id, text, created_at) VALUES ($1, $2, NULL, $3, now()) RETURNING id", [grantId, reviewer, parsed.data.text]));
            return this.dto((await this.rows(m, grantId, id))[0]);
        });
    }
    async edit(reviewer, grantId, commentId, raw) {
        const parsed = reviews_schema_1.editCommentRequestSchema.safeParse(clean(raw));
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid comment");
        return this.db.transaction(async (m) => {
            await this.lockActiveForReviewer(m, reviewer, grantId);
            const mine = (await m.query("SELECT id FROM review_comments WHERE id = $1 AND grant_id = $2 AND author_id = $3 AND removed_at IS NULL", [commentId, grantId, reviewer]));
            if (!mine.length)
                throw new errors_1.AppException("NOT_FOUND", "Comment not found");
            await m.query("UPDATE review_comments SET text = $1, edited_at = now() WHERE id = $2", [parsed.data.text, commentId]);
            return this.dto((await this.rows(m, grantId, commentId))[0]);
        });
    }
    async remove(reviewer, grantId, commentId) {
        return this.db.transaction(async (m) => {
            await this.lockActiveForReviewer(m, reviewer, grantId);
            const own = (await m.query("SELECT id FROM review_comments WHERE id = $1 AND grant_id = $2 AND author_id = $3", [commentId, grantId, reviewer]));
            if (!own.length)
                throw new errors_1.AppException("NOT_FOUND", "Comment not found");
            await m.query("UPDATE review_comments SET text = '', removed_at = now() WHERE id = $1 AND removed_at IS NULL", [commentId]);
            return this.dto((await this.rows(m, grantId, commentId))[0]);
        });
    }
    async ownedGrant(m, owner, designId, grantId, lock) {
        await this.designs.owned(owner, designId, m, lock);
        const rows = (await m.query(`SELECT id, revoked_at AS "revokedAt" FROM review_grants WHERE id = $1 AND design_id = $2 ${lock ? "FOR UPDATE" : ""}`, [grantId, designId]));
        if (!rows.length)
            throw new errors_1.AppException("NOT_FOUND", "Review not found");
        return rows[0];
    }
    async listForOwner(owner, designId, grantId) {
        return this.db.transaction(async (m) => {
            await this.ownedGrant(m, owner, designId, grantId, false);
            return this.thread(m, grantId);
        });
    }
    async reply(owner, designId, grantId, raw) {
        const parsed = reviews_schema_1.ownerReplyRequestSchema.safeParse(clean(raw));
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid reply");
        return this.db.transaction(async (m) => {
            const grant = await this.ownedGrant(m, owner, designId, grantId, true);
            if (grant.revokedAt)
                throw new errors_1.AppException("CONFLICT", "This review was stopped, so replies are closed", { reason: "REVIEW_STOPPED" });
            const parent = (await m.query("SELECT id FROM review_comments WHERE id = $1 AND grant_id = $2 AND author_id <> $3 AND parent_id IS NULL AND removed_at IS NULL", [parsed.data.parentId, grantId, owner]));
            if (!parent.length)
                throw new errors_1.AppException("NOT_FOUND", "Comment not found");
            await this.assertRoom(m, grantId);
            const [{ id }] = (await m.query("INSERT INTO review_comments(grant_id, author_id, parent_id, text, created_at) VALUES ($1, $2, $3, $4, now()) RETURNING id", [grantId, owner, parsed.data.parentId, parsed.data.text]));
            return this.dto((await this.rows(m, grantId, id))[0]);
        });
    }
};
exports.ReviewCommentsService = ReviewCommentsService;
exports.ReviewCommentsService = ReviewCommentsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService])
], ReviewCommentsService);
