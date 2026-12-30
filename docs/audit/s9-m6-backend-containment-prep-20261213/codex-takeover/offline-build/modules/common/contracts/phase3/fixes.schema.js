"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fixesSchema = exports.fixesRequestSchema = exports.fixFilterSchema = exports.fixSuggestionSchema = exports.fixMeasureSchema = void 0;
const zod_1 = require("zod");
const graph_schema_1 = require("../phase2/graph.schema");
exports.fixMeasureSchema = zod_1.z.strictObject({
    verdict: zod_1.z.enum(["pass", "strained", "fail"]),
    p95: zod_1.z.number().nonnegative(),
    errorRate: zod_1.z.number().min(0).max(1),
    maxRho: zod_1.z.number().nonnegative(),
});
exports.fixSuggestionSchema = zod_1.z.strictObject({
    id: zod_1.z.string().min(1).max(80),
    kind: zod_1.z.enum(["replicas", "capacity", "cache", "readReplica"]),
    title: zod_1.z.string().min(1).max(200),
    detail: zod_1.z.string().min(1).max(300),
    assumption: zod_1.z.string().max(200).nullable(),
    after: exports.fixMeasureSchema,
    graph: graph_schema_1.graphSchema,
});
exports.fixFilterSchema = zod_1.z.strictObject({
    exclude: zod_1.z.array(zod_1.z.enum(["replicas", "capacity", "cache", "readReplica"])).max(4),
    preference: zod_1.z.enum(["default", "simplest", "lowest_latency", "fewest_errors"]),
});
exports.fixesRequestSchema = zod_1.z.strictObject({
    expectedRevision: zod_1.z.number().int().positive(),
    runId: zod_1.z.uuid(),
    filter: exports.fixFilterSchema.optional(),
});
exports.fixesSchema = zod_1.z.strictObject({
    designId: zod_1.z.uuid(),
    runId: zod_1.z.uuid(),
    revision: zod_1.z.number().int().positive(),
    status: zod_1.z.enum(["SUGGESTIONS", "NOTHING_TO_FIX", "NO_IMPROVEMENT_FOUND", "INCOMPLETE", "ALL_EXCLUDED"]),
    filter: exports.fixFilterSchema,
    baseline: exports.fixMeasureSchema,
    limiter: zod_1.z.strictObject({ id: zod_1.z.string(), label: zod_1.z.string(), type: zod_1.z.string() }).nullable(),
    suggestions: zod_1.z.array(exports.fixSuggestionSchema).max(3),
    tried: zod_1.z.number().int().nonnegative(),
    skipped: zod_1.z.number().int().nonnegative(),
});
