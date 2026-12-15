"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runListQuerySchema = exports.runSummarySchema = exports.restoreVersionRequestSchema = void 0;
const zod_1 = require("zod");
exports.restoreVersionRequestSchema = zod_1.z.strictObject({
    expectedRevision: zod_1.z.number().int().positive(),
});
exports.runSummarySchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    kind: zod_1.z.enum(["simulation", "limits"]),
    status: zod_1.z.enum(["pending", "completed", "failed"]),
    designRevision: zod_1.z.number().int().positive(),
    createdAt: zod_1.z.iso.datetime(),
    verdict: zod_1.z.enum(["pass", "strained", "fail"]).nullable(),
    p95: zod_1.z.number().nonnegative().nullable(),
});
exports.runListQuerySchema = zod_1.z.strictObject({
    limit: zod_1.z.coerce.number().int().min(1).max(50).default(20),
    before: zod_1.z.iso.datetime().optional(),
});
