"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.supportAgentsSchema = exports.supportAgentSchema = exports.inboxPageSchema = exports.inboxDetailSchema = exports.inboxMessageSchema = exports.inboxItemSchema = exports.reportListSchema = exports.reportDetailSchema = exports.reportMessageSchema = exports.reportSummarySchema = exports.inboxQuerySchema = exports.ticketUpdateSchema = exports.supportMessageRequestSchema = exports.messageRequestSchema = exports.createReportSchema = exports.reportContextSchema = exports.prioritySchema = exports.statusSchema = exports.categorySchema = exports.MESSAGES_PER_HOUR = exports.REPORTS_PER_DAY = exports.REPORTS_PER_HOUR = exports.REOPEN_DAYS = exports.MESSAGE_MAX = exports.EXPECTED_MAX = exports.BODY_MAX = exports.BODY_MIN = exports.TITLE_MIN = exports.TITLE_MAX = exports.SUPPORT_PRIORITIES = exports.SUPPORT_STATUSES = exports.SUPPORT_CATEGORIES = void 0;
const zod_1 = require("zod");
const support_extras_schema_1 = require("./support-extras.schema");
exports.SUPPORT_CATEGORIES = ["bug", "wrong_result", "account", "performance", "idea", "other"];
exports.SUPPORT_STATUSES = ["open", "in_progress", "waiting", "resolved"];
exports.SUPPORT_PRIORITIES = ["low", "normal", "high", "urgent"];
exports.TITLE_MAX = 120;
exports.TITLE_MIN = 3;
exports.BODY_MIN = 10;
exports.BODY_MAX = 4000;
exports.EXPECTED_MAX = 2000;
exports.MESSAGE_MAX = 4000;
exports.REOPEN_DAYS = 14;
exports.REPORTS_PER_HOUR = 5;
exports.REPORTS_PER_DAY = 20;
exports.MESSAGES_PER_HOUR = 30;
exports.categorySchema = zod_1.z.enum(exports.SUPPORT_CATEGORIES);
exports.statusSchema = zod_1.z.enum(exports.SUPPORT_STATUSES);
exports.prioritySchema = zod_1.z.enum(exports.SUPPORT_PRIORITIES);
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const noControl = (value) => !CONTROL.test(value);
const plain = (min, max) => zod_1.z.string().trim().min(min).max(max).refine(noControl, "Control characters are not allowed");
exports.reportContextSchema = zod_1.z.strictObject({
    page: zod_1.z
        .string()
        .max(200)
        .regex(/^\/[^?#\s]*$/, "A page path only, with no query string or fragment")
        .refine(noControl)
        .optional(),
    app: zod_1.z
        .string()
        .max(40)
        .regex(/^[A-Za-z0-9._+-]+$/)
        .optional(),
    browser: zod_1.z.string().trim().min(1).max(200).refine(noControl).optional(),
    screen: zod_1.z.strictObject({ width: zod_1.z.number().int().min(1).max(20000), height: zod_1.z.number().int().min(1).max(20000) }).optional(),
    at: zod_1.z.iso.datetime().optional(),
    errorId: zod_1.z
        .string()
        .max(64)
        .regex(/^[A-Za-z0-9-]+$/)
        .optional(),
});
exports.createReportSchema = zod_1.z.strictObject({
    category: exports.categorySchema,
    title: plain(exports.TITLE_MIN, exports.TITLE_MAX),
    body: plain(exports.BODY_MIN, exports.BODY_MAX),
    expected: plain(1, exports.EXPECTED_MAX).optional(),
    context: exports.reportContextSchema.default({}),
    confirmDuplicate: zod_1.z.boolean().optional(),
});
exports.messageRequestSchema = zod_1.z.strictObject({ body: plain(1, exports.MESSAGE_MAX) });
exports.supportMessageRequestSchema = zod_1.z.strictObject({ body: plain(1, exports.MESSAGE_MAX), internal: zod_1.z.boolean().default(false) });
exports.ticketUpdateSchema = zod_1.z
    .strictObject({ status: exports.statusSchema.optional(), priority: exports.prioritySchema.optional(), assigneeId: zod_1.z.uuid().nullable().optional() })
    .refine((v) => Object.keys(v).length > 0, "Nothing to change");
const flag = zod_1.z.enum(["true"]).transform(() => true);
exports.inboxQuerySchema = zod_1.z
    .strictObject({
    status: exports.statusSchema.optional(),
    category: exports.categorySchema.optional(),
    priority: exports.prioritySchema.optional(),
    assignee: zod_1.z.union([zod_1.z.enum(["me", "none"]), zod_1.z.uuid()]).optional(),
    q: zod_1.z.string().trim().min(1).max(100).optional(),
    unread: flag.optional(),
    limit: zod_1.z.coerce.number().int().min(1).max(50).default(25),
    before: zod_1.z.iso.datetime().optional(),
    beforeId: zod_1.z.uuid().optional(),
})
    .refine((q) => q.beforeId === undefined || q.before !== undefined, "beforeId needs before");
const code = zod_1.z.string().regex(/^SF-\d{4,}$/);
exports.reportSummarySchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    ref: zod_1.z.number().int().min(1001),
    code,
    category: exports.categorySchema,
    title: zod_1.z.string(),
    status: exports.statusSchema,
    priority: exports.prioritySchema,
    createdAt: zod_1.z.iso.datetime(),
    updatedAt: zod_1.z.iso.datetime(),
    resolvedAt: zod_1.z.iso.datetime().nullable(),
    mergedInto: support_extras_schema_1.mergeLinkSchema.nullable().optional(),
});
exports.reportMessageSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    from: zod_1.z.enum(["you", "support"]),
    body: zod_1.z.string(),
    at: zod_1.z.iso.datetime(),
});
exports.reportDetailSchema = exports.reportSummarySchema.extend({
    body: zod_1.z.string(),
    expected: zod_1.z.string().nullable(),
    context: exports.reportContextSchema,
    messages: zod_1.z.array(exports.reportMessageSchema),
    reopenUntil: zod_1.z.iso.datetime().nullable(),
});
exports.reportListSchema = zod_1.z.array(exports.reportSummarySchema).max(100);
exports.inboxItemSchema = exports.reportSummarySchema.extend({
    authorName: zod_1.z.string().nullable(),
    assigneeId: zod_1.z.uuid().nullable(),
    assigneeName: zod_1.z.string().nullable(),
    unread: zod_1.z.boolean(),
});
exports.inboxMessageSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    kind: zod_1.z.enum(["user", "support", "note"]),
    authorName: zod_1.z.string().nullable(),
    body: zod_1.z.string(),
    at: zod_1.z.iso.datetime(),
});
exports.inboxDetailSchema = exports.inboxItemSchema.extend({
    duplicates: zod_1.z.array(support_extras_schema_1.mergeLinkSchema).optional(),
    body: zod_1.z.string(),
    expected: zod_1.z.string().nullable(),
    context: exports.reportContextSchema,
    messages: zod_1.z.array(exports.inboxMessageSchema),
});
exports.inboxPageSchema = zod_1.z.strictObject({ items: zod_1.z.array(exports.inboxItemSchema).max(50), next: zod_1.z.strictObject({ at: zod_1.z.iso.datetime(), id: zod_1.z.uuid() }).nullable() });
exports.supportAgentSchema = zod_1.z.strictObject({ id: zod_1.z.uuid(), displayName: zod_1.z.string() });
exports.supportAgentsSchema = zod_1.z.array(exports.supportAgentSchema).max(200);
