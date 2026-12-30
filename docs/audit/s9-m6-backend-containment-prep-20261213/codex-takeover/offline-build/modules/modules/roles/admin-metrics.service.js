"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminMetricsService = exports.METRICS_CACHE_MS = void 0;
exports.deriveAlerts = deriveAlerts;
const node_crypto_1 = require("node:crypto");
const app_exception_1 = require("../../common/errors/app.exception");
const admin_activity_1 = require("./admin-activity");
const admin_metrics_schema_1 = require("../../common/contracts/phase3/admin-metrics.schema");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const graph_schema_1 = require("../../common/contracts/phase2/graph.schema");
const admin_metrics_schema_2 = require("../../common/contracts/phase3/admin-metrics.schema");
const support_schema_1 = require("../../common/contracts/phase3/support.schema");
const ai_quota_1 = require("../ai/ai-quota");
const ai_settings_1 = require("../ai/ai.settings");
const redis_cache_service_1 = require("../../providers/cache/redis/redis-cache.service");
exports.METRICS_CACHE_MS = 3000;
const ACTIVE_WINDOW_MINUTES = 15;
const CACHE_PING_TIMEOUT_MS = 1000;
const SERIES_FROM = `date_trunc('hour', now()) - interval '${admin_metrics_schema_2.METRIC_WINDOW_HOURS - 1} hours'`;
let AdminMetricsService = class AdminMetricsService {
    db;
    redis;
    retained = new Map();
    cached = null;
    inflight = null;
    constructor(db, redis) {
        this.db = db;
        this.redis = redis;
    }
    snapshot(now = Date.now) {
        if (this.cached && now() - this.cached.at < exports.METRICS_CACHE_MS)
            return Promise.resolve(this.cached.value);
        if (!this.inflight) {
            this.inflight = this.read()
                .then((body) => {
                const parsed = admin_metrics_schema_1.adminMetricsBodySchema.parse(body);
                const snapshotKey = (0, node_crypto_1.createHash)("sha256").update(JSON.stringify(parsed)).digest("hex");
                const value = admin_metrics_schema_2.adminMetricsSchema.parse({ ...parsed, snapshotKey });
                this.prune(now());
                this.retained.set(snapshotKey, { at: now(), json: JSON.stringify(value) });
                while (this.retained.size > 128)
                    this.retained.delete(this.retained.keys().next().value);
                this.cached = { at: now(), value };
                return value;
            })
                .finally(() => {
                this.inflight = null;
            });
        }
        return this.inflight;
    }
    prune(now) {
        for (const [key, entry] of this.retained)
            if (now - entry.at >= 300000)
                this.retained.delete(key);
    }
    resolveSnapshot(key, now = Date.now()) {
        this.prune(now);
        const entry = this.retained.get(key);
        if (!entry)
            throw new app_exception_1.AppException("NOT_FOUND", "This dashboard snapshot expired. Refresh the dashboard before exporting.", { reason: "METRICS_SNAPSHOT_EXPIRED" });
        return admin_metrics_schema_2.adminMetricsSchema.parse(JSON.parse(entry.json));
    }
    reset() {
        this.cached = null;
    }
    async series(q, table, ts, where = "TRUE") {
        const rows = await q.query(`SELECT COALESCE(c.n, 0)::int AS n
         FROM generate_series(${SERIES_FROM}, date_trunc('hour', now()), interval '1 hour') h
         LEFT JOIN (SELECT date_trunc('hour', ${ts}) AS b, count(*) AS n FROM ${table}
                     WHERE ${ts} >= ${SERIES_FROM} AND ${where} GROUP BY 1) c ON c.b = h
        ORDER BY h`);
        return rows.map((r) => r.n);
    }
    async one(q, sql) {
        const rows = await q.query(sql);
        return rows[0];
    }
    async probeDatabase() {
        const started = process.hrtime.bigint();
        try {
            await this.db.query("SELECT 1");
            return { ok: true, latencyMs: Math.round(Number(process.hrtime.bigint() - started) / 1e4) / 100 };
        }
        catch {
            return { ok: false, latencyMs: Math.round(Number(process.hrtime.bigint() - started) / 1e4) / 100 };
        }
    }
    async probeCache() {
        try {
            await Promise.race([this.redis.getClient().ping(), new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), CACHE_PING_TIMEOUT_MS))]);
            return true;
        }
        catch {
            return false;
        }
    }
    async read() {
        const [database, cacheOk] = await Promise.all([this.probeDatabase(), this.probeCache()]);
        const q = this.db.createQueryRunner();
        await q.connect();
        try {
            await q.query("START TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
            const meta = await this.one(q, `SELECT now() AS now, ${SERIES_FROM} AS start`);
            const totals = await this.one(q, `SELECT (SELECT count(*) FROM users)::int AS users,
                (SELECT count(*) FROM users WHERE account_status = 'suspended')::int AS "suspendedUsers",
                (SELECT count(*) FROM designs)::int AS designs,
                (SELECT count(*) FROM designs WHERE archived_at IS NOT NULL)::int AS "archivedDesigns",
                (SELECT count(*) FROM design_runs)::int AS runs,
                (SELECT count(*) FROM design_shares)::int AS shares,
                (SELECT count(*) FROM design_shares WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()))::int AS "openShares",
                (SELECT count(*) FROM design_notes)::int AS notes`);
            const active = await this.one(q, `SELECT count(*)::int AS n FROM (
           SELECT owner_id FROM designs WHERE updated_at > now() - interval '${ACTIVE_WINDOW_MINUTES} minutes'
           UNION SELECT d.owner_id FROM design_runs r JOIN designs d ON d.id = r.design_id WHERE r.created_at > now() - interval '${ACTIVE_WINDOW_MINUTES} minutes'
           UNION SELECT owner_id FROM ai_task_calls WHERE created_at > now() - interval '${ACTIVE_WINDOW_MINUTES} minutes'
         ) a`);
            const series = {
                signups: await this.series(q, "users", "created_at"),
                designsCreated: await this.series(q, "designs", "created_at"),
                runsCompleted: await this.series(q, "design_runs", "created_at", "status = 'completed'"),
                runsFailed: await this.series(q, "design_runs", "created_at", "status = 'failed'"),
                aiCalls: await this.series(q, "ai_task_calls", "created_at"),
            };
            const sum = (a) => a.reduce((x, y) => x + y, 0);
            const roleRows = await q.query(`SELECT role, count(DISTINCT user_id)::int AS n FROM user_roles GROUP BY role`);
            const roleCount = (r) => roleRows.find((x) => x.role === r)?.n ?? 0;
            const verdictRows = await q.query(`SELECT CASE WHEN payload->'result'->'summary'->>'verdict' IN ('pass','strained','fail') THEN payload->'result'->'summary'->>'verdict' ELSE 'unknown' END AS v,
                count(*)::int AS n FROM design_runs WHERE status = 'completed' GROUP BY 1`);
            const verdict = (v) => verdictRows.find((x) => x.v === v)?.n ?? 0;
            const queue = await this.one(q, `SELECT count(*)::int AS pending, floor(extract(epoch FROM (now() - min(created_at))))::int AS oldest FROM design_runs WHERE status = 'pending'`);
            const bottleneckRows = await q.query(`SELECT n->>'type' AS t, count(*)::int AS n
           FROM design_runs r, jsonb_array_elements(r.payload->'result'->'summary'->'nodes') n
          WHERE r.status = 'completed' AND r.payload->'result'->'summary'->>'verdict' IN ('strained','fail')
            AND n->>'id' = r.payload->'result'->'summary'->>'bottleneckId' GROUP BY 1`);
            const bottlenecks = Object.fromEntries(graph_schema_1.componentType.options.map((t) => [t, bottleneckRows.find((x) => x.t === t)?.n ?? 0]));
            const outcomeRows = await q.query(`SELECT CASE
                  WHEN outcome = 'completed' THEN 'completed'
                  WHEN outcome IN ('PROVIDER_RATE_LIMITED','AI_QUOTA','QUOTA_EXHAUSTED','AI_BUSY') THEN 'rate_limited'
                  WHEN outcome = 'INVALID_OUTPUT' THEN 'invalid_output'
                  WHEN outcome IN ('PROVIDER_UNAVAILABLE','PROVIDER_NOT_CONFIGURED','PROVIDER_AUTH','AI_DISABLED','MODEL_CHANGED','MODEL_MISSING') THEN 'unavailable'
                  WHEN outcome = 'CANCELLED' THEN 'cancelled'
                  ELSE 'other' END AS o, count(*)::int AS n
           FROM ai_task_calls WHERE created_at >= now() - interval '${admin_metrics_schema_2.METRIC_WINDOW_HOURS} hours' GROUP BY 1`);
            const outcome = (o) => outcomeRows.find((x) => x.o === o)?.n ?? 0;
            const taskRows = await q.query(`SELECT task, count(*)::int AS n FROM ai_task_calls WHERE created_at >= now() - interval '${admin_metrics_schema_2.METRIC_WINDOW_HOURS} hours' GROUP BY task`);
            const task = (t) => taskRows.find((x) => x.task === t)?.n ?? 0;
            const ai = await this.one(q, `SELECT count(*) FILTER (WHERE outcome = 'completed')::int AS completed,
                count(*) FILTER (WHERE outcome <> 'completed')::int AS failed,
                COALESCE(sum(total_tokens), 0)::int AS tokens,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE outcome = 'completed' AND latency_ms IS NOT NULL) AS p50,
                percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE outcome = 'completed' AND latency_ms IS NOT NULL) AS p95,
                (SELECT count(*) FROM ai_task_calls WHERE created_at > now() - interval '1 minute')::int AS minute,
                (SELECT count(*) FROM ai_task_calls WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')::int AS today
           FROM ai_task_calls WHERE created_at >= now() - interval '${admin_metrics_schema_2.METRIC_WINDOW_HOURS} hours'`);
            const funnel = await this.one(q, `SELECT (SELECT count(DISTINCT owner_id) FROM designs)::int AS created,
                (SELECT count(DISTINCT d.owner_id) FROM designs d JOIN design_runs r ON r.design_id = d.id)::int AS ran,
                (SELECT count(DISTINCT d.owner_id) FROM designs d JOIN design_shares s ON s.design_id = d.id)::int AS shared`);
            const supportSummary = await this.one(q, `SELECT count(*)::int AS total,
                (count(*) FILTER (WHERE status <> 'resolved'))::int AS unresolved,
                (count(*) FILTER (WHERE first_response_at >= created_at))::int AS responded,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (first_response_at - created_at)) * 1000)
                  FILTER (WHERE first_response_at >= created_at) AS "medianFirstResponseMs"
           FROM support_tickets`);
            const supportCategories = await q.query("SELECT category AS key, count(*)::int AS n FROM support_tickets GROUP BY category");
            const supportStatuses = await q.query("SELECT status AS key, count(*)::int AS n FROM support_tickets GROUP BY status");
            const support = {
                ...supportSummary,
                byCategory: Object.fromEntries(support_schema_1.SUPPORT_CATEGORIES.map((key) => [key, supportCategories.find((r) => r.key === key)?.n ?? 0])),
                byStatus: Object.fromEntries(support_schema_1.SUPPORT_STATUSES.map((key) => [key, supportStatuses.find((r) => r.key === key)?.n ?? 0])),
            };
            const heatmap = await (0, admin_activity_1.readActivityHeatmap)(q, new Date(meta.now));
            await q.query("COMMIT");
            const limits = (0, ai_settings_1.aiSettings)().quota ?? ai_quota_1.DEFAULT_QUOTA;
            const last24h = {
                signups: sum(series.signups),
                designsCreated: sum(series.designsCreated),
                runsCompleted: sum(series.runsCompleted),
                runsFailed: sum(series.runsFailed),
                aiCalls: sum(series.aiCalls),
            };
            const value = {
                heatmap,
                generatedAt: new Date(meta.now).toISOString(),
                windowHours: admin_metrics_schema_2.METRIC_WINDOW_HOURS,
                seriesStart: new Date(meta.start).toISOString(),
                totals: totals,
                activeNow: active.n,
                last24h,
                series,
                roles: { user: totals.users, instructor: roleCount("instructor"), reviewer: roleCount("reviewer"), admin: roleCount("admin"), support: roleCount("support") },
                support,
                runs: {
                    byVerdict: { pass: verdict("pass"), strained: verdict("strained"), fail: verdict("fail"), unknown: verdict("unknown") },
                    queue: { pending: queue.pending, oldestPendingSeconds: queue.pending > 0 ? Math.max(0, queue.oldest ?? 0) : null },
                    bottlenecks,
                },
                ai: {
                    byTask: { describe: task("describe"), whatif: task("whatif"), fixes: task("fixes") },
                    completed: ai.completed,
                    failed: ai.failed,
                    byOutcome: { completed: outcome("completed"), rate_limited: outcome("rate_limited"), invalid_output: outcome("invalid_output"), unavailable: outcome("unavailable"), cancelled: outcome("cancelled"), other: outcome("other") },
                    tokens24h: ai.tokens,
                    latencyMs: { p50: ai.p50 === null ? null : Math.round(ai.p50), p95: ai.p95 === null ? null : Math.round(ai.p95) },
                    usage: { lastMinute: ai.minute, today: ai.today, limitPerMinute: limits.requestsPerMinute, limitPerDay: limits.requestsPerDay },
                },
                funnel: { registered: totals.users, createdDesign: funnel.created, ranDesign: funnel.ran, sharedDesign: funnel.shared },
                system: { database, cache: { ok: cacheOk }, uptimeSeconds: Math.floor(process.uptime()) },
                alerts: [],
            };
            value.alerts = deriveAlerts(value);
            return admin_metrics_schema_1.adminMetricsBodySchema.parse(value);
        }
        catch (e) {
            await q.query("ROLLBACK").catch(() => undefined);
            throw e;
        }
        finally {
            await q.release();
        }
    }
};
exports.AdminMetricsService = AdminMetricsService;
exports.AdminMetricsService = AdminMetricsService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.DataSource,
        redis_cache_service_1.RedisCacheService])
], AdminMetricsService);
function deriveAlerts(m) {
    const out = [];
    const add = (key, level) => {
        if (admin_metrics_schema_2.ALERT_KEYS.includes(key) && admin_metrics_schema_2.ALERT_LEVELS.includes(level))
            out.push({ key, level });
    };
    const oldest = m.runs.queue.oldestPendingSeconds ?? 0;
    if (oldest >= 600)
        add("queue_backlog", "critical");
    else if (oldest >= 120 || m.runs.queue.pending >= 10)
        add("queue_backlog", "warning");
    const runs = m.last24h.runsCompleted + m.last24h.runsFailed;
    if (m.last24h.runsFailed >= 5 && m.last24h.runsFailed / runs >= 0.3)
        add("run_failures_high", "warning");
    const calls = m.ai.completed + m.ai.failed;
    if (m.ai.failed >= 5 && m.ai.failed / calls >= 0.5)
        add("ai_failures_high", "warning");
    const share = Math.max(m.ai.usage.lastMinute / Math.max(1, m.ai.usage.limitPerMinute), m.ai.usage.today / Math.max(1, m.ai.usage.limitPerDay));
    if (share >= 1)
        add("ai_quota_near", "critical");
    else if (share >= 0.8)
        add("ai_quota_near", "warning");
    if (!m.system.database.ok)
        add("database_slow", "critical");
    else if (m.system.database.latencyMs > 500)
        add("database_slow", "warning");
    if (!m.system.cache.ok)
        add("cache_down", "critical");
    return out;
}
