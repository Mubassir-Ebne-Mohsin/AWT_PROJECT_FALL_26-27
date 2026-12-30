"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.galleryUnpublishedSchema = exports.galleryRemixSchema = exports.galleryDetailSchema = exports.galleryListSchema = exports.galleryListItemSchema = exports.galleryPreviewSchema = exports.galleryPostSchema = exports.galleryQuerySchema = exports.galleryVerdictSchema = exports.publishRequestSchema = exports.GALLERY_MAX_PER_DAY = exports.GALLERY_MAX_ACTIVE = void 0;
const zod_1 = require("zod");
const username_schema_1 = require("../username.schema");
const graph_schema_1 = require("../phase2/graph.schema");
const api_schema_1 = require("../phase2/api.schema");
const share_schema_1 = require("./share.schema");
exports.GALLERY_MAX_ACTIVE = 25;
exports.GALLERY_MAX_PER_DAY = 5;
const plain = (max) => zod_1.z.string().trim().max(max).refine((v) => !/[<>]/.test(v), "Plain text only");
exports.publishRequestSchema = zod_1.z.strictObject({
    title: plain(100).min(1),
    description: plain(1000).default(""),
    revision: zod_1.z.number().int().positive().optional(),
    run: zod_1.z.uuid().optional(),
    allowRemix: zod_1.z.boolean().default(true),
    confirmOwnership: zod_1.z.literal(true),
});
exports.galleryVerdictSchema = zod_1.z.enum(["pass", "strained", "fail"]);
exports.galleryQuerySchema = zod_1.z.strictObject({
    q: zod_1.z.string().trim().max(100).optional(),
    verdict: exports.galleryVerdictSchema.optional(),
    tag: zod_1.z.string().trim().max(24).optional(),
    mine: zod_1.z.enum(["true", "false"]).optional(),
    bottleneck: zod_1.z.string().trim().min(1).max(24).optional(),
    like: zod_1.z
        .string()
        .trim()
        .max(300)
        .transform((v) => [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 12))
        .refine((v) => v.every((x) => x.length <= 24), "Component type too long")
        .optional(),
    page: zod_1.z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: zod_1.z.coerce.number().int().min(1).max(24).default(12),
});
exports.galleryPostSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    title: zod_1.z.string(),
    description: zod_1.z.string(),
    ownerName: zod_1.z.string(),
    ownerUsername: username_schema_1.usernameSchema.nullable().optional(),
    isMine: zod_1.z.boolean(),
    publishedAt: zod_1.z.iso.datetime(),
    revision: zod_1.z.number().int().positive(),
    verdict: exports.galleryVerdictSchema,
    p95: zod_1.z.number().nonnegative(),
    p95Target: zod_1.z.number().positive(),
    tags: zod_1.z.array(zod_1.z.string().max(24)).max(12),
    nodeCount: zod_1.z.number().int().nonnegative(),
    remixCount: zod_1.z.number().int().nonnegative(),
    allowRemix: zod_1.z.boolean(),
});
exports.galleryPreviewSchema = graph_schema_1.topologyPreviewSchema;
exports.galleryListItemSchema = exports.galleryPostSchema.extend({ preview: exports.galleryPreviewSchema.nullable() });
exports.galleryListSchema = zod_1.z.strictObject({
    items: zod_1.z.array(exports.galleryListItemSchema).max(24),
    total: zod_1.z.number().int().nonnegative(),
    page: zod_1.z.number().int().positive(),
    pageSize: zod_1.z.number().int().positive(),
});
exports.galleryDetailSchema = exports.galleryPostSchema.extend({ report: share_schema_1.sharedReportSchema });
exports.galleryRemixSchema = zod_1.z.strictObject({ design: api_schema_1.designSchema, remixCount: zod_1.z.number().int().nonnegative() });
exports.galleryUnpublishedSchema = zod_1.z.strictObject({ id: zod_1.z.uuid(), unpublishedAt: zod_1.z.iso.datetime() });
