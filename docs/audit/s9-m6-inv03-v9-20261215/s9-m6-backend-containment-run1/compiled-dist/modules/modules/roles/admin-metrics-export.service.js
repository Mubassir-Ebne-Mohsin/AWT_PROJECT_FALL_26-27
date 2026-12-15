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
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminMetricsExportService = void 0;
exports.metricsCsv = metricsCsv;
const common_1 = require("@nestjs/common");
const admin_metrics_schema_1 = require("../../common/contracts/phase3/admin-metrics.schema");
const app_exception_1 = require("../../common/errors/app.exception");
const admin_metrics_service_1 = require("./admin-metrics.service");
const redis_cache_service_1 = require("../../providers/cache/redis/redis-cache.service");
function metricsCsv(value) {
    const lines = ["key,value"];
    function walk(node, path) {
        if (node === null)
            lines.push(`${path}.present,0`);
        else if (typeof node === "number")
            lines.push(`${path},${node}`);
        else if (typeof node === "boolean")
            lines.push(`${path},${Number(node)}`);
        else if (typeof node === "string") {
            if (/^\d{4}-\d{2}-\d{2}T/.test(node))
                lines.push(`${path}.unixMs,${Date.parse(node)}`);
            else
                lines.push(`${path}.${node},1`);
        }
        else if (typeof node === "object")
            for (const [k, v] of Object.entries(node))
                walk(v, path ? `${path}.${k}` : k);
    }
    walk(admin_metrics_schema_1.adminMetricsSchema.parse(value), "");
    return lines.join("\r\n") + "\r\n";
}
const COUNT_EXPORT = `local n = redis.call('HINCRBY', KEYS[1], ARGV[1], 1)
redis.call('EXPIRE', KEYS[1], ARGV[2])
return n`;
let AdminMetricsExportService = class AdminMetricsExportService {
    metrics;
    redis;
    constructor(metrics, redis) {
        this.metrics = metrics;
        this.redis = redis;
    }
    async export(query) {
        const parsed = admin_metrics_schema_1.metricsExportQuerySchema.safeParse(query);
        if (!parsed.success)
            throw new app_exception_1.AppException("VALIDATION_FAILED", "Choose a valid export format and dashboard snapshot.", parsed.error.issues);
        const q = parsed.data;
        const snapshot = this.metrics.resolveSnapshot(q.snapshot);
        const content = q.format === "json"
            ? JSON.stringify(snapshot, null, 2)
            : metricsCsv(snapshot);
        const kind = q.purpose === "pdf" ? "pdf" : q.format;
        try {
            await this.redis.getClient().eval(COUNT_EXPORT, {
                keys: [
                    `stressforge:admin-metrics:exports:${new Date().toISOString().slice(0, 10)}`,
                ],
                arguments: [kind, String(90 * 86400)],
            });
        }
        catch {
            throw new app_exception_1.AppException("UNAVAILABLE", "Export auditing is unavailable. Please try again shortly.");
        }
        return admin_metrics_schema_1.metricsExportSchema.parse({
            fileName: `stressforge-metrics-${snapshot.generatedAt.replace(/:/g, "-")}.${q.format}`,
            contentType: q.format === "json"
                ? "application/json;charset=utf-8"
                : "text/csv;charset=utf-8",
            snapshotKey: snapshot.snapshotKey,
            content,
        });
    }
};
exports.AdminMetricsExportService = AdminMetricsExportService;
exports.AdminMetricsExportService = AdminMetricsExportService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [admin_metrics_service_1.AdminMetricsService,
        redis_cache_service_1.RedisCacheService])
], AdminMetricsExportService);
