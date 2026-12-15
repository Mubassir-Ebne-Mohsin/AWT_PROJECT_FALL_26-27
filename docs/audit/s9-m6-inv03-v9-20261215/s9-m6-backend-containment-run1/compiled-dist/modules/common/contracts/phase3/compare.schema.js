"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.comparisonSchema = exports.compareSideSchema = exports.compareMetricsSchema = exports.comparabilityReasonSchema = exports.compareQuerySchema = void 0;
const zod_1 = require("zod");
const revision = zod_1.z.number().int().positive();
exports.compareQuerySchema = zod_1.z
    .strictObject({
    a: zod_1.z.coerce.number().int().positive(),
    b: zod_1.z.coerce.number().int().positive(),
    runA: zod_1.z.uuid().optional(),
    runB: zod_1.z.uuid().optional(),
})
    .refine((q) => q.a !== q.b, "Choose two different versions");
exports.comparabilityReasonSchema = zod_1.z.enum([
    "RUN_MISSING_A",
    "RUN_MISSING_B",
    "RUN_NOT_FOR_VERSION_A",
    "RUN_NOT_FOR_VERSION_B",
    "RUN_NOT_COMPLETED_A",
    "RUN_NOT_COMPLETED_B",
    "RUN_NOT_SIMULATION_A",
    "RUN_NOT_SIMULATION_B",
    "TRAFFIC_DIFFERS",
    "ENGINE_DIFFERS",
]);
exports.compareMetricsSchema = zod_1.z.strictObject({
    verdict: zod_1.z.enum(["pass", "strained", "fail"]),
    p50: zod_1.z.number().nonnegative(),
    p95: zod_1.z.number().nonnegative(),
    p99: zod_1.z.number().nonnegative(),
    errorRate: zod_1.z.number().min(0).max(1),
    throughput: zod_1.z.number().nonnegative(),
    p95Target: zod_1.z.number().positive(),
    errorBudget: zod_1.z.number().min(0).max(1),
    bottleneckLabel: zod_1.z.string().nullable(),
});
exports.compareSideSchema = zod_1.z.strictObject({
    revision,
    run: zod_1.z
        .strictObject({
        id: zod_1.z.uuid(),
        kind: zod_1.z.enum(["simulation", "limits"]),
        status: zod_1.z.enum(["pending", "completed", "failed"]),
        designRevision: revision,
        engineVersion: zod_1.z.string(),
        createdAt: zod_1.z.iso.datetime(),
        metrics: exports.compareMetricsSchema.nullable(),
    })
        .nullable(),
});
exports.comparisonSchema = zod_1.z.strictObject({
    designId: zod_1.z.uuid(),
    a: exports.compareSideSchema,
    b: exports.compareSideSchema,
    comparable: zod_1.z.boolean(),
    reasons: zod_1.z.array(exports.comparabilityReasonSchema).max(10),
    deltas: zod_1.z
        .strictObject({
        p50: zod_1.z.number(),
        p95: zod_1.z.number(),
        p99: zod_1.z.number(),
        errorRate: zod_1.z.number(),
        throughput: zod_1.z.number(),
    })
        .nullable(),
});
