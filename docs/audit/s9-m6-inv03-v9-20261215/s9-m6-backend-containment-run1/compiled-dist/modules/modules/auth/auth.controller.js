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
exports.AuthController = exports.cookieOptions = exports.REFRESH_COOKIE = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const error_response_dto_1 = require("../../common/swagger/error-response.dto");
const throttler_1 = require("@nestjs/throttler");
const config_1 = require("../../config");
const decorators_1 = require("../../common/decorators");
const errors_1 = require("../../common/errors");
const api_envelope_1 = require("../../common/swagger/api-envelope");
const auth_service_1 = require("./auth.service");
const auth_dto_1 = require("./dto/auth.dto");
const user_dto_1 = require("../users/dto/user.dto");
const users_service_1 = require("../users/users.service");
const { env } = config_1.appConfig;
exports.REFRESH_COOKIE = "sf_refresh";
const AUTH_PATH = "/v1/auth";
const cookieOptions = () => ({
    httpOnly: true,
    sameSite: "lax",
    secure: env.IS_PRODUCTION,
    path: AUTH_PATH,
});
exports.cookieOptions = cookieOptions;
const authLimit = {
    default: { limit: env.AUTH_THROTTLE_LIMIT, ttl: 60_000 },
};
let AuthController = class AuthController {
    auth;
    users;
    constructor(auth, users) {
        this.auth = auth;
        this.users = users;
    }
    async register(dto, res) {
        return this.respond(res, await this.auth.register(dto));
    }
    async usernameAvailability(dto) {
        return { available: await this.users.usernameAvailable(dto.username) };
    }
    async login(dto, res) {
        return this.respond(res, await this.auth.login(dto));
    }
    async refresh(req, res) {
        try {
            return this.respond(res, await this.auth.refresh(req.cookies?.[exports.REFRESH_COOKIE]));
        }
        catch (e) {
            if (e instanceof errors_1.AppException &&
                ["UNAUTHENTICATED", "SESSION_EXPIRED"].includes(e.code)) {
                res.clearCookie(exports.REFRESH_COOKIE, (0, exports.cookieOptions)());
            }
            throw e;
        }
    }
    async logout(req, res) {
        const bearer = (req.headers.authorization ?? "").split(" ")[1];
        await this.auth.logout(req.cookies?.[exports.REFRESH_COOKIE], bearer);
        res.clearCookie(exports.REFRESH_COOKIE, (0, exports.cookieOptions)());
    }
    async password(current, body, res) {
        return this.respond(res, await this.auth.changePassword(current.id, body));
    }
    async me(current) {
        const user = await this.users.findById(current.id);
        if (!user)
            throw new errors_1.AppException("UNAUTHENTICATED", "You are not signed in");
        return this.users.toDto(user);
    }
    respond(res, session) {
        res.cookie(exports.REFRESH_COOKIE, session.refreshToken, {
            ...(0, exports.cookieOptions)(),
            maxAge: session.refreshExpiresIn * 1000,
        });
        return {
            accessToken: session.accessToken,
            expiresIn: session.expiresIn,
            user: this.users.toDto(session.user),
        };
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, decorators_1.Public)(),
    (0, throttler_1.Throttle)(authLimit),
    (0, common_1.Post)("register"),
    (0, api_envelope_1.ApiCreatedEnvelope)(auth_dto_1.AuthSessionDto),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [auth_dto_1.RegisterDto, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "register", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, throttler_1.Throttle)({ default: { limit: 30, ttl: 60_000 } }),
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Post)("username-availability"),
    (0, common_1.HttpCode)(200),
    (0, api_envelope_1.ApiOkEnvelope)(auth_dto_1.UsernameAvailabilityDto),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [auth_dto_1.UsernameCheckDto]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "usernameAvailability", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, throttler_1.Throttle)(authLimit),
    (0, common_1.Post)("login"),
    (0, common_1.HttpCode)(200),
    (0, api_envelope_1.ApiOkEnvelope)(auth_dto_1.AuthSessionDto),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [auth_dto_1.LoginDto, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "login", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, throttler_1.Throttle)(authLimit),
    (0, common_1.Post)("refresh"),
    (0, common_1.HttpCode)(200),
    (0, api_envelope_1.ApiOkEnvelope)(auth_dto_1.AuthSessionDto),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "refresh", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, common_1.Post)("logout"),
    (0, common_1.HttpCode)(204),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
__decorate([
    (0, throttler_1.Throttle)(authLimit),
    (0, common_1.Post)("password"),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiBearerAuth)(),
    (0, api_envelope_1.ApiOkEnvelope)(auth_dto_1.AuthSessionDto),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "password", null);
__decorate([
    (0, common_1.Get)("me"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, api_envelope_1.ApiOkEnvelope)(user_dto_1.UserDto),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "me", null);
exports.AuthController = AuthController = __decorate([
    (0, swagger_1.ApiTags)("auth"),
    (0, swagger_1.ApiExtraModels)(error_response_dto_1.ErrorResponseDto),
    (0, common_1.Controller)("auth"),
    __metadata("design:paramtypes", [auth_service_1.AuthService,
        users_service_1.UsersService])
], AuthController);
