"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.aiReadinessSchema = exports.aiEvidenceSchema = exports.aiFactsSchema = exports.aiAcceptedSchema = exports.aiJobSchema = exports.aiUsageSchema = exports.aiProviderSchema = exports.aiFailureSchema = exports.aiResultSchema = exports.aiClaimSchema = exports.AI_CLAIMS = exports.aiRequestSchema = exports.LEGACY_AI_PROMPT_VERSION = exports.AI_PROMPT_VERSION = exports.AI_SCHEMA_VERSION = exports.versionListQuerySchema = exports.designVersionSchema = void 0;
const zod_1 = require("zod");
var version_schema_1 = require("./version.schema");
Object.defineProperty(exports, "designVersionSchema", { enumerable: true, get: function () { return version_schema_1.designVersionSchema; } });
Object.defineProperty(exports, "versionListQuerySchema", { enumerable: true, get: function () { return version_schema_1.versionListQuerySchema; } });
exports.AI_SCHEMA_VERSION = "m12-explanation-v1";
exports.AI_PROMPT_VERSION = "m12-explain-v1";
exports.LEGACY_AI_PROMPT_VERSION = "m11-foundation-v1";
exports.aiRequestSchema = zod_1.z.strictObject({
    requestId: zod_1.z.uuid(),
    designId: zod_1.z.uuid(),
    expectedRevision: zod_1.z.number().int().positive(),
    runId: zod_1.z.uuid(),
});
exports.AI_CLAIMS = [
    "latency_within_target",
    "latency_above_target",
    "errors_within_budget",
    "errors_above_budget",
    "bottleneck_identified",
    "no_bottleneck_identified",
];
exports.aiClaimSchema = zod_1.z.enum(exports.AI_CLAIMS);
exports.aiResultSchema = zod_1.z.strictObject({
    summary: zod_1.z.string().trim().min(1).max(500),
    evidenceIds: zod_1.z.array(zod_1.z.string().min(1).max(64)).min(1).max(3),
    claims: zod_1.z.array(exports.aiClaimSchema).min(1).max(3).optional(),
});
exports.aiFailureSchema = zod_1.z.strictObject({
    reason: zod_1.z.enum([
        "INTERRUPTED",
        "CANCELLED",
        "DEADLINE",
        "MEMORY_PRESSURE",
        "PROVIDER_UNAVAILABLE",
        "INVALID_OUTPUT",
        "MODEL_CHANGED",
        "PROVIDER_RATE_LIMITED",
    ]),
    message: zod_1.z.string().max(200),
});
exports.aiProviderSchema = zod_1.z.enum(["ollama", "groq"]);
exports.aiUsageSchema = zod_1.z.strictObject({
    promptTokens: zod_1.z.number().int().nonnegative(),
    completionTokens: zod_1.z.number().int().nonnegative(),
    totalTokens: zod_1.z.number().int().nonnegative(),
});
exports.aiJobSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    designId: zod_1.z.uuid(),
    requestId: zod_1.z.uuid(),
    designRevision: zod_1.z.number().int().positive(),
    versionId: zod_1.z.uuid(),
    runId: zod_1.z.uuid(),
    fingerprint: zod_1.z.string().regex(/^[a-f0-9]{64}$/),
    model: zod_1.z.string(),
    modelDigest: zod_1.z.string(),
    promptVersion: zod_1.z.string(),
    schemaVersion: zod_1.z.string(),
    status: zod_1.z.enum([
        "pending",
        "completed",
        "failed",
        "cancelled",
        "interrupted",
    ]),
    createdAt: zod_1.z.iso.datetime(),
    completedAt: zod_1.z.iso.datetime().nullable(),
    expiresAt: zod_1.z.iso.datetime(),
    result: exports.aiResultSchema.nullable(),
    failure: exports.aiFailureSchema.nullable(),
    experimental: zod_1.z.literal(true),
    provider: exports.aiProviderSchema.optional(),
    returnedModel: zod_1.z.string().nullable().optional(),
    usage: exports.aiUsageSchema.nullable().optional(),
    latencyMs: zod_1.z.number().int().nonnegative().nullable().optional(),
});
exports.aiAcceptedSchema = zod_1.z.strictObject({
    job: exports.aiJobSchema,
    statusUrl: zod_1.z.string(),
});
exports.aiFactsSchema = zod_1.z.strictObject({
    verdict: zod_1.z.enum(["pass", "strained", "fail"]),
    p95Ms: zod_1.z.number().nonnegative(),
    p95TargetMs: zod_1.z.number().positive(),
    errorRateFraction: zod_1.z.number().min(0).max(1),
    errorBudgetFraction: zod_1.z.number().min(0).max(1),
    bottleneck: zod_1.z
        .strictObject({
        id: zod_1.z.string().min(1).max(64),
        label: zod_1.z.string().min(1).max(40),
        utilizationFraction: zod_1.z.number().nonnegative(),
    })
        .nullable(),
});
exports.aiEvidenceSchema = zod_1.z.strictObject({
    jobId: zod_1.z.uuid(),
    designId: zod_1.z.uuid(),
    runId: zod_1.z.uuid(),
    designRevision: zod_1.z.number().int().positive(),
    fingerprint: zod_1.z.string().regex(/^[a-f0-9]{64}$/),
    engineVersion: zod_1.z.string(),
    structured: zod_1.z.boolean(),
    facts: exports.aiFactsSchema.nullable(),
    evidenceIds: zod_1.z.array(zod_1.z.string().min(1).max(64)).max(8),
    statements: zod_1.z.array(zod_1.z.string().max(240)).max(3),
    limitations: zod_1.z.array(zod_1.z.string().max(200)).max(4),
});
exports.aiReadinessSchema = zod_1.z.strictObject({
    enabled: zod_1.z.boolean(),
    ready: zod_1.z.boolean(),
    model: zod_1.z.string(),
    provider: exports.aiProviderSchema,
    retryAfterSeconds: zod_1.z.number().int().positive().optional(),
    reason: zod_1.z.enum([
        "DISABLED",
        "AVAILABLE",
        "BUSY",
        "MODEL_MISSING",
        "PROVIDER_UNAVAILABLE",
        "MEMORY_PRESSURE",
        "INSTANCE_BUSY",
        "QUOTA_EXHAUSTED",
    ]),
});
