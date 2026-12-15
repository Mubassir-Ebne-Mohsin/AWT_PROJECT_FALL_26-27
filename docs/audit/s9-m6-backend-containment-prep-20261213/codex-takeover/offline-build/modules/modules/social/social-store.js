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
exports.SocialStore = exports.digest = exports.secret = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const redis_cache_service_1 = require("../../providers/cache/redis/redis-cache.service");
const errors_1 = require("../../common/errors");
const secret = () => (0, node_crypto_1.randomBytes)(32).toString("base64url");
exports.secret = secret;
const digest = (s) => (0, node_crypto_1.createHash)("sha256").update(s).digest("hex");
exports.digest = digest;
let SocialStore = class SocialStore {
    redis;
    constructor(redis) {
        this.redis = redis;
    }
    async put(kind, value, ttl = 600) {
        const token = (0, exports.secret)();
        try {
            await this.redis
                .getClient()
                .set(`sf:oauth:${kind}:${(0, exports.digest)(token)}`, JSON.stringify(value), {
                EX: ttl,
            });
            return token;
        }
        catch {
            throw new errors_1.AppException("UNAVAILABLE", "Sign-in is temporarily unavailable");
        }
    }
    async read(kind, token, consume = false) {
        if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token))
            throw new errors_1.AppException("UNAUTHENTICATED", "This sign-in request expired. Please start again");
        try {
            const c = this.redis.getClient(), key = `sf:oauth:${kind}:${(0, exports.digest)(token)}`, raw = await c.get(key);
            if (!raw)
                throw new errors_1.AppException("UNAUTHENTICATED", "This sign-in request expired. Please start again");
            if (consume) {
                const claimed = await c.set(key + ":used", "1", { EX: 600, NX: true });
                if (claimed !== "OK")
                    throw new errors_1.AppException("UNAUTHENTICATED", "This sign-in request was already used");
                await c.del(key);
            }
            return JSON.parse(raw);
        }
        catch (e) {
            if (e instanceof errors_1.AppException)
                throw e;
            throw new errors_1.AppException("UNAVAILABLE", "Sign-in is temporarily unavailable");
        }
    }
};
exports.SocialStore = SocialStore;
exports.SocialStore = SocialStore = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_cache_service_1.RedisCacheService])
], SocialStore);
