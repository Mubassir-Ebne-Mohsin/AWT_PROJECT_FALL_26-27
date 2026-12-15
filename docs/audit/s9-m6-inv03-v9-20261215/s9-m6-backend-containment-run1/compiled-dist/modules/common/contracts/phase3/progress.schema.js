"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.progressDaySchema = exports.progressActivitySchema = exports.activityDaySchema = exports.activityEventSchema = exports.activityDateSchema = void 0;
const zod_1 = require("zod");
exports.activityDateSchema = zod_1.z.iso.date();
exports.activityEventSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(), kind: zod_1.z.enum(["simulation", "limits", "challenge"]),
    at: zod_1.z.iso.datetime(), label: zod_1.z.string(), href: zod_1.z.string().startsWith("/"),
});
exports.activityDaySchema = zod_1.z.strictObject({
    date: exports.activityDateSchema, simulation: zod_1.z.number().int().nonnegative(),
    limits: zod_1.z.number().int().nonnegative(), challenge: zod_1.z.number().int().nonnegative(),
});
exports.progressActivitySchema = zod_1.z.strictObject({
    windowStart: zod_1.z.iso.datetime(), windowEnd: zod_1.z.iso.datetime(), timeZone: zod_1.z.literal("UTC"),
    days: zod_1.z.array(exports.activityDaySchema).max(365),
    designsTested: zod_1.z.number().int().nonnegative(), recent: zod_1.z.array(exports.activityEventSchema).max(12),
});
exports.progressDaySchema = zod_1.z.strictObject({
    date: exports.activityDateSchema, events: zod_1.z.array(exports.activityEventSchema).max(100), hasMore: zod_1.z.boolean(),
});
