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
var RedisCacheService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.RedisCacheService = void 0;
const config_1 = require("../../../config");
const common_1 = require("@nestjs/common");
const redis_1 = require("redis");
let RedisCacheService = RedisCacheService_1 = class RedisCacheService {
    redisClient;
    logger = new common_1.Logger(RedisCacheService_1.name);
    constructor() {
        this.redisClient = (0, redis_1.createClient)({
            url: config_1.appConfig.env.REDIS_URL,
            disableOfflineQueue: true,
            commandsQueueMaxLength: 128,
            commandOptions: { timeout: 1000 },
            pingInterval: 500,
            socket: {
                connectTimeout: 1000,
                socketTimeout: 1000,
                reconnectStrategy: (retries) => Math.min(retries * 200, 5000),
            },
        });
    }
    onModuleInit() {
        this.redisClient.on("error", () => this.logger.warn("Redis connection temporarily unavailable"));
        this.redisClient.on("ready", () => this.logger.log("Redis client connected"));
        this.redisClient.connect().catch(() => undefined);
    }
    async onModuleDestroy() {
        if (this.redisClient.isOpen)
            await this.redisClient.close();
    }
    getClient() {
        return this.redisClient;
    }
};
exports.RedisCacheService = RedisCacheService;
exports.RedisCacheService = RedisCacheService = RedisCacheService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [])
], RedisCacheService);
