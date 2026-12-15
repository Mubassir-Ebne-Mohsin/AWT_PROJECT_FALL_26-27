"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const region_lab_module_1 = require("./modules/region-lab/region-lab.module");
const social_module_1 = require("./modules/social/social.module");
const progress_module_1 = require("./modules/progress/progress.module");
const ai_module_1 = require("./modules/ai/ai.module");
const designs_module_1 = require("./modules/designs/designs.module");
const gallery_module_1 = require("./modules/gallery/gallery.module");
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const core_1 = require("@nestjs/core");
const bull_1 = require("@nestjs/bull");
const throttler_1 = require("@nestjs/throttler");
const reliable_throttler_storage_1 = require("./providers/cache/redis/reliable-throttler-storage");
const nestjs_zod_1 = require("nestjs-zod");
const config_2 = require("./config");
const provider_module_1 = require("./providers/database/postgres/provider.module");
const redis_cache_module_1 = require("./providers/cache/redis/redis-cache.module");
const guard_1 = require("./common/guard");
const all_exceptions_filter_1 = require("./common/filters/all-exceptions.filter");
const response_envelope_interceptor_1 = require("./common/interceptors/response-envelope.interceptor");
const request_logger_middleware_1 = require("./common/middlewares/request-logger.middleware");
const auth_module_1 = require("./modules/auth/auth.module");
const health_module_1 = require("./modules/health/health.module");
const users_module_1 = require("./modules/users/users.module");
const roles_module_1 = require("./modules/roles/roles.module");
const reviews_module_1 = require("./modules/reviews/reviews.module");
const challenges_module_1 = require("./modules/challenges/challenges.module");
const account_module_1 = require("./modules/account/account.module");
const support_module_1 = require("./modules/support/support.module");
const permission_guard_1 = require("./modules/roles/permission.guard");
const mails_module_1 = require("./modules/mails/mails.module");
const simulation_module_1 = require("./modules/simulation/simulation.module");
const preview_throttle_decorator_1 = require("./common/decorators/preview-throttle.decorator");
const { env } = config_2.appConfig;
let AppModule = class AppModule {
    configure(consumer) {
        consumer.apply(request_logger_middleware_1.RequestLoggerMiddleware).forRoutes("*path");
    }
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            config_1.ConfigModule.forRoot({ isGlobal: true }),
            provider_module_1.PostgresDatabaseProviderModule,
            redis_cache_module_1.RedisCacheModule,
            bull_1.BullModule.forRoot({ url: env.REDIS_URL }),
            throttler_1.ThrottlerModule.forRoot({
                throttlers: [
                    {
                        name: "default",
                        ttl: 60_000,
                        limit: env.THROTTLE_LIMIT,
                        skipIf: preview_throttle_decorator_1.isPreviewRoute,
                    },
                    {
                        name: "preview",
                        ttl: 60_000,
                        limit: preview_throttle_decorator_1.PREVIEW_THROTTLE_LIMIT,
                        skipIf: (context) => !(0, preview_throttle_decorator_1.isPreviewRoute)(context),
                    },
                ],
                storage: env.NODE_ENV === "test"
                    ? undefined
                    : new reliable_throttler_storage_1.ReliableThrottlerStorage(env.REDIS_URL),
            }),
            users_module_1.UsersModule,
            auth_module_1.AuthModule,
            social_module_1.SocialModule,
            health_module_1.HealthModule,
            simulation_module_1.SimulationModule,
            region_lab_module_1.RegionLabModule,
            designs_module_1.DesignsModule,
            gallery_module_1.GalleryModule,
            progress_module_1.ProgressModule,
            ai_module_1.AiModule,
            roles_module_1.RolesModule,
            reviews_module_1.ReviewsModule,
            challenges_module_1.ChallengesModule,
            account_module_1.AccountModule,
            support_module_1.SupportModule,
            ...(env.MAIL_ENABLED ? [mails_module_1.MailsModule] : []),
        ],
        providers: [
            { provide: core_1.APP_PIPE, useClass: nestjs_zod_1.ZodValidationPipe },
            { provide: core_1.APP_FILTER, useClass: all_exceptions_filter_1.AllExceptionsFilter },
            { provide: core_1.APP_INTERCEPTOR, useClass: response_envelope_interceptor_1.ResponseEnvelopeInterceptor },
            { provide: core_1.APP_GUARD, useClass: throttler_1.ThrottlerGuard },
            { provide: core_1.APP_GUARD, useClass: guard_1.AuthGuard },
            { provide: core_1.APP_GUARD, useClass: guard_1.RolesGuard },
            { provide: core_1.APP_GUARD, useClass: permission_guard_1.PermissionGuard },
        ],
    })
], AppModule);
