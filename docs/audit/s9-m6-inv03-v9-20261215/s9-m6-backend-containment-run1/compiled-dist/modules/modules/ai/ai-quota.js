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
exports.AiQuota = exports.estimateTokens = exports.DEFAULT_QUOTA = void 0;
const common_1 = require("@nestjs/common");
const errors_1 = require("../../common/errors");
const redis_cache_service_1 = require("../../providers/cache/redis/redis-cache.service");
const ai_settings_1 = require("./ai.settings");
exports.DEFAULT_QUOTA = { requestsPerMinute: 30, requestsPerDay: 1000, tokensPerMinute: 8000, tokensPerDay: 200000, margin: 0.8, userPerDay: 50 };
const estimateTokens = (promptBytes, maxCompletionTokens) => Math.ceil(promptBytes / 3) + maxCompletionTokens;
exports.estimateTokens = estimateTokens;
const MINUTE = 60;
const DAY = 86400;
const unavailable = () => new errors_1.AppException("UNAVAILABLE", "Hosted AI quota could not be checked", { reason: "AI_QUOTA_UNAVAILABLE" });
const limited = (retryAfterSeconds, limit) => new errors_1.AppException("RATE_LIMITED", "The hosted AI quota does not allow another request yet", { reason: "AI_QUOTA", limit, retryAfterSeconds });
let AiQuota = class AiQuota {
    redis;
    settings;
    turn = Promise.resolve();
    inTurn(work) {
        const result = this.turn.then(work);
        this.turn = result.catch(() => undefined);
        return result;
    }
    constructor(redis, settings) {
        this.redis = redis;
        this.settings = settings;
    }
    effective() {
        const q = { ...exports.DEFAULT_QUOTA, ...this.settings.quota };
        const use = (limit) => Math.max(1, Math.floor(limit * q.margin));
        return { rpm: use(q.requestsPerMinute), rpd: use(q.requestsPerDay), tpm: use(q.tokensPerMinute), tpd: use(q.tokensPerDay), user: q.userPerDay };
    }
    keys(owner, now) {
        const day = new Date(now).toISOString().slice(0, 10);
        return {
            minuteKey: `ai:quota:min:${Math.floor(now / 1000 / MINUTE)}`,
            dayKey: `ai:quota:day:${day}`,
            userKey: owner ? `ai:quota:user:${owner}:${day}` : null,
            backoffKey: "ai:quota:backoff",
            untilMinute: MINUTE - (Math.floor(now / 1000) % MINUTE),
            untilDay: DAY - (Math.floor(now / 1000) % DAY),
        };
    }
    async read(key) {
        try {
            const raw = await this.redis.getClient().get(key);
            if (!raw)
                return { requests: 0, tokens: 0 };
            const parsed = JSON.parse(raw);
            return { requests: Number(parsed.requests) || 0, tokens: Number(parsed.tokens) || 0 };
        }
        catch {
            throw unavailable();
        }
    }
    async write(key, value, ttl) {
        try {
            await this.redis.getClient().set(key, JSON.stringify(value), { EX: ttl });
        }
        catch {
            throw unavailable();
        }
    }
    async waitSeconds(owner, estimatedTokens, now = Date.now()) {
        const limits = this.effective();
        const k = this.keys(owner, now);
        let backoff;
        try {
            backoff = await this.redis.getClient().get(k.backoffKey);
        }
        catch {
            throw unavailable();
        }
        if (backoff) {
            const until = Number(backoff);
            if (Number.isFinite(until) && until > now)
                return { seconds: Math.ceil((until - now) / 1000), limit: "provider back-off" };
        }
        const minute = await this.read(k.minuteKey);
        if (minute.requests + 1 > limits.rpm)
            return { seconds: k.untilMinute, limit: "requests per minute" };
        if (minute.tokens + estimatedTokens > limits.tpm)
            return { seconds: k.untilMinute, limit: "tokens per minute" };
        const day = await this.read(k.dayKey);
        if (day.requests + 1 > limits.rpd)
            return { seconds: k.untilDay, limit: "requests per day" };
        if (day.tokens + estimatedTokens > limits.tpd)
            return { seconds: k.untilDay, limit: "tokens per day" };
        if (k.userKey && (await this.read(k.userKey)).requests + 1 > limits.user)
            return { seconds: k.untilDay, limit: "requests per person per day" };
        return { seconds: 0 };
    }
    reserve(owner, estimatedTokens, now = Date.now()) {
        return this.inTurn(() => this.reserveNow(owner, estimatedTokens, now));
    }
    async reserveNow(owner, estimatedTokens, now) {
        const wait = await this.waitSeconds(owner, estimatedTokens, now);
        if (wait.seconds > 0)
            throw limited(wait.seconds, wait.limit ?? "quota");
        const k = this.keys(owner, now);
        const add = async (key, ttl, tokens) => {
            const current = await this.read(key);
            await this.write(key, { requests: current.requests + 1, tokens: current.tokens + tokens }, ttl);
        };
        await add(k.minuteKey, MINUTE * 2, estimatedTokens);
        await add(k.dayKey, DAY * 2, estimatedTokens);
        if (k.userKey)
            await add(k.userKey, DAY * 2, 0);
        return { minuteKey: k.minuteKey, dayKey: k.dayKey, estimatedTokens };
    }
    settle(ticket, actualTokens) {
        return this.inTurn(() => this.settleNow(ticket, actualTokens));
    }
    async settleNow(ticket, actualTokens) {
        if (actualTokens === undefined)
            return;
        const delta = actualTokens - ticket.estimatedTokens;
        for (const [key, ttl] of [[ticket.minuteKey, MINUTE * 2], [ticket.dayKey, DAY * 2]]) {
            const current = await this.read(key);
            await this.write(key, { requests: current.requests, tokens: Math.max(0, current.tokens + delta) }, ttl);
        }
    }
    backoff(seconds, now = Date.now()) {
        return this.inTurn(() => this.backoffNow(seconds, now));
    }
    async backoffNow(seconds, now) {
        const safe = Math.min(Math.max(1, Math.ceil(seconds)), DAY);
        try {
            await this.redis.getClient().set("ai:quota:backoff", String(now + safe * 1000), { EX: safe });
        }
        catch {
            throw unavailable();
        }
    }
};
exports.AiQuota = AiQuota;
exports.AiQuota = AiQuota = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(ai_settings_1.AI_SETTINGS)),
    __metadata("design:paramtypes", [redis_cache_service_1.RedisCacheService, Object])
], AiQuota);
