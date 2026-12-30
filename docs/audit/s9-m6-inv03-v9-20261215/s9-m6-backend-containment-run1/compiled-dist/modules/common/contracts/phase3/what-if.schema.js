"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.whatIfSchema = exports.whatIfRequestSchema = exports.whatIfChangeSchema = exports.WHATIF_READ_SHARES = exports.WHATIF_BOUNDS = void 0;
const zod_1 = require("zod");
const fixes_schema_1 = require("./fixes.schema");
exports.WHATIF_BOUNDS = { multiply: { min: 0.1, max: 20 }, set: { min: 1, max: 10_000_000 } };
exports.WHATIF_READ_SHARES = { mostly_reads: 0.9, balanced: 0.5, mostly_writes: 0.1 };
exports.whatIfChangeSchema = zod_1.z.strictObject({
    trafficMode: zod_1.z.enum(["keep", "multiply", "set"]),
    value: zod_1.z.number().finite(),
    shape: zod_1.z.enum(["keep", "steady", "ramp", "spike"]),
    readShare: zod_1.z.enum(["keep", "mostly_reads", "balanced", "mostly_writes"]),
});
exports.whatIfRequestSchema = zod_1.z.strictObject({
    expectedRevision: zod_1.z.number().int().positive(),
    runId: zod_1.z.uuid(),
    change: exports.whatIfChangeSchema,
});
const limiterSchema = zod_1.z.strictObject({ id: zod_1.z.string(), label: zod_1.z.string(), type: zod_1.z.string() }).nullable();
const sideSchema = zod_1.z.strictObject({
    rps: zod_1.z.number().nonnegative(),
    shape: zod_1.z.enum(["steady", "ramp", "spike"]),
    readRatio: zod_1.z.number().min(0).max(1),
    status: zod_1.z.enum(["OK", "TOO_LARGE", "UNAVAILABLE"]),
    measure: fixes_schema_1.fixMeasureSchema.nullable(),
    limiter: limiterSchema,
});
exports.whatIfSchema = zod_1.z.strictObject({
    designId: zod_1.z.uuid(),
    runId: zod_1.z.uuid(),
    revision: zod_1.z.number().int().positive(),
    change: exports.whatIfChangeSchema,
    before: sideSchema,
    after: sideSchema,
});
