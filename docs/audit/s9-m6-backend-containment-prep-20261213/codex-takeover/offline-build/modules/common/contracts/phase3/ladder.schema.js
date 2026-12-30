"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ladderSchema = exports.ladderRungSchema = exports.ladderRequestSchema = void 0;
const zod_1 = require("zod");
const fixes_schema_1 = require("./fixes.schema");
exports.ladderRequestSchema = zod_1.z.strictObject({
    expectedRevision: zod_1.z.number().int().positive(),
    runId: zod_1.z.uuid(),
});
const limiterSchema = zod_1.z.strictObject({ id: zod_1.z.string(), label: zod_1.z.string(), type: zod_1.z.string() }).nullable();
exports.ladderRungSchema = zod_1.z.strictObject({
    multiplier: zod_1.z.number().positive(),
    rps: zod_1.z.number().nonnegative(),
    status: zod_1.z.enum(["OK", "TOO_LARGE", "UNAVAILABLE"]),
    measure: fixes_schema_1.fixMeasureSchema.nullable(),
    limiter: limiterSchema,
});
exports.ladderSchema = zod_1.z.strictObject({
    designId: zod_1.z.uuid(),
    runId: zod_1.z.uuid(),
    revision: zod_1.z.number().int().positive(),
    rungs: zod_1.z.array(exports.ladderRungSchema).min(1).max(6),
});
