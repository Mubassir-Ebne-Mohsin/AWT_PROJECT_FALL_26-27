"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reviewViewSchema = exports.reviewItemSchema = exports.reviewCommentSchema = exports.editCommentRequestSchema = exports.ownerReplyRequestSchema = exports.createCommentRequestSchema = exports.REVIEW_COMMENT_MAX = exports.REVIEW_COMMENT_MAX_CHARS = exports.reviewGrantSchema = exports.createReviewRequestSchema = exports.reviewStatusSchema = exports.REVIEW_MAX_ACTIVE = void 0;
const zod_1 = require("zod");
const share_schema_1 = require("./share.schema");
exports.REVIEW_MAX_ACTIVE = 10;
exports.reviewStatusSchema = zod_1.z.enum(["active", "revoked"]);
exports.createReviewRequestSchema = zod_1.z.strictObject({
    email: zod_1.z.string().trim().min(3).max(254),
    revision: zod_1.z.number().int().positive().optional(),
    run: zod_1.z.uuid().optional(),
});
exports.reviewGrantSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    designId: zod_1.z.uuid(),
    reviewer: zod_1.z.strictObject({ displayName: zod_1.z.string(), email: zod_1.z.string() }),
    revision: zod_1.z.number().int().positive(),
    runId: zod_1.z.uuid().nullable(),
    createdAt: zod_1.z.iso.datetime(),
    revokedAt: zod_1.z.iso.datetime().nullable(),
    status: exports.reviewStatusSchema,
    commentCount: zod_1.z.number().int().nonnegative(),
});
exports.REVIEW_COMMENT_MAX_CHARS = 2000;
exports.REVIEW_COMMENT_MAX = 50;
const commentText = zod_1.z
    .string()
    .trim()
    .min(1)
    .max(exports.REVIEW_COMMENT_MAX_CHARS)
    .refine((t) => !t.includes("\u0000"), "Text cannot contain a null character");
exports.createCommentRequestSchema = zod_1.z.strictObject({ text: commentText });
exports.ownerReplyRequestSchema = zod_1.z.strictObject({ text: commentText, parentId: zod_1.z.uuid() });
exports.editCommentRequestSchema = zod_1.z.strictObject({ text: commentText });
exports.reviewCommentSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    parentId: zod_1.z.uuid().nullable(),
    author: zod_1.z.strictObject({ role: zod_1.z.enum(["owner", "reviewer"]), displayName: zod_1.z.string() }),
    text: zod_1.z.string().nullable(),
    removed: zod_1.z.boolean(),
    createdAt: zod_1.z.iso.datetime(),
    editedAt: zod_1.z.iso.datetime().nullable(),
});
exports.reviewItemSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    designName: zod_1.z.string(),
    ownerDisplayName: zod_1.z.string(),
    revision: zod_1.z.number().int().positive(),
    sharedAt: zod_1.z.iso.datetime(),
    verdict: zod_1.z.enum(["pass", "strained", "fail"]).nullable(),
});
exports.reviewViewSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    ownerDisplayName: zod_1.z.string(),
    sharedAt: zod_1.z.iso.datetime(),
    report: share_schema_1.sharedReportSchema,
});
