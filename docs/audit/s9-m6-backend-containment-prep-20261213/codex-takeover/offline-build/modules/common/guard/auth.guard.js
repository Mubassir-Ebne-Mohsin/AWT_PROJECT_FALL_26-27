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
exports.AuthGuard = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const jwt_1 = require("@nestjs/jwt");
const public_decorator_1 = require("../decorators/public.decorator");
const errors_1 = require("../errors");
const token_store_service_1 = require("../../modules/auth/token-store.service");
let AuthGuard = class AuthGuard {
    reflector;
    jwt;
    tokens;
    constructor(reflector, jwt, tokens) {
        this.reflector = reflector;
        this.jwt = jwt;
        this.tokens = tokens;
    }
    async canActivate(context) {
        const isPublic = this.reflector.getAllAndOverride(public_decorator_1.IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (isPublic)
            return true;
        const req = context.switchToHttp().getRequest();
        const [scheme, token] = (req.headers.authorization ?? "").split(" ");
        if (scheme?.toLowerCase() !== "bearer" || !token) {
            throw new errors_1.AppException("UNAUTHENTICATED", "You are not signed in");
        }
        let payload;
        try {
            payload = await this.jwt.verifyAsync(token);
        }
        catch (e) {
            if (e instanceof jwt_1.TokenExpiredError) {
                throw new errors_1.AppException("SESSION_EXPIRED", "Your session has expired");
            }
            throw new errors_1.AppException("UNAUTHENTICATED", "Invalid access token");
        }
        if (payload.typ !== "access" ||
            (await this.tokens.isAccessRevoked(payload.jti)) ||
            (await this.tokens.isUserBlocked(payload.sub))) {
            throw new errors_1.AppException("UNAUTHENTICATED", "Invalid access token");
        }
        const endedAt = await this.tokens.sessionsEndedAt(payload.sub);
        if (endedAt !== null && (payload.iat ?? 0) <= endedAt) {
            throw new errors_1.AppException("UNAUTHENTICATED", "Invalid access token");
        }
        req.user = { id: payload.sub, email: payload.email, role: payload.role };
        return true;
    }
};
exports.AuthGuard = AuthGuard;
exports.AuthGuard = AuthGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.Reflector,
        jwt_1.JwtService,
        token_store_service_1.TokenStore])
], AuthGuard);
