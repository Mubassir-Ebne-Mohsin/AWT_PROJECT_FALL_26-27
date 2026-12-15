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
exports.SavedRepliesService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const support_extras_schema_1 = require("../../common/contracts/phase3/support-extras.schema");
const stamp = "date_trunc('milliseconds',clock_timestamp())";
const missing = () => new errors_1.AppException("NOT_FOUND", "Saved reply not found");
const stale = () => new errors_1.AppException("CONFLICT", "This saved reply changed. Refresh before trying again.", { reason: "SAVED_REPLY_CHANGED" });
const invalid = () => new errors_1.AppException("VALIDATION_FAILED", "Check the reply title, body and fields");
let SavedRepliesService = class SavedRepliesService {
    db;
    constructor(db) {
        this.db = db;
    }
    parse(schema, raw) { const p = schema.safeParse(raw); if (!p.success)
        throw invalid(); return p.data; }
    dto(r) { return support_extras_schema_1.savedReplySchema.parse({ id: r.id, title: r.title, body: r.body, scope: r.scope, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString() }); }
    async audit(m, u, action, id) { await m.query(`INSERT INTO support_activity(at,ticket_id,ticket_ref,action,actor_kind,actor_id,actor_email,to_value) VALUES(${stamp},NULL,NULL,$1,'support',$2,$3,$4)`, [action, u.id, u.email, id]); }
    async list(userId) { const rows = await this.db.query("SELECT * FROM support_saved_replies WHERE scope='team' OR owner_id=$1 ORDER BY scope,title,id", [userId]); return support_extras_schema_1.savedRepliesSchema.parse(rows.map((r) => this.dto(r))); }
    async create(u, raw) {
        const p = this.parse(support_extras_schema_1.savedReplyInputSchema, raw);
        return this.db.transaction(async (m) => {
            await m.query("SELECT pg_advisory_xact_lock(hashtext('sf-support-saved'))");
            const [{ n }] = await m.query("SELECT count(*)::int AS n FROM support_saved_replies WHERE scope=$1::varchar AND ($1::varchar='team' OR owner_id=$2)", [p.scope, u.id]);
            if (n >= (p.scope === 'team' ? 100 : 50))
                throw new errors_1.AppException("CONFLICT", "The saved reply limit has been reached", { reason: "SAVED_REPLY_LIMIT" });
            const [row] = await m.query("INSERT INTO support_saved_replies(owner_id,scope,title,body) VALUES($1,$2,$3,$4) RETURNING *", [u.id, p.scope, p.title, p.body]);
            await this.audit(m, u, 'saved_create', row.id);
            return this.dto(row);
        });
    }
    async editable(m, userId, id, at) { const [r] = await m.query("SELECT * FROM support_saved_replies WHERE id=$1 AND (scope='team' OR owner_id=$2) FOR UPDATE", [id, userId]); if (!r)
        throw missing(); if (new Date(r.updated_at).toISOString() !== at)
        throw stale(); return r; }
    async edit(u, id, raw) { const p = this.parse(support_extras_schema_1.savedReplyEditSchema, raw); return this.db.transaction(async (m) => { await this.editable(m, u.id, id, p.expectedUpdatedAt); const [r] = await m.query(`WITH changed AS (UPDATE support_saved_replies SET title=$2,body=$3,updated_at=GREATEST(${stamp},updated_at+interval '1 millisecond') WHERE id=$1 RETURNING *) SELECT * FROM changed`, [id, p.title, p.body]); await this.audit(m, u, 'saved_update', id); return this.dto(r); }); }
    async remove(u, id, raw) { const p = this.parse(support_extras_schema_1.savedReplyDeleteSchema, raw); return this.db.transaction(async (m) => { await this.editable(m, u.id, id, p.expectedUpdatedAt); await m.query("DELETE FROM support_saved_replies WHERE id=$1", [id]); await this.audit(m, u, 'saved_delete', id); return { deleted: true }; }); }
    async preview(u, id, raw) {
        const p = this.parse(support_extras_schema_1.savedReplyPreviewRequestSchema, raw);
        return this.db.transaction('REPEATABLE READ', async (m) => {
            const [r] = await m.query("SELECT * FROM support_saved_replies WHERE id=$1 AND (scope='team' OR owner_id=$2)", [id, u.id]);
            if (!r)
                throw missing();
            if (new Date(r.updated_at).toISOString() !== p.expectedUpdatedAt)
                throw stale();
            const [t] = await m.query("SELECT t.ref,u.display_name FROM support_tickets t LEFT JOIN users u ON u.id=t.author_id WHERE t.id=$1", [p.ticketId]);
            if (!t)
                throw new errors_1.AppException("NOT_FOUND", "Report not found");
            const body = r.body.replace(/\{(code|name)\}/g, (_, key) => key === 'code' ? `SF-${t.ref}` : (t.display_name ?? 'there'));
            const result = support_extras_schema_1.savedReplyPreviewSchema.safeParse({ body });
            if (!result.success)
                throw new errors_1.AppException("VALIDATION_FAILED", "Expanded reply is over 4000 characters. Shorten the template first.");
            return result.data;
        });
    }
};
exports.SavedRepliesService = SavedRepliesService;
exports.SavedRepliesService = SavedRepliesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource])
], SavedRepliesService);
