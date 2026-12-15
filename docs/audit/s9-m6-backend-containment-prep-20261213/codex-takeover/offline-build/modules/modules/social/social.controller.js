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
exports.SocialController = void 0;
const social_schema_1 = require("../../common/contracts/phase3/social.schema");
const common_1 = require("@nestjs/common");
const throttler_1 = require("@nestjs/throttler");
const zod_1 = require("zod");
const config_1 = require("../../config");
const decorators_1 = require("../../common/decorators");
const errors_1 = require("../../common/errors");
const users_service_1 = require("../users/users.service");
const account_service_1 = require("../account/account.service");
const auth_service_1 = require("../auth/auth.service");
const auth_controller_1 = require("../auth/auth.controller");
const social_flow_service_1 = require("./social-flow.service");
const social_account_service_1 = require("./social-account.service");
const social_types_1 = require("./social.types");
const social_store_1 = require("./social-store");
const BROWSER = "sf_oauth_browser", PENDING = "sf_oauth_pending", COMPLETE = "sf_oauth_complete";
const options = () => ({
    ...(0, auth_controller_1.cookieOptions)(),
    path: "/v1/auth",
    maxAge: 600000,
});
let SocialController = class SocialController {
    flow;
    accounts;
    account;
    auth;
    users;
    constructor(flow, accounts, account, auth, users) {
        this.flow = flow;
        this.accounts = accounts;
        this.account = account;
        this.auth = auth;
        this.users = users;
    }
    browser(req, res) {
        let b = req.cookies?.[BROWSER];
        if (typeof b !== "string" || !/^[\w-]{43}$/.test(b)) {
            if (!res)
                throw new errors_1.AppException("UNAUTHENTICATED", "Start sign-in again in this browser");
            b = (0, social_store_1.secret)();
        }
        if (res)
            res.cookie(BROWSER, b, options());
        return b;
    }
    input(schema, raw) {
        const p = schema.safeParse(raw);
        if (!p.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Check the account action fields");
        return p.data;
    }
    origin(req) {
        if (req.method === "POST" &&
            (!req.body || typeof req.body !== "object" || Array.isArray(req.body)))
            throw new errors_1.AppException("VALIDATION_FAILED", "Send a JSON object");
        if (req.headers.origin !== new URL(config_1.appConfig.env.FRONTEND_URL).origin)
            throw new errors_1.AppException("FORBIDDEN", "This action must start on StressForge");
    }
    session(res, session) {
        res.cookie(auth_controller_1.REFRESH_COOKIE, session.refreshToken, {
            ...(0, auth_controller_1.cookieOptions)(),
            maxAge: session.refreshExpiresIn * 1000,
        });
        return {
            accessToken: session.accessToken,
            expiresIn: session.expiresIn,
            user: this.users.toDto(session.user),
        };
    }
    providers() {
        return {
            google: this.flow.provider.enabled("google"),
            github: this.flow.provider.enabled("github"),
        };
    }
    async start(raw, next, req, res) {
        const provider = (0, social_types_1.providerOf)(raw);
        const url = await this.flow.start(provider, this.browser(req, res), next);
        res.redirect(303, url);
    }
    async callback(raw, query, req, res) {
        const front = config_1.appConfig.env.FRONTEND_URL.replace(/\/$/, "");
        try {
            const provider = (0, social_types_1.providerOf)(raw), browser = this.browser(req), flow = await this.flow.takeState(provider, query.state, browser);
            if (query.error)
                throw new errors_1.AppException("UNAUTHENTICATED", "Provider declined");
            const result = await this.flow.callback(flow, query, browser, req.cookies?.[auth_controller_1.REFRESH_COOKIE]);
            if (result.session)
                this.session(res, result.session);
            if (result.pending) {
                res.cookie(PENDING, result.pending, options());
                res.redirect(303, front + "/register?social=1");
                return;
            }
            res.cookie(COMPLETE, result.completion, { ...options(), maxAge: 60000 });
            res.redirect(303, front + "/auth/complete?oauth=1");
        }
        catch (e) {
            const code = e instanceof errors_1.AppException ? e.code : "INTERNAL";
            const reason = code === "VALIDATION_FAILED"
                ? "verified-email-required"
                : code === "CONFLICT"
                    ? "email-or-identity-conflict"
                    : code === "FORBIDDEN"
                        ? "account-unavailable"
                        : code === "UNAVAILABLE"
                            ? "provider-unavailable"
                            : query.error === "access_denied"
                                ? "authorization-canceled"
                                : "sign-in-failed";
            res.redirect(303, front + "/login?social_error=" + reason);
        }
    }
    async completion(req, res) {
        const token = req.cookies?.[COMPLETE], b = this.browser(req), c = await this.flow.store.read("completion", token);
        if (c.binding !== (0, social_store_1.digest)(b))
            throw new errors_1.AppException("FORBIDDEN", "Completion browser changed");
        await this.flow.store.read("completion", token, true);
        res.clearCookie(COMPLETE, options());
        return {
            kind: c.kind,
            next: c.next,
            ...(c.proof ? { proof: c.proof, owner: c.owner, action: c.action } : {}),
        };
    }
    async pending(req) {
        const p = await this.flow.pending(req.cookies?.[PENDING], this.browser(req));
        return {
            email: p.identity.email,
            displayName: p.identity.name
                .replace(/[\u0000-\u001f\u007f]/g, "")
                .slice(0, 60),
            csrf: p.csrf,
        };
    }
    async register(raw, req, res) {
        this.origin(req);
        const result = await this.flow.register(req.cookies?.[PENDING], this.browser(req), raw);
        res.clearCookie(PENDING, options());
        return { ...this.session(res, result.session), next: result.next };
    }
    identities(u) {
        return this.accounts.methods(u.id);
    }
    async reauthenticate(u, body, req, res) {
        this.origin(req);
        this.input(social_schema_1.socialPasswordProofSchema, body);
        const action = social_types_1.actionSchema.safeParse(body.action);
        if (!action.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Choose a supported account action");
        const browser = this.browser(req, res), family = await this.auth.socialSessionFamily(req.cookies?.[auth_controller_1.REFRESH_COOKIE], u.id);
        return {
            proof: await this.accounts.passwordProof(u.id, family, browser, action.data, body.password),
            action: action.data,
            owner: u.id,
        };
    }
    async link(u, raw, body, req) {
        this.origin(req);
        this.input(social_schema_1.socialProofRequestSchema, body);
        const provider = (0, social_types_1.providerOf)(raw), browser = this.browser(req);
        const proof = await this.flow.proof(body.proof, browser, u.id, req.cookies?.[auth_controller_1.REFRESH_COOKIE], `link:${provider}`);
        return {
            url: await this.flow.start(provider, browser, "/settings/security", "link", { owner: u.id, family: proof.family, action: `link:${provider}` }),
        };
    }
    async providerReauth(u, raw, body, req, res) {
        this.origin(req);
        this.input(social_schema_1.socialReauthRequestSchema, body);
        const provider = (0, social_types_1.providerOf)(raw), action = social_types_1.actionSchema.safeParse(body.action);
        if (!action.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Choose a supported account action");
        const methods = await this.accounts.methods(u.id);
        if (!methods.providers.some((p) => p.provider === provider))
            throw new errors_1.AppException("FORBIDDEN", "Use a connected provider to authenticate");
        const browser = this.browser(req, res), family = await this.auth.socialSessionFamily(req.cookies?.[auth_controller_1.REFRESH_COOKIE], u.id);
        return {
            url: await this.flow.start(provider, browser, "/settings/security", "reauth", { owner: u.id, family, action: action.data }),
        };
    }
    async unlink(u, raw, body, req) {
        this.origin(req);
        this.input(social_schema_1.socialProofRequestSchema, body);
        const provider = (0, social_types_1.providerOf)(raw);
        await this.flow.proof(body.proof, this.browser(req), u.id, req.cookies?.[auth_controller_1.REFRESH_COOKIE], `unlink:${provider}`);
        return this.accounts.unlink(u.id, provider);
    }
    async password(u, body, req, res) {
        this.origin(req);
        this.input(social_schema_1.socialPasswordRequestSchema, body);
        await this.flow.proof(body.proof, this.browser(req), u.id, req.cookies?.[auth_controller_1.REFRESH_COOKIE], "set-password");
        return this.session(res, await this.accounts.setPassword(u.id, { newPassword: body.newPassword }));
    }
    async remove(u, body, req, res) {
        this.origin(req);
        this.input(social_schema_1.socialDeleteRequestSchema, body);
        const confirmation = zod_1.z
            .literal("delete my account")
            .safeParse(body.confirmation);
        if (!confirmation.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Type delete my account to confirm");
        const user = await this.users.findById(u.id);
        if (user?.passwordHash)
            throw new errors_1.AppException("FORBIDDEN", "Use your current password to delete this account");
        await this.flow.proof(body.proof, this.browser(req), u.id, req.cookies?.[auth_controller_1.REFRESH_COOKIE], "delete");
        await this.account.deleteAccount(u.id, { confirmation: confirmation.data }, u.id);
        res.clearCookie(auth_controller_1.REFRESH_COOKIE, (0, auth_controller_1.cookieOptions)());
    }
};
exports.SocialController = SocialController;
__decorate([
    (0, decorators_1.Public)(),
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Get)("providers"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], SocialController.prototype, "providers", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Get)(":provider/start"),
    __param(0, (0, common_1.Param)("provider")),
    __param(1, (0, common_1.Query)("next")),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "start", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Get)(":provider/callback"),
    __param(0, (0, common_1.Param)("provider")),
    __param(1, (0, common_1.Query)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "callback", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Get)("oauth/completion"),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "completion", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Get)("oauth/pending"),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "pending", null);
__decorate([
    (0, decorators_1.Public)(),
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Post)("oauth/register"),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "register", null);
__decorate([
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Get)("oauth/identities"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], SocialController.prototype, "identities", null);
__decorate([
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Post)("reauthenticate"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "reauthenticate", null);
__decorate([
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Post)("oauth/:provider/link"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("provider")),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "link", null);
__decorate([
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Post)("oauth/:provider/reauth"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("provider")),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Req)()),
    __param(4, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "providerReauth", null);
__decorate([
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Post)("oauth/:provider/unlink"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("provider")),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "unlink", null);
__decorate([
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Post)("oauth/password"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "password", null);
__decorate([
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Post)("oauth/delete"),
    (0, common_1.HttpCode)(204),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SocialController.prototype, "remove", null);
exports.SocialController = SocialController = __decorate([
    (0, common_1.Controller)("auth"),
    (0, throttler_1.Throttle)({ default: { limit: config_1.appConfig.env.AUTH_THROTTLE_LIMIT, ttl: 60000 } }),
    __metadata("design:paramtypes", [social_flow_service_1.SocialFlowService,
        social_account_service_1.SocialAccountService,
        account_service_1.AccountService,
        auth_service_1.AuthService,
        users_service_1.UsersService])
], SocialController);
