"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.accountExportSchema = exports.EXPORT_RUNS_IN_FULL = exports.deleteAccountSchema = exports.DELETE_PHRASE = exports.passwordChangeSchema = exports.newPasswordSchema = exports.profileUpdateSchema = exports.displayNameSchema = exports.DISPLAY_NAME_MAX = void 0;
const zod_1 = require("zod");
const support_extras_schema_1 = require("./support-extras.schema");
const noControlChars = (t) => !/[\u0000-\u001f\u007f]/.test(t);
exports.DISPLAY_NAME_MAX = 60;
exports.displayNameSchema = zod_1.z
    .string()
    .trim()
    .min(1, "Enter a display name")
    .max(exports.DISPLAY_NAME_MAX, `Use at most ${exports.DISPLAY_NAME_MAX} characters`)
    .refine(noControlChars, "Use plain text only");
exports.profileUpdateSchema = zod_1.z.strictObject({ displayName: exports.displayNameSchema });
exports.newPasswordSchema = zod_1.z
    .string()
    .min(8, "Use at least 8 characters")
    .max(128, "Use at most 128 characters")
    .regex(/^(?=.*[A-Za-z])(?=.*\d)/, "Include at least one letter and one number");
exports.passwordChangeSchema = zod_1.z.strictObject({
    currentPassword: zod_1.z.string().min(1, "Enter your current password").max(128),
    newPassword: exports.newPasswordSchema,
});
exports.DELETE_PHRASE = "delete my account";
exports.deleteAccountSchema = zod_1.z.strictObject({
    password: zod_1.z.string().min(1, "Enter your password").max(128),
    confirmation: zod_1.z.string().refine((t) => t.trim().toLowerCase() === exports.DELETE_PHRASE, `Type "${exports.DELETE_PHRASE}" to confirm`),
});
exports.EXPORT_RUNS_IN_FULL = 20;
const when = zod_1.z.iso.datetime();
const notifications_schema_1 = require("./notifications.schema");
exports.accountExportSchema = zod_1.z.strictObject({
    regionLab: zod_1.z.strictObject({ format: zod_1.z.literal("region-lab-account-manifest-v1"), available: zod_1.z.boolean(), experiments: zod_1.z.array(zod_1.z.unknown()), versions: zod_1.z.array(zod_1.z.unknown()), runs: zod_1.z.array(zod_1.z.unknown()), requests: zod_1.z.array(zod_1.z.unknown()), note: zod_1.z.string() }).optional(),
    connectedProviders: zod_1.z.array(zod_1.z.object({ provider: zod_1.z.enum(["google", "github"]), linkedAt: zod_1.z.string() })).optional(),
    personalSavedReplies: zod_1.z.array(support_extras_schema_1.savedReplySchema).max(50).optional(),
    notifications: zod_1.z.array(notifications_schema_1.notificationSchema),
    notificationPreferences: notifications_schema_1.notificationPreferencesSchema,
    format: zod_1.z.literal("stressforge-export-v1"),
    exportedAt: when,
    note: zod_1.z.string(),
    account: zod_1.z.strictObject({ id: zod_1.z.uuid(), email: zod_1.z.string(), displayName: zod_1.z.string(), createdAt: when, roles: zod_1.z.array(zod_1.z.string()) }),
    designs: zod_1.z.array(zod_1.z.strictObject({
        id: zod_1.z.uuid(),
        name: zod_1.z.string(),
        description: zod_1.z.string(),
        source: zod_1.z.string(),
        templateId: zod_1.z.string().nullable(),
        revision: zod_1.z.number().int(),
        archivedAt: when.nullable(),
        createdAt: when,
        updatedAt: when,
        graph: zod_1.z.unknown(),
        traffic: zod_1.z.unknown(),
        versions: zod_1.z.array(zod_1.z.strictObject({ revision: zod_1.z.number().int(), origin: zod_1.z.string(), createdAt: when, snapshot: zod_1.z.unknown() })),
        notes: zod_1.z.array(zod_1.z.strictObject({ revision: zod_1.z.number().int(), kind: zod_1.z.string(), text: zod_1.z.string(), createdAt: when })),
        runs: zod_1.z.array(zod_1.z.strictObject({ id: zod_1.z.uuid(), status: zod_1.z.string(), createdAt: when, completedAt: when.nullable(), result: zod_1.z.unknown().optional() })),
        shareLinks: zod_1.z.array(zod_1.z.strictObject({ scope: zod_1.z.string(), revision: zod_1.z.number().int(), createdAt: when, expiresAt: when.nullable(), revokedAt: when.nullable(), openCount: zod_1.z.number().int() })),
    })),
    reviewsOfMyDesigns: zod_1.z.array(zod_1.z.strictObject({
        designId: zod_1.z.uuid(),
        revision: zod_1.z.number().int(),
        reviewer: zod_1.z.string(),
        createdAt: when,
        revokedAt: when.nullable(),
        comments: zod_1.z.array(zod_1.z.strictObject({ author: zod_1.z.string(), text: zod_1.z.string().nullable(), createdAt: when })),
    })),
    commentsIWrote: zod_1.z.array(zod_1.z.strictObject({ text: zod_1.z.string().nullable(), createdAt: when })),
    challengesIManage: zod_1.z.array(zod_1.z.strictObject({ id: zod_1.z.uuid(), title: zod_1.z.string(), summary: zod_1.z.string(), status: zod_1.z.string(), goal: zod_1.z.unknown(), traffic: zod_1.z.unknown(), createdAt: when, publishedAt: when.nullable(), archivedAt: when.nullable() })),
    challengeAttempts: zod_1.z.array(zod_1.z.strictObject({
        challengeTitle: zod_1.z.string(),
        startedAt: when,
        submissions: zod_1.z.array(zod_1.z.strictObject({ designRevision: zod_1.z.number().int(), status: zod_1.z.string(), result: zod_1.z.unknown(), createdAt: when })),
        feedbackReceived: zod_1.z.array(zod_1.z.strictObject({ from: zod_1.z.string(), text: zod_1.z.string(), createdAt: when })),
    })),
    roleHistory: zod_1.z.array(zod_1.z.strictObject({ at: when, action: zod_1.z.string(), role: zod_1.z.string().nullable() })),
    problemReports: zod_1.z.array(zod_1.z.strictObject({
        mergedInto: support_extras_schema_1.mergeLinkSchema.nullable().optional(),
        code: zod_1.z.string(),
        category: zod_1.z.string(),
        title: zod_1.z.string(),
        status: zod_1.z.string(),
        createdAt: when,
        body: zod_1.z.string(),
        expected: zod_1.z.string().nullable(),
        messages: zod_1.z.array(zod_1.z.strictObject({ from: zod_1.z.enum(["you", "support"]), text: zod_1.z.string(), createdAt: when })),
    })),
});
