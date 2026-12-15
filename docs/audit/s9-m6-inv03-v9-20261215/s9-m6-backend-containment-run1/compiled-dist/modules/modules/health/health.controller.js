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
exports.HealthController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const nestjs_zod_1 = require("nestjs-zod");
const zod_1 = require("zod");
const decorators_1 = require("../../common/decorators");
const errors_1 = require("../../common/errors");
const api_envelope_1 = require("../../common/swagger/api-envelope");
const redis_cache_service_1 = require("../../providers/cache/redis/redis-cache.service");
const componentSchema = zod_1.z.enum(["up", "down"]);
const healthSchema = zod_1.z.object({
    status: zod_1.z.enum(["ok", "degraded"]),
    postgres: componentSchema,
    redis: componentSchema,
    timestamp: zod_1.z.string(),
});
class HealthDto extends (0, nestjs_zod_1.createZodDto)(healthSchema) {
}
const CHECK_TIMEOUT_MS = 2000;
const probe = async (fn) => {
    try {
        await Promise.race([
            fn(),
            new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), CHECK_TIMEOUT_MS)),
        ]);
        return "up";
    }
    catch {
        return "down";
    }
};
let HealthController = class HealthController {
    db;
    redis;
    constructor(db, redis) {
        this.db = db;
        this.redis = redis;
    }
    async check() {
        const [postgres, redis] = await Promise.all([
            probe(() => this.db.query("SELECT 1")),
            probe(() => this.redis.getClient().ping()),
        ]);
        const report = {
            status: postgres === "up" && redis === "up" ? "ok" : "degraded",
            postgres,
            redis,
            timestamp: new Date().toISOString(),
        };
        if (report.status !== "ok") {
            throw new errors_1.AppException("UNAVAILABLE", "One or more dependencies are down", report);
        }
        return report;
    }
};
exports.HealthController = HealthController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiExtraModels)(HealthDto),
    (0, api_envelope_1.ApiOkEnvelope)(HealthDto),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], HealthController.prototype, "check", null);
exports.HealthController = HealthController = __decorate([
    (0, swagger_1.ApiTags)("health"),
    (0, decorators_1.Public)(),
    (0, throttler_1.SkipThrottle)(),
    (0, common_1.Controller)("health"),
    __param(0, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.DataSource,
        redis_cache_service_1.RedisCacheService])
], HealthController);
