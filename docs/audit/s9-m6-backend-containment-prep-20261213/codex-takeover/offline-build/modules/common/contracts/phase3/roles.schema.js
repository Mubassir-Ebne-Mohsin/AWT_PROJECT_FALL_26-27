"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.auditEntrySchema = exports.roleChangeSchema = exports.statusChangeSchema = exports.userSearchQuerySchema = exports.roleDirectorySchema = exports.roleDirectoryQuerySchema = exports.directoryRoleSchema = exports.adminUserSchema = exports.auditQuerySchema = exports.lookupQuerySchema = exports.grantRoleRequestSchema = exports.accountRolesSchema = exports.grantableRoleSchema = exports.accountRoleSchema = void 0;
const zod_1 = require("zod");
const account_role_enum_1 = require("../../enums/account-role.enum");
exports.accountRoleSchema = zod_1.z.enum(account_role_enum_1.AccountRole);
exports.grantableRoleSchema = zod_1.z.enum(account_role_enum_1.GRANTABLE_ROLES);
exports.accountRolesSchema = zod_1.z.strictObject({ roles: zod_1.z.array(exports.accountRoleSchema).min(1).max(5) });
exports.grantRoleRequestSchema = zod_1.z.strictObject({ role: exports.grantableRoleSchema });
exports.lookupQuerySchema = zod_1.z.strictObject({ email: zod_1.z.string().trim().min(3).max(254) });
exports.auditQuerySchema = zod_1.z
    .strictObject({
    limit: zod_1.z.coerce.number().int().min(1).max(50).default(20),
    before: zod_1.z.iso.datetime().optional(),
    beforeId: zod_1.z.uuid().optional(),
})
    .refine((q) => q.beforeId === undefined || q.before !== undefined, "beforeId needs before");
exports.adminUserSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    displayName: zod_1.z.string(),
    email: zod_1.z.string(),
    roles: zod_1.z.array(exports.accountRoleSchema).min(1).max(5),
    status: zod_1.z.enum(["active", "suspended"]),
    createdAt: zod_1.z.iso.datetime(),
});
exports.directoryRoleSchema = zod_1.z.enum(["instructor", "support", "admin"]);
exports.roleDirectoryQuerySchema = zod_1.z.strictObject({
    role: exports.directoryRoleSchema.optional(),
    limit: zod_1.z.coerce.number().int().min(1).max(20).default(12),
    before: zod_1.z.iso.datetime().optional(),
    beforeId: zod_1.z.uuid().optional(),
}).refine(q => (q.before === undefined) === (q.beforeId === undefined), "Both cursor fields are required together");
exports.roleDirectorySchema = zod_1.z.strictObject({
    items: zod_1.z.array(exports.adminUserSchema).max(20),
    next: zod_1.z.strictObject({ at: zod_1.z.iso.datetime(), id: zod_1.z.uuid() }).nullable(),
});
exports.userSearchQuerySchema = zod_1.z.strictObject({ q: zod_1.z.string().trim().min(2).max(100), limit: zod_1.z.coerce.number().int().min(1).max(20).default(10) });
exports.statusChangeSchema = zod_1.z.strictObject({ userId: zod_1.z.uuid(), status: zod_1.z.enum(["active", "suspended"]) });
exports.roleChangeSchema = zod_1.z.strictObject({ userId: zod_1.z.uuid(), roles: zod_1.z.array(exports.accountRoleSchema).min(1).max(5) });
const party = zod_1.z.strictObject({ id: zod_1.z.uuid().nullable(), email: zod_1.z.string() });
exports.auditEntrySchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    at: zod_1.z.iso.datetime(),
    action: zod_1.z.enum(["grant", "revoke", "bootstrap", "suspend", "restore"]),
    role: exports.grantableRoleSchema.nullable(),
    actor: party,
    target: party,
});
