"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const argon2 = __importStar(require("argon2"));
const config_1 = require("../../config");
const errors_1 = require("../../common/errors");
const users_service_1 = require("../users/users.service");
const token_store_service_1 = require("./token-store.service");
const account_schema_1 = require("../../common/contracts/phase3/account.schema");
const { env } = config_1.appConfig;
const DUMMY_HASH_PROMISE = argon2.hash("not-a-real-password");
const BAD_CREDENTIALS = "Incorrect email or password";
const secondsLeft = (exp) => exp - Math.floor(Date.now() / 1000);
let AuthService = class AuthService {
    users;
    jwt;
    tokens;
    constructor(users, jwt, tokens) {
        this.users = users;
        this.jwt = jwt;
        this.tokens = tokens;
    }
    async register(dto) {
        if (await this.users.findByEmail(dto.email)) {
            throw new errors_1.AppException("VALIDATION_FAILED", "Validation failed", {
                fields: [
                    { path: "email", message: "This email is already registered" },
                ],
            });
        }
        const user = await this.users.create({
            email: dto.email,
            displayName: dto.displayName,
            ...(dto.username ? { username: dto.username } : {}),
            passwordHash: await argon2.hash(dto.password),
        });
        return this.issue(user, (0, node_crypto_1.randomUUID)());
    }
    async login(dto) {
        const user = await this.users.findByEmail(dto.email);
        const hash = user?.passwordHash ?? (await DUMMY_HASH_PROMISE);
        const ok = await argon2.verify(hash, dto.password);
        if (!user || !user.passwordHash || !ok)
            throw new errors_1.AppException("UNAUTHENTICATED", BAD_CREDENTIALS);
        if (user.accountStatus === "suspended") {
            throw new errors_1.AppException("FORBIDDEN", "This account is suspended. Contact an administrator.", { reason: "ACCOUNT_SUSPENDED" });
        }
        return this.issue(user, (0, node_crypto_1.randomUUID)());
    }
    async changePassword(userId, raw) {
        const parsed = account_schema_1.passwordChangeSchema.safeParse(raw);
        if (!parsed.success) {
            throw new errors_1.AppException("VALIDATION_FAILED", "Validation failed", {
                fields: parsed.error.issues.map((i) => ({ path: String(i.path[0] ?? "newPassword"), message: i.message })),
            });
        }
        const user = await this.users.findById(userId);
        if (!user)
            throw new errors_1.AppException("UNAUTHENTICATED", "You are not signed in");
        const bad = (path, message) => new errors_1.AppException("VALIDATION_FAILED", "Validation failed", { fields: [{ path, message }] });
        if (!user.passwordHash || !(await argon2.verify(user.passwordHash, parsed.data.currentPassword)))
            throw bad("currentPassword", "Incorrect password");
        if (parsed.data.currentPassword === parsed.data.newPassword)
            throw bad("newPassword", "Choose a password you are not already using");
        const passwordHash = await argon2.hash(parsed.data.newPassword);
        const now = new Date();
        const cutoff = Math.floor(now.getTime() / 1000);
        await this.users.setPassword(userId, passwordHash, now);
        await this.tokens.endSessions(userId, cutoff, Math.max(env.JWT_ACCESS_TTL_SECONDS, 1));
        const fresh = await this.users.findById(userId);
        return this.issue(fresh ?? user, (0, node_crypto_1.randomUUID)());
    }
    async socialSessionFamily(token, owner) {
        if (!token)
            throw new errors_1.AppException("UNAUTHENTICATED", "Sign in again before managing login methods");
        const p = await this.verifyRefresh(token), user = await this.users.findById(owner);
        const cutoff = user?.sessionsRevokedAt ? Math.floor(new Date(user.sessionsRevokedAt).getTime() / 1000) : null;
        if (p.sub !== owner || !user || user.accountStatus !== "active" || (cutoff !== null && (p.iat ?? 0) <= cutoff) || (await this.tokens.isFamilyRevoked(p.fam)) || (await this.tokens.isRefreshSpent(p.jti)))
            throw new errors_1.AppException("UNAUTHENTICATED", "Sign in again before managing login methods");
        return p.fam;
    }
    async refresh(refreshToken) {
        if (!refreshToken) {
            throw new errors_1.AppException("UNAUTHENTICATED", "You are not signed in");
        }
        const payload = await this.verifyRefresh(refreshToken);
        const ttl = secondsLeft(payload.exp);
        if (await this.tokens.isFamilyRevoked(payload.fam)) {
            throw new errors_1.AppException("SESSION_EXPIRED", "Your session has expired");
        }
        const user = await this.users.findById(payload.sub);
        if (!user)
            throw new errors_1.AppException("UNAUTHENTICATED", "You are not signed in");
        const endedAt = user.sessionsRevokedAt ? Math.floor(new Date(user.sessionsRevokedAt).getTime() / 1000) : null;
        if (user.accountStatus === "suspended" || (endedAt !== null && (payload.iat ?? 0) <= endedAt)) {
            throw new errors_1.AppException("SESSION_EXPIRED", "Your session has expired");
        }
        if (!(await this.tokens.consumeRefresh(payload.jti, ttl))) {
            await this.tokens.revokeFamily(payload.fam, ttl);
            throw new errors_1.AppException("SESSION_EXPIRED", "Your session has expired");
        }
        return this.issue(user, payload.fam, payload.exp);
    }
    async logout(refreshToken, accessToken) {
        let refresh;
        let access;
        if (refreshToken) {
            try {
                const payload = await this.jwt.verifyAsync(refreshToken, {
                    secret: env.JWT_REFRESH_SECRET,
                });
                if (payload.typ === "refresh")
                    refresh = payload;
            }
            catch {
            }
        }
        if (accessToken) {
            try {
                const payload = await this.jwt.verifyAsync(accessToken);
                if (payload.typ === "access")
                    access = payload;
            }
            catch {
            }
        }
        try {
            await Promise.all([
                refresh &&
                    this.tokens.revokeFamily(refresh.fam, secondsLeft(refresh.exp)),
                access && this.tokens.revokeAccess(access.jti, secondsLeft(access.exp)),
            ]);
        }
        catch {
            throw new errors_1.AppException("UNAVAILABLE", "Sign out could not be confirmed. Please retry.");
        }
    }
    async verifyRefresh(token) {
        try {
            const p = await this.jwt.verifyAsync(token, {
                secret: env.JWT_REFRESH_SECRET,
            });
            if (p.typ !== "refresh" ||
                p.ver !== 1 ||
                !p.sub ||
                !p.jti ||
                !p.fam ||
                !Number.isFinite(p.exp)) {
                throw new Error("Invalid refresh claims");
            }
            return p;
        }
        catch (e) {
            if (e instanceof jwt_1.TokenExpiredError) {
                throw new errors_1.AppException("SESSION_EXPIRED", "Your session has expired");
            }
            throw new errors_1.AppException("UNAUTHENTICATED", "Invalid refresh token");
        }
    }
    async issue(user, family, refreshExpiresAt = Math.floor(Date.now() / 1000) +
        env.JWT_REFRESH_TTL_SECONDS) {
        const revokedAt = user.sessionsRevokedAt ? new Date(user.sessionsRevokedAt).getTime() : null;
        const delay = revokedAt === null ? 0 : (Math.floor(revokedAt / 1000) + 1) * 1000 - Date.now();
        if (delay > 2000)
            throw new errors_1.AppException("UNAVAILABLE", "Session clock is out of sync. Please retry shortly.");
        if (delay > 0) {
            await new Promise(resolve => setTimeout(resolve, delay));
            const fresh = await this.users.findById(user.id);
            if (!fresh || fresh.accountStatus === "suspended" ||
                (fresh.sessionsRevokedAt ? new Date(fresh.sessionsRevokedAt).getTime() : null) !== revokedAt)
                throw new errors_1.AppException("SESSION_EXPIRED", "Your session has expired. Sign in again.");
            if (Date.now() <= (Math.floor(revokedAt / 1000) + 1) * 1000 - 1)
                throw new errors_1.AppException("UNAVAILABLE", "Session clock is out of sync. Please retry shortly.");
            user = fresh;
        }
        const accessPayload = {
            typ: "access",
            sub: user.id,
            email: user.email,
            role: user.role,
            jti: (0, node_crypto_1.randomUUID)(),
        };
        const refreshPayload = {
            ver: 1,
            typ: "refresh",
            sub: user.id,
            jti: (0, node_crypto_1.randomUUID)(),
            fam: family,
            exp: refreshExpiresAt,
        };
        const [accessToken, refreshToken] = await Promise.all([
            this.jwt.signAsync(accessPayload, {
                expiresIn: env.JWT_ACCESS_TTL_SECONDS,
            }),
            this.jwt.signAsync(refreshPayload, {
                secret: env.JWT_REFRESH_SECRET,
            }),
        ]);
        return {
            accessToken,
            expiresIn: env.JWT_ACCESS_TTL_SECONDS,
            refreshToken,
            refreshExpiresIn: Math.max(0, secondsLeft(refreshExpiresAt)),
            user,
        };
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [users_service_1.UsersService,
        jwt_1.JwtService,
        token_store_service_1.TokenStore])
], AuthService);
