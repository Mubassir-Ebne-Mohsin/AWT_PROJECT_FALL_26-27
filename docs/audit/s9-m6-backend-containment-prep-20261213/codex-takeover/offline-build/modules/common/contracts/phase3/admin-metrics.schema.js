"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.metricsExportSchema = exports.metricsExportQuerySchema = exports.adminMetricsSchema = exports.adminMetricsBodySchema = exports.activityHeatmapSchema = exports.ALERT_LEVELS = exports.ALERT_KEYS = exports.AI_TASKS = exports.RUN_VERDICTS = exports.AI_OUTCOMES = exports.METRIC_WINDOW_HOURS = void 0;
const zod_1 = require("zod");
const support_schema_1 = require("./support.schema");
const graph_schema_1 = require("../phase2/graph.schema");
exports.METRIC_WINDOW_HOURS = 24;
const count = zod_1.z.number().int().min(0);
const ms = zod_1.z.number().min(0);
const COMPONENT_TYPES = graph_schema_1.componentType.options;
const byComponent = zod_1.z.strictObject(Object.fromEntries(COMPONENT_TYPES.map((t) => [t, count])));
exports.AI_OUTCOMES = ["completed", "rate_limited", "invalid_output", "unavailable", "cancelled", "other"];
const bySupportCategory = zod_1.z.strictObject(Object.fromEntries(support_schema_1.SUPPORT_CATEGORIES.map((key) => [key, count])));
const bySupportStatus = zod_1.z.strictObject(Object.fromEntries(support_schema_1.SUPPORT_STATUSES.map((key) => [key, count])));
const hourly = zod_1.z.array(count).length(exports.METRIC_WINDOW_HOURS);
exports.RUN_VERDICTS = ["pass", "strained", "fail", "unknown"];
exports.AI_TASKS = ["describe", "whatif", "fixes"];
exports.ALERT_KEYS = ["queue_backlog", "run_failures_high", "ai_failures_high", "ai_quota_near", "database_slow", "cache_down"];
exports.ALERT_LEVELS = ["info", "warning", "critical"];
exports.activityHeatmapSchema = zod_1.z.strictObject({
    windowDays: zod_1.z.literal(28),
    windowStart: zod_1.z.iso.datetime(),
    windowEnd: zod_1.z.iso.datetime(),
    designsCreated: count,
    runsCreated: count,
    total: count,
    cells: zod_1.z.array(count).length(168),
});
exports.adminMetricsBodySchema = zod_1.z.strictObject({
    heatmap: exports.activityHeatmapSchema,
    generatedAt: zod_1.z.iso.datetime(),
    windowHours: zod_1.z.literal(exports.METRIC_WINDOW_HOURS),
    seriesStart: zod_1.z.iso.datetime(),
    totals: zod_1.z.strictObject({
        users: count,
        suspendedUsers: count,
        designs: count,
        archivedDesigns: count,
        runs: count,
        shares: count,
        openShares: count,
        notes: count,
    }),
    activeNow: count,
    last24h: zod_1.z.strictObject({
        signups: count,
        designsCreated: count,
        runsCompleted: count,
        runsFailed: count,
        aiCalls: count,
    }),
    series: zod_1.z.strictObject({
        signups: hourly,
        designsCreated: hourly,
        runsCompleted: hourly,
        runsFailed: hourly,
        aiCalls: hourly,
    }),
    roles: zod_1.z.strictObject({ user: count, instructor: count, reviewer: count, admin: count, support: count }),
    support: zod_1.z.strictObject({
        total: count,
        unresolved: count,
        responded: count,
        medianFirstResponseMs: ms.nullable(),
        byCategory: bySupportCategory,
        byStatus: bySupportStatus,
    }),
    runs: zod_1.z.strictObject({
        byVerdict: zod_1.z.strictObject({ pass: count, strained: count, fail: count, unknown: count }),
        queue: zod_1.z.strictObject({ pending: count, oldestPendingSeconds: count.nullable() }),
        bottlenecks: byComponent,
    }),
    ai: zod_1.z.strictObject({
        byTask: zod_1.z.strictObject({ describe: count, whatif: count, fixes: count }),
        completed: count,
        failed: count,
        byOutcome: zod_1.z.strictObject({ completed: count, rate_limited: count, invalid_output: count, unavailable: count, cancelled: count, other: count }),
        tokens24h: count,
        latencyMs: zod_1.z.strictObject({ p50: ms.nullable(), p95: ms.nullable() }),
        usage: zod_1.z.strictObject({ lastMinute: count, today: count, limitPerMinute: count, limitPerDay: count }),
    }),
    funnel: zod_1.z.strictObject({ registered: count, createdDesign: count, ranDesign: count, sharedDesign: count }),
    system: zod_1.z.strictObject({
        database: zod_1.z.strictObject({ ok: zod_1.z.boolean(), latencyMs: ms }),
        cache: zod_1.z.strictObject({ ok: zod_1.z.boolean() }),
        uptimeSeconds: count,
    }),
    alerts: zod_1.z.array(zod_1.z.strictObject({ key: zod_1.z.enum(exports.ALERT_KEYS), level: zod_1.z.enum(exports.ALERT_LEVELS) })).max(exports.ALERT_KEYS.length),
});
exports.adminMetricsSchema = exports.adminMetricsBodySchema.extend({ snapshotKey: zod_1.z.string().regex(/^[a-f0-9]{64}$/) });
exports.metricsExportQuerySchema = zod_1.z.strictObject({
    format: zod_1.z.enum(["csv", "json"]),
    snapshot: zod_1.z.string().regex(/^[a-f0-9]{64}$/),
    purpose: zod_1.z.enum(["download", "pdf"]).default("download"),
}).refine((q) => q.purpose !== "pdf" || q.format === "json", "PDF requires a JSON snapshot");
exports.metricsExportSchema = zod_1.z.strictObject({
    fileName: zod_1.z.string().regex(/^stressforge-metrics-[0-9TZ.\-]+\.(csv|json)$/),
    contentType: zod_1.z.enum(["application/json;charset=utf-8", "text/csv;charset=utf-8"]),
    content: zod_1.z.string(),
    snapshotKey: zod_1.z.string().regex(/^[a-f0-9]{64}$/),
});
