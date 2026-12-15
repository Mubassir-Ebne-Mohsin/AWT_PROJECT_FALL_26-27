"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calm = void 0;
const calm = () => {
    const h = new Array(24).fill(0);
    return {
        snapshotKey: "0".repeat(64),
        heatmap: {
            windowDays: 28,
            windowStart: "2026-10-08T10:00:00.000Z",
            windowEnd: "2026-11-05T10:00:00.000Z",
            designsCreated: 0,
            runsCreated: 0,
            total: 0,
            cells: Array(168).fill(0),
        },
        generatedAt: "2026-11-05T10:00:00.000Z",
        windowHours: 24,
        seriesStart: "2026-11-04T11:00:00.000Z",
        totals: {
            users: 1,
            suspendedUsers: 0,
            designs: 0,
            archivedDesigns: 0,
            runs: 0,
            shares: 0,
            openShares: 0,
            notes: 0,
        },
        activeNow: 0,
        last24h: {
            signups: 0,
            designsCreated: 0,
            runsCompleted: 0,
            runsFailed: 0,
            aiCalls: 0,
        },
        series: {
            signups: h,
            designsCreated: h,
            runsCompleted: h,
            runsFailed: h,
            aiCalls: h,
        },
        roles: { user: 1, instructor: 0, reviewer: 0, admin: 1, support: 0 },
        support: {
            total: 0,
            unresolved: 0,
            responded: 0,
            medianFirstResponseMs: null,
            byCategory: {
                bug: 0,
                wrong_result: 0,
                account: 0,
                performance: 0,
                idea: 0,
                other: 0,
            },
            byStatus: { open: 0, in_progress: 0, waiting: 0, resolved: 0 },
        },
        runs: {
            byVerdict: { pass: 0, strained: 0, fail: 0, unknown: 0 },
            queue: { pending: 0, oldestPendingSeconds: null },
            bottlenecks: {
                client: 0,
                cdn: 0,
                lb: 0,
                gateway: 0,
                app: 0,
                worker: 0,
                cache: 0,
                db: 0,
                replica: 0,
                queue: 0,
                storage: 0,
                external: 0,
            },
        },
        ai: {
            byTask: { describe: 0, whatif: 0, fixes: 0 },
            completed: 0,
            failed: 0,
            byOutcome: {
                completed: 0,
                rate_limited: 0,
                invalid_output: 0,
                unavailable: 0,
                cancelled: 0,
                other: 0,
            },
            tokens24h: 0,
            latencyMs: { p50: null, p95: null },
            usage: { lastMinute: 0, today: 0, limitPerMinute: 30, limitPerDay: 1000 },
        },
        funnel: { registered: 1, createdDesign: 0, ranDesign: 0, sharedDesign: 0 },
        system: {
            database: { ok: true, latencyMs: 2 },
            cache: { ok: true },
            uptimeSeconds: 10,
        },
        alerts: [],
    };
};
exports.calm = calm;
