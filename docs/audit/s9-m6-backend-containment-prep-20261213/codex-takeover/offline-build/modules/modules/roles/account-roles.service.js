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
exports.AccountRolesService = exports.OPERATOR = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const config_1 = require("../../config");
const errors_1 = require("../../common/errors");
const token_store_service_1 = require("../auth/token-store.service");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const roles_schema_1 = require("../../common/contracts/phase3/roles.schema");
const user_entity_1 = require("../users/entities/user.entity");
const users_service_1 = require("../users/users.service");
exports.OPERATOR = { id: null, email: "operator" };
const LOCK = "SELECT pg_advisory_xact_lock(hashtext('sf-account-roles'))";
let AccountRolesService = class AccountRolesService {
    db;
    tokens;
    constructor(db, tokens) {
        this.db = db;
        this.tokens = tokens;
    }
    async rolesOf(userId, m = this.db.manager) {
        const rows = (await m.query(`SELECT u.role AS legacy, COALESCE(array_agg(r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS granted
         FROM users u LEFT JOIN user_roles r ON r.user_id = u.id WHERE u.id = $1 GROUP BY u.id`, [userId]));
        if (!rows.length)
            return [];
        const set = new Set([account_role_enum_1.AccountRole.USER, ...rows[0].granted]);
        if (rows[0].legacy === account_role_enum_1.AccountRole.ADMIN)
            set.add(account_role_enum_1.AccountRole.ADMIN);
        return account_role_enum_1.ACCOUNT_ROLE_ORDER.filter((role) => set.has(role));
    }
    async requireUser(id, m) {
        const user = await m.findOneBy(user_entity_1.User, { id });
        if (!user)
            throw new errors_1.AppException("NOT_FOUND", "Account not found");
        return user;
    }
    async lookup(raw) {
        const parsed = roles_schema_1.lookupQuerySchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid lookup");
        const user = await this.db.manager.findOneBy(user_entity_1.User, { email: (0, users_service_1.normalizeEmail)(parsed.data.email) });
        if (!user)
            throw new errors_1.AppException("NOT_FOUND", "No account with that email");
        return this.view(user);
    }
    async view(user) {
        return roles_schema_1.adminUserSchema.parse({
            id: user.id,
            displayName: user.displayName,
            email: user.email,
            roles: await this.rolesOf(user.id),
            status: user.accountStatus ?? "active",
            createdAt: user.createdAt.toISOString(),
        });
    }
    async search(raw) {
        const parsed = roles_schema_1.userSearchQuerySchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid search");
        const pattern = `%${parsed.data.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        const rows = (await this.db.query(`SELECT id FROM users WHERE email ILIKE $1 ESCAPE '\\' OR display_name ILIKE $1 ESCAPE '\\' ORDER BY created_at DESC, id DESC LIMIT $2`, [pattern, parsed.data.limit]));
        const out = [];
        for (const row of rows)
            out.push(await this.view(await this.requireUser(row.id, this.db.manager)));
        return out;
    }
    async directory(raw) {
        const parsed = roles_schema_1.roleDirectoryQuerySchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid role directory query");
        const { role, limit, before, beforeId } = parsed.data;
        const rows = await this.db.query(`
      SELECT u.id,u.display_name,u.email,u.account_status,u.created_at,u.role AS legacy,
        ARRAY(SELECT r.role FROM user_roles r WHERE r.user_id=u.id) AS granted
      FROM users u
      WHERE (u.role='admin' OR EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role IN ('instructor','support','admin')))
        AND ($1::text IS NULL OR ($1='admin' AND u.role='admin') OR EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role=$1))
        AND ($2::timestamptz IS NULL OR (date_trunc('milliseconds',u.created_at),u.id)<($2::timestamptz,$3::uuid))
      ORDER BY date_trunc('milliseconds',u.created_at) DESC,u.id DESC LIMIT $4`, [role ?? null, before ?? null, beforeId ?? null, limit + 1]);
        const items = rows.slice(0, limit).map(u => roles_schema_1.adminUserSchema.parse({ id: u.id, displayName: u.display_name, email: u.email, status: u.account_status, createdAt: u.created_at.toISOString(), roles: account_role_enum_1.ACCOUNT_ROLE_ORDER.filter(r => r === account_role_enum_1.AccountRole.USER || u.granted.includes(r) || (r === account_role_enum_1.AccountRole.ADMIN && u.legacy === account_role_enum_1.AccountRole.ADMIN)) }));
        const last = items.at(-1);
        return roles_schema_1.roleDirectorySchema.parse({ items, next: rows.length > limit && last ? { at: last.createdAt, id: last.id } : null });
    }
    async rolesFor(id) {
        await this.requireUser(id, this.db.manager);
        return roles_schema_1.roleChangeSchema.parse({ userId: id, roles: await this.rolesOf(id) });
    }
    async adminCount(m) {
        const rows = (await m.query(`SELECT count(*)::int AS n FROM users u
        WHERE u.role = 'admin' OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'admin')`));
        return rows[0].n;
    }
    async activeAdminCount(m) {
        const rows = (await m.query(`SELECT count(*)::int AS n FROM users u
        WHERE u.account_status = 'active'
          AND (u.role = 'admin' OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'admin'))`));
        return rows[0].n;
    }
    audit(m, action, role, actor, target) {
        return m.query(`INSERT INTO role_audit(at, action, role, actor_id, actor_email, target_id, target_email)
       VALUES (date_trunc('milliseconds', now()), $1, $2, $3, $4, $5, $6)`, [action, role, actor.id, actor.email, target.id, target.email]);
    }
    async grant(actor, targetId, raw) {
        const parsed = roles_schema_1.grantRoleRequestSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid role");
        const role = parsed.data.role;
        return this.db.transaction(async (m) => {
            await m.query(LOCK);
            const target = await this.requireUser(targetId, m);
            const before = await this.rolesOf(targetId, m);
            if (!before.includes(role)) {
                await m.query("INSERT INTO user_roles(user_id, role, granted_by, granted_at) VALUES ($1, $2, $3, now())", [targetId, role, actor.id]);
                await this.audit(m, "grant", role, actor, target);
            }
            return roles_schema_1.roleChangeSchema.parse({ userId: targetId, roles: await this.rolesOf(targetId, m) });
        });
    }
    async revoke(actor, targetId, rawRole) {
        const parsed = roles_schema_1.grantableRoleSchema.safeParse(rawRole);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid role");
        const role = parsed.data;
        return this.db.transaction(async (m) => {
            await m.query(LOCK);
            const target = await this.requireUser(targetId, m);
            const before = await this.rolesOf(targetId, m);
            if (before.includes(role)) {
                if (role === account_role_enum_1.AccountRole.ADMIN && target.accountStatus !== "suspended" && (await this.activeAdminCount(m)) <= 1)
                    throw new errors_1.AppException("CONFLICT", "The last admin cannot be removed", { reason: "LAST_ADMIN" });
                await m.query("DELETE FROM user_roles WHERE user_id = $1 AND role = $2", [targetId, role]);
                await m.query("UPDATE users SET sessions_revoked_at = clock_timestamp() WHERE id = $1", [targetId]);
                if (role === account_role_enum_1.AccountRole.ADMIN)
                    await m.query("UPDATE users SET role = 'user' WHERE id = $1 AND role = 'admin'", [targetId]);
                await this.audit(m, "revoke", role, actor, target);
            }
            return roles_schema_1.roleChangeSchema.parse({ userId: targetId, roles: await this.rolesOf(targetId, m) });
        });
    }
    async suspend(actor, targetId) {
        if (!this.tokens)
            throw new errors_1.AppException("INTERNAL", "Suspending needs the token store");
        await this.db.transaction(async (m) => {
            await m.query(LOCK);
            const target = await this.requireUser(targetId, m);
            if (target.id === actor.id)
                throw new errors_1.AppException("CONFLICT", "You cannot suspend your own account", { reason: "SELF" });
            if (target.accountStatus === "suspended")
                return;
            const roles = await this.rolesOf(targetId, m);
            if (roles.includes(account_role_enum_1.AccountRole.ADMIN) && (await this.activeAdminCount(m)) <= 1)
                throw new errors_1.AppException("CONFLICT", "The last admin cannot be suspended", { reason: "LAST_ADMIN" });
            await m.query("UPDATE users SET account_status = 'suspended', sessions_revoked_at = clock_timestamp() WHERE id = $1", [targetId]);
            await this.audit(m, "suspend", null, actor, target);
        });
        try {
            const fresh = await this.requireUser(targetId, this.db.manager);
            await this.tokens.endSessions(targetId, Math.floor(new Date(fresh.sessionsRevokedAt ?? Date.now()).getTime() / 1000), config_1.appConfig.env.JWT_ACCESS_TTL_SECONDS);
            await this.tokens.blockUser(targetId, config_1.appConfig.env.JWT_ACCESS_TTL_SECONDS);
        }
        catch {
            throw new errors_1.AppException("UNAVAILABLE", "The account is suspended, but live sessions could not be ended yet. Please retry.");
        }
        return roles_schema_1.statusChangeSchema.parse({ userId: targetId, status: "suspended" });
    }
    async restore(actor, targetId) {
        if (!this.tokens)
            throw new errors_1.AppException("INTERNAL", "Restoring needs the token store");
        const cutoff = await this.db.transaction(async (m) => {
            await m.query(LOCK);
            const target = await this.requireUser(targetId, m);
            if (target.accountStatus === "suspended") {
                await m.query("UPDATE users SET account_status = 'active' WHERE id = $1", [targetId]);
                await this.audit(m, "restore", null, actor, target);
            }
            return target.sessionsRevokedAt;
        });
        try {
            if (cutoff)
                await this.tokens.endSessions(targetId, Math.floor(new Date(cutoff).getTime() / 1000), config_1.appConfig.env.JWT_ACCESS_TTL_SECONDS);
            await this.tokens.unblockUser(targetId);
        }
        catch {
            throw new errors_1.AppException("UNAVAILABLE", "The account is restored, but its sign-in block could not be cleared yet. Please retry.");
        }
        return roles_schema_1.statusChangeSchema.parse({ userId: targetId, status: "active" });
    }
    async bootstrapAdmin(email) {
        return this.db.transaction(async (m) => {
            await m.query(LOCK);
            const target = await m.findOneBy(user_entity_1.User, { email: (0, users_service_1.normalizeEmail)(email) });
            if (!target)
                throw new errors_1.AppException("NOT_FOUND", "No account with that email");
            if ((await this.adminCount(m)) > 0)
                throw new errors_1.AppException("CONFLICT", "An admin already exists", { reason: "ADMIN_EXISTS" });
            await m.query("INSERT INTO user_roles(user_id, role, granted_by, granted_at) VALUES ($1, 'admin', NULL, now())", [target.id]);
            await this.audit(m, "bootstrap", account_role_enum_1.AccountRole.ADMIN, exports.OPERATOR, target);
            return roles_schema_1.roleChangeSchema.parse({ userId: target.id, roles: await this.rolesOf(target.id, m) });
        });
    }
    async listAudit(raw) {
        const parsed = roles_schema_1.auditQuerySchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid audit query");
        const { limit, before, beforeId } = parsed.data;
        const rows = (await this.db.query(`SELECT id, at, action, role, actor_id AS "actorId", actor_email AS "actorEmail", target_id AS "targetId", target_email AS "targetEmail"
         FROM role_audit
        WHERE ($1::timestamptz IS NULL OR (at, id) < ($1::timestamptz, COALESCE($2::uuid, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
        ORDER BY at DESC, id DESC LIMIT $3`, [before ?? null, beforeId ?? null, limit]));
        return rows.map((row) => roles_schema_1.auditEntrySchema.parse({
            id: row.id,
            at: row.at.toISOString(),
            action: row.action,
            role: row.role,
            actor: { id: row.actorId, email: row.actorEmail },
            target: { id: row.targetId, email: row.targetEmail },
        }));
    }
};
exports.AccountRolesService = AccountRolesService;
exports.AccountRolesService = AccountRolesService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        token_store_service_1.TokenStore])
], AccountRolesService);
