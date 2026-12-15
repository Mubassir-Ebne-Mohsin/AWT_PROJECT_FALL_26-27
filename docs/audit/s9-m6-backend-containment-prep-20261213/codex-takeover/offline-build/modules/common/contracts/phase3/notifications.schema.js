"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notificationTargetSchema = exports.notificationReadSchema = exports.notificationPreferencesSchema = exports.notificationPreferenceSchema = exports.notificationQuerySchema = exports.notificationsPageSchema = exports.notificationCursorSchema = exports.notificationSchema = exports.notificationKindSchema = exports.NOTIFICATION_KINDS = void 0;
const zod_1 = require("zod");
exports.NOTIFICATION_KINDS = [
    "support_reply",
    "report_status",
    "support_new_report",
    "support_assigned",
    "reporter_reply",
];
exports.notificationKindSchema = zod_1.z.enum(exports.NOTIFICATION_KINDS);
exports.notificationSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    kind: exports.notificationKindSchema,
    refId: zod_1.z.uuid(),
    createdAt: zod_1.z.iso.datetime(),
    readAt: zod_1.z.iso.datetime().nullable(),
});
exports.notificationCursorSchema = zod_1.z.strictObject({
    at: zod_1.z.iso.datetime(),
    id: zod_1.z.uuid(),
});
exports.notificationsPageSchema = zod_1.z.strictObject({
    generatedAt: zod_1.z.iso.datetime(),
    items: zod_1.z.array(exports.notificationSchema).max(50),
    next: exports.notificationCursorSchema.nullable(),
    unreadCount: zod_1.z.number().int().nonnegative(),
});
exports.notificationQuerySchema = zod_1.z
    .strictObject({
    limit: zod_1.z.coerce.number().int().min(1).max(50).default(20),
    before: zod_1.z.iso.datetime().optional(),
    beforeId: zod_1.z.uuid().optional(),
})
    .refine((q) => Boolean(q.before) === Boolean(q.beforeId), "Use the full cursor");
exports.notificationPreferenceSchema = zod_1.z.strictObject({
    kind: exports.notificationKindSchema,
    muted: zod_1.z.boolean(),
});
exports.notificationPreferencesSchema = zod_1.z
    .array(exports.notificationPreferenceSchema)
    .length(5);
exports.notificationReadSchema = zod_1.z.strictObject({
    updated: zod_1.z.number().int().nonnegative(),
});
exports.notificationTargetSchema = zod_1.z.strictObject({
    href: zod_1.z
        .string()
        .regex(/^\/(reports|support)\/[a-f0-9-]{36}$/)
        .nullable(),
});
