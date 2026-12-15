"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReliableThrottlerStorage = void 0;
const throttler_storage_redis_1 = require("@nest-lab/throttler-storage-redis");
const errors_1 = require("../../../common/errors");
class ReliableThrottlerStorage extends throttler_storage_redis_1.ThrottlerStorageRedisService {
    constructor(url) {
        super(url, {
            enableOfflineQueue: false,
            autoResendUnfulfilledCommands: false,
            maxRetriesPerRequest: 1,
            connectTimeout: 1000,
            commandTimeout: 1000,
            retryStrategy: (attempt) => Math.min(attempt * 100, 1000),
        });
        this.redis.on("error", () => undefined);
    }
    async increment(key, ttl, limit, blockDuration, throttlerName) {
        if (this.redis.status !== "ready")
            throw new errors_1.AppException("UNAVAILABLE", "Rate-limit storage is temporarily unavailable");
        try {
            return await super.increment(key, ttl, limit, blockDuration, throttlerName);
        }
        catch (error) {
            const code = error instanceof Error && "code" in error ? String(error.code) : "";
            if (this.redis.status !== "ready" ||
                (error instanceof Error && error.message === "Command timed out") ||
                ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE"].includes(code))
                throw new errors_1.AppException("UNAVAILABLE", "Rate-limit storage is temporarily unavailable");
            throw error;
        }
    }
    onModuleDestroy() {
        this.redis.disconnect();
    }
}
exports.ReliableThrottlerStorage = ReliableThrottlerStorage;
