"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sharedViewSchema = exports.sharedReportSchema = exports.openShareRequestSchema = exports.shareCreatedSchema = exports.shareSchema = exports.createShareRequestSchema = exports.shareStatusSchema = exports.shareScopeSchema = exports.SHARE_EXPIRY_DAYS = exports.SHARE_MAX_ACTIVE = void 0;
const zod_1 = require("zod");
const report_schema_1 = require("./report.schema");
exports.SHARE_MAX_ACTIVE = 5;
exports.SHARE_EXPIRY_DAYS = [7, 30, 90];
exports.shareScopeSchema = zod_1.z.enum(["design", "design_report"]);
exports.shareStatusSchema = zod_1.z.enum(["active", "expired", "revoked"]);
exports.createShareRequestSchema = zod_1.z
    .strictObject({
    scope: exports.shareScopeSchema,
    revision: zod_1.z.number().int().positive().optional(),
    run: zod_1.z.uuid().optional(),
    includeDecisions: zod_1.z.boolean().default(false),
    expiresInDays: zod_1.z.union([zod_1.z.literal(7), zod_1.z.literal(30), zod_1.z.literal(90), zod_1.z.null()]).default(30),
})
    .refine((v) => v.scope === "design_report" || (!v.includeDecisions && v.run === undefined), "A design-only link carries no result or notes");
exports.shareSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    designId: zod_1.z.uuid(),
    scope: exports.shareScopeSchema,
    revision: zod_1.z.number().int().positive(),
    runId: zod_1.z.uuid().nullable(),
    includeDecisions: zod_1.z.boolean(),
    createdAt: zod_1.z.iso.datetime(),
    expiresAt: zod_1.z.iso.datetime().nullable(),
    revokedAt: zod_1.z.iso.datetime().nullable(),
    lastOpenedAt: zod_1.z.iso.datetime().nullable(),
    openCount: zod_1.z.number().int().nonnegative(),
    status: exports.shareStatusSchema,
});
exports.shareCreatedSchema = exports.shareSchema.extend({ token: zod_1.z.string().min(40) });
exports.openShareRequestSchema = zod_1.z.strictObject({
    token: zod_1.z.string().min(20).max(128).regex(/^[A-Za-z0-9_-]+$/),
});
exports.sharedReportSchema = report_schema_1.reportSchema.omit({ designId: true });
exports.sharedViewSchema = zod_1.z.strictObject({
    scope: exports.shareScopeSchema,
    sharedAt: zod_1.z.iso.datetime(),
    expiresAt: zod_1.z.iso.datetime().nullable(),
    report: exports.sharedReportSchema,
});
