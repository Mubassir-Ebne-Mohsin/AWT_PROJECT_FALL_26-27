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
exports.TokenStore = exports.SESSION_CUTOFF_SCRIPT = void 0;
const common_1 = require("@nestjs/common");
const redis_cache_service_1 = require("../../providers/cache/redis/redis-cache.service");
const PREFIX = "sf:revoked";
exports.SESSION_CUTOFF_SCRIPT = `
local old = tonumber(redis.call('GET', KEYS[1]) or '-1')
local cutoff = math.max(old, tonumber(ARGV[1]))
local ttl = math.max(redis.call('PTTL', KEYS[1]), tonumber(ARGV[2]))
redis.call('SET', KEYS[1], tostring(cutoff), 'PX', ttl)
return 'OK'
`;
let TokenStore = class TokenStore {
    redis;
    constructor(redis) {
        this.redis = redis;
    }
    get client() {
        return this.redis.getClient();
    }
    async mark(key, ttlSeconds) {
        if (ttlSeconds < 1)
            return;
        await this.client.set(`${PREFIX}:${key}`, "1", { EX: Math.ceil(ttlSeconds) });
    }
    async has(key) {
        return (await this.client.exists(`${PREFIX}:${key}`)) === 1;
    }
    revokeAccess(jti, ttlSeconds) {
        return this.mark(`at:${jti}`, ttlSeconds);
    }
    isAccessRevoked(jti) {
        return this.has(`at:${jti}`);
    }
    async consumeRefresh(jti, ttlSeconds) {
        if (ttlSeconds < 1)
            return false;
        const res = await this.client.set(`${PREFIX}:rt:${jti}`, "1", {
            EX: Math.ceil(ttlSeconds),
            NX: true,
        });
        return res === "OK";
    }
    isRefreshSpent(jti) { return this.has(`rt:${jti}`); }
    blockUser(userId, ttlSeconds) {
        return this.mark(`user:${userId}`, ttlSeconds);
    }
    async unblockUser(userId) {
        await this.client.del(`${PREFIX}:user:${userId}`);
    }
    isUserBlocked(userId) {
        return this.has(`user:${userId}`);
    }
    async endSessions(userId, endedAtSeconds, ttlSeconds) {
        if (ttlSeconds < 1)
            return;
        await this.client.eval(exports.SESSION_CUTOFF_SCRIPT, {
            keys: [`${PREFIX}:since:${userId}`],
            arguments: [String(endedAtSeconds), String(Math.ceil(ttlSeconds * 1000))],
        });
    }
    async sessionsEndedAt(userId) {
        const raw = await this.client.get(`${PREFIX}:since:${userId}`);
        const n = raw === null || raw === undefined ? NaN : Number(raw);
        return Number.isFinite(n) ? n : null;
    }
    revokeFamily(fam, ttlSeconds) {
        return this.mark(`fam:${fam}`, ttlSeconds);
    }
    isFamilyRevoked(fam) {
        return this.has(`fam:${fam}`);
    }
};
exports.TokenStore = TokenStore;
exports.TokenStore = TokenStore = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_cache_service_1.RedisCacheService])
], TokenStore);
