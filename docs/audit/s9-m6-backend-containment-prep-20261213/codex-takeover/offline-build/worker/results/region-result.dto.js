"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RegionResultViewDto = exports.regionResultViewSchema = exports.recordedSummarySchema = void 0;
const nestjs_zod_1 = require("nestjs-zod");
const zod_1 = require("zod");
const count = zod_1.z.number().int().nonnegative(), ms = zod_1.z.number().finite().nonnegative().nullable();
const histogram = zod_1.z
    .strictObject({
    format: zod_1.z.literal("hdr-v2-base64"),
    unit: zod_1.z.literal("ms"),
    encodedTickToMs: zod_1.z.literal(0.001),
    lowestDiscernibleValue: zod_1.z.literal(1),
    highestTrackableValue: zod_1.z.literal(60000000),
    significantDigits: zod_1.z.literal(3),
    count: count.positive(),
    data: zod_1.z.string().max(180000),
})
    .nullable();
const failuresV1 = zod_1.z.strictObject({
    QUEUE_FULL: count,
    RATE_LIMITED: count,
    DEADLINE: count,
    UNAVAILABLE: count,
});
const failuresV2 = zod_1.z.strictObject({
    QUEUE_FULL: count,
    RATE_LIMITED: count,
    DEADLINE: count,
    UNAVAILABLE: count,
    POOL_QUEUE_FULL: count,
    POOL_TIMEOUT: count,
    CIRCUIT_OPEN: count,
});
exports.recordedSummarySchema = zod_1.z.strictObject({
    offeredRequests: count,
    successfulRequests: count,
    failedRequests: count,
    unresolvedRequests: count,
    attempts: count,
    errorRateRatio: zod_1.z.number().min(0).max(1).nullable(),
    failures: zod_1.z.union([failuresV1, failuresV2]),
    latency: zod_1.z.strictObject({
        count,
        meanMs: ms,
        p50Ms: ms,
        p95Ms: ms,
        p99Ms: ms,
    }),
    verdict: zod_1.z.enum(["pass", "fail", "indeterminate"]),
});
const row = zod_1.z.record(zod_1.z.string(), zod_1.z.unknown());
exports.regionResultViewSchema = zod_1.z.strictObject({
    runId: zod_1.z.uuid(),
    experimentRevision: count.positive(),
    currentRevision: count.positive(),
    isCurrentRevision: zod_1.z.boolean(),
    inputHash: zod_1.z.string().regex(/^[a-f0-9]{64}$/),
    engineVersion: zod_1.z.string(),
    wireVersion: zod_1.z.enum([
        "native-v1",
        "region-lab-result-v2",
        "region-lab-result-v3",
    ]),
    calibration: zod_1.z.literal("uncalibrated"),
    scenario: zod_1.z.enum(["baseline", "outage"]),
    repetition: count.max(4),
    seed: count,
    summary: exports.recordedSummarySchema,
    provenance: zod_1.z.array(zod_1.z.strictObject({
        id: zod_1.z.string(),
        version: count.positive(),
        origin: zod_1.z.enum(["custom", "reference", "measured"]),
        provenance: zod_1.z.string(),
    })),
    targets: zod_1.z.unknown(),
    phases: zod_1.z.array(row),
    links: zod_1.z.array(row),
    reroutedRoots: count.nullable(),
    warnings: zod_1.z.array(zod_1.z.string()),
    limitations: zod_1.z.array(zod_1.z.string()),
    distribution: histogram,
    distributionPlot: zod_1.z
        .array(zod_1.z.strictObject({
        fromMs: zod_1.z.number().nonnegative(),
        toMs: zod_1.z.number().nonnegative(),
        count,
    }))
        .max(24),
    distributionStatus: zod_1.z.enum(["captured", "unavailable_for_legacy_run"]),
    timelineAccounting: zod_1.z.string(),
    items: zod_1.z.array(row).max(120),
    nextCursor: zod_1.z.string().nullable(),
    extensions: zod_1.z
        .strictObject({
        connectionPools: zod_1.z.array(row).max(4),
        circuitBreakers: zod_1.z.array(row).max(16).optional(),
        retryBudgets: zod_1.z.array(row).max(8).optional(),
        autoscaleControllers: zod_1.z.array(row).max(8).optional(),
        dnsFailover: row.nullable().optional(),
    })
        .optional(),
});
class RegionResultViewDto extends (0, nestjs_zod_1.createZodDto)(exports.regionResultViewSchema) {
}
exports.RegionResultViewDto = RegionResultViewDto;
