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
exports.SocialAccountService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const argon2 = __importStar(require("argon2"));
const config_1 = require("../../config");
const errors_1 = require("../../common/errors");
const account_schema_1 = require("../../common/contracts/phase3/account.schema");
const auth_service_1 = require("../auth/auth.service");
const token_store_service_1 = require("../auth/token-store.service");
const users_service_1 = require("../users/users.service");
const social_flow_service_1 = require("./social-flow.service");
const social_store_1 = require("./social-store");
const zod_1 = require("zod");
let SocialAccountService = class SocialAccountService {
    db;
    users;
    flow;
    auth;
    tokens;
    constructor(db, users, flow, auth, tokens) {
        this.db = db;
        this.users = users;
        this.flow = flow;
        this.auth = auth;
        this.tokens = tokens;
    }
    async methods(owner) {
        const u = await this.users.findById(owner);
        this.flow.active(u);
        const rows = await this.db.query("SELECT provider,linked_at,last_used_at FROM external_identities WHERE user_id=$1 ORDER BY provider", [owner]);
        return {
            hasPassword: !!u.passwordHash,
            available: {
                google: this.flow.provider.enabled("google"),
                github: this.flow.provider.enabled("github"),
            },
            providers: rows.map((r) => ({
                provider: r.provider,
                enabled: this.flow.provider.enabled(r.provider),
                linkedAt: new Date(r.linked_at).toISOString(),
                lastUsedAt: new Date(r.last_used_at).toISOString(),
            })),
        };
    }
    async passwordProof(owner, family, browser, action, password) {
        const user = await this.users.findById(owner);
        this.flow.active(user);
        if (typeof password !== "string" ||
            password.length > 128 ||
            !user.passwordHash ||
            !(await argon2.verify(user.passwordHash, password)))
            throw new errors_1.AppException("FORBIDDEN", "Incorrect password");
        return this.flow.store.put("proof", { owner, family, binding: (0, social_store_1.digest)(browser), action }, 300);
    }
    async unlink(owner, provider) {
        return this.db.transaction(async (m) => {
            const [u] = await m.query("SELECT password_hash,account_status FROM users WHERE id=$1 FOR UPDATE", [owner]);
            if (u?.account_status !== "active")
                throw new errors_1.AppException("FORBIDDEN", "This account is unavailable");
            const methods = await m.query("SELECT provider FROM external_identities WHERE user_id=$1", [owner]);
            if (!methods.some((p) => p.provider === provider))
                throw new errors_1.AppException("NOT_FOUND", "This provider is not connected");
            if (!u.password_hash &&
                !methods.some((p) => p.provider !== provider && this.flow.provider.enabled(p.provider)))
                throw new errors_1.AppException("CONFLICT", "Add a password or another usable provider before disconnecting your last sign-in method");
            await m.query("DELETE FROM external_identities WHERE user_id=$1 AND provider=$2", [owner, provider]);
            return { disconnected: true };
        });
    }
    async setPassword(owner, raw) {
        const parsed = zod_1.z
            .strictObject({ newPassword: account_schema_1.newPasswordSchema })
            .safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Use the existing password strength rules");
        const hash = await argon2.hash(parsed.data.newPassword), now = new Date();
        await this.db.transaction(async (m) => {
            const [u] = await m.query("SELECT password_hash,account_status FROM users WHERE id=$1 FOR UPDATE", [owner]);
            if (u?.account_status !== "active")
                throw new errors_1.AppException("FORBIDDEN", "This account is unavailable");
            if (u.password_hash)
                throw new errors_1.AppException("CONFLICT", "Use Change password for an existing password");
            await m.query("UPDATE users SET password_hash=$2,sessions_revoked_at=$3,updated_at=now() WHERE id=$1", [owner, hash, now]);
        });
        await this.tokens.endSessions(owner, Math.floor(now.getTime() / 1000), config_1.appConfig.env.JWT_ACCESS_TTL_SECONDS);
        return this.auth.issue((await this.users.findById(owner)), crypto.randomUUID());
    }
};
exports.SocialAccountService = SocialAccountService;
exports.SocialAccountService = SocialAccountService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        users_service_1.UsersService,
        social_flow_service_1.SocialFlowService,
        auth_service_1.AuthService,
        token_store_service_1.TokenStore])
], SocialAccountService);
