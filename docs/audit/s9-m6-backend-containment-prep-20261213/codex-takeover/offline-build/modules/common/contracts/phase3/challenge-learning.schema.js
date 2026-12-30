"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.challengeRulesSchema = exports.challengeLearningSchema = exports.exerciseProfileSchema = void 0;
const zod_1 = require("zod");
const graph_schema_1 = require("../phase2/graph.schema");
const text = (max) => zod_1.z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !s.includes("\u0000"), "No null characters");
exports.exerciseProfileSchema = zod_1.z.enum([
    "scale-app",
    "add-cache",
    "read-replicas",
    "edge-cache",
    "co-locate",
    "media-edge",
]);
exports.challengeLearningSchema = zod_1.z.strictObject({
    category: zod_1.z.enum([
        "Scaling",
        "Caching",
        "Data",
        "Regions",
        "Media",
        "Routing",
    ]),
    difficulty: zod_1.z.enum(["beginner", "intermediate", "advanced"]),
    estimatedMinutes: zod_1.z.number().int().min(5).max(180),
    objective: text(240),
    brief: text(2000),
    topics: zod_1.z
        .array(zod_1.z
        .string()
        .regex(/^[a-z][a-z0-9-]*$/)
        .max(50))
        .min(1)
        .max(6),
    hints: zod_1.z.tuple([text(400), text(400), text(400)]),
    sequence: zod_1.z.number().int().min(0).max(999).default(100),
});
const editable = zod_1.z.discriminatedUnion("property", [
    zod_1.z
        .strictObject({
        nodeId: graph_schema_1.localId,
        property: zod_1.z.literal("replicas"),
        min: zod_1.z.number().int().min(1),
        max: zod_1.z.number().int().max(200),
    })
        .refine((x) => x.min <= x.max),
    zod_1.z.strictObject({
        nodeId: graph_schema_1.localId,
        property: zod_1.z.literal("region"),
        choices: zod_1.z.array(graph_schema_1.region).min(1).max(3),
    }),
]);
exports.challengeRulesSchema = zod_1.z.strictObject({
    version: zod_1.z.literal(1),
    profile: exports.exerciseProfileSchema,
    editable: zod_1.z.array(editable).max(50),
    additions: zod_1.z
        .array(zod_1.z.strictObject({
        type: zod_1.z.enum(["cache", "cdn", "replica"]),
        maxNodes: zod_1.z.number().int().min(1).max(4),
        maxHitRatio: zod_1.z.number().min(0).max(0.95).optional(),
    }))
        .max(3),
    replicaCaps: zod_1.z.partialRecord(graph_schema_1.componentType, zod_1.z.number().int().min(1).max(200)),
});
