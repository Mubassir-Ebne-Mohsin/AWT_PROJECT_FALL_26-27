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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProviderClient = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("../../config");
const errors_1 = require("../../common/errors");
const zod_1 = require("zod");
const e = config_1.appConfig.env;
let ProviderClient = class ProviderClient {
    googleKeys;
    enabled(p) {
        return p === "google" ? e.GOOGLE_AUTH_ENABLED : e.GITHUB_AUTH_ENABLED;
    }
    config(p) {
        return p === "google"
            ? {
                id: e.GOOGLE_CLIENT_ID,
                secret: e.GOOGLE_CLIENT_SECRET,
                redirect: e.GOOGLE_REDIRECT_URI,
            }
            : {
                id: e.GITHUB_CLIENT_ID,
                secret: e.GITHUB_CLIENT_SECRET,
                redirect: e.GITHUB_REDIRECT_URI,
            };
    }
    metadata(p) {
        return p === "google"
            ? {
                issuer: "https://accounts.google.com",
                authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
                token_endpoint: "https://oauth2.googleapis.com/token",
            }
            : {
                issuer: "https://github.com/login/oauth",
                authorization_endpoint: "https://github.com/login/oauth/authorize",
                token_endpoint: "https://github.com/login/oauth/access_token",
            };
    }
    async authorize(t) {
        if (!this.enabled(t.provider))
            throw new errors_1.AppException("UNAVAILABLE", "This sign-in provider is not configured");
        const oauth = await Promise.resolve().then(() => __importStar(require("oauth4webapi"))), url = new URL(this.metadata(t.provider).authorization_endpoint), cfg = this.config(t.provider);
        url.search = new URLSearchParams({
            client_id: cfg.id,
            redirect_uri: cfg.redirect,
            response_type: "code",
            scope: t.provider === "google"
                ? "openid email profile"
                : "read:user user:email",
            state: t.state,
            code_challenge: await oauth.calculatePKCECodeChallenge(t.verifier),
            code_challenge_method: "S256",
            ...(t.provider === "google"
                ? { nonce: t.nonce, prompt: "select_account" }
                : {}),
        }).toString();
        return url.toString();
    }
    async exchange(t, query) {
        if (!this.enabled(t.provider))
            throw new errors_1.AppException("UNAVAILABLE", "This sign-in provider is not configured");
        try {
            const oauth = await Promise.resolve().then(() => __importStar(require("oauth4webapi"))), as = this.metadata(t.provider), cfg = this.config(t.provider), client = { client_id: cfg.id };
            const params = new URLSearchParams();
            for (const key of ["code", "state", "iss", "error", "error_description"]) {
                const value = query[key];
                if (value !== undefined) {
                    if (typeof value !== "string" || (key === "iss" && !value))
                        throw Error();
                    params.set(key, value);
                }
            }
            const checked = oauth.validateAuthResponse(as, client, params, t.state);
            const response = await oauth.authorizationCodeGrantRequest(as, client, oauth.ClientSecretPost(cfg.secret), checked, cfg.redirect, t.verifier, { signal: AbortSignal.timeout(8000) });
            const tokens = await oauth.processAuthorizationCodeResponse(as, client, response, t.provider === "google"
                ? { expectedNonce: t.nonce, requireIdToken: true }
                : {});
            if (t.provider === "google") {
                const jose = await Promise.resolve().then(() => __importStar(require("jose")));
                this.googleKeys ??= jose.createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), { timeoutDuration: 8000 });
                const { payload: p } = await jose.jwtVerify(tokens.id_token, this.googleKeys, {
                    issuer: ["https://accounts.google.com", "accounts.google.com"],
                    audience: cfg.id,
                    algorithms: ["RS256"],
                    requiredClaims: ["sub", "iat", "exp", "nonce"],
                });
                if (p.nonce !== t.nonce ||
                    typeof p.sub !== "string" ||
                    !p.sub.length ||
                    p.sub.length > 255 ||
                    (p.azp !== undefined && p.azp !== cfg.id) ||
                    (Array.isArray(p.aud) && p.aud.length > 1 && p.azp !== cfg.id))
                    throw Error();
                const email = zod_1.z.email().max(254).safeParse(p.email);
                return {
                    provider: t.provider,
                    subject: p.sub,
                    email: email.success ? email.data.toLowerCase() : null,
                    verified: p.email_verified === true,
                    name: typeof p.name === "string" ? p.name : "",
                };
            }
            const headers = {
                Authorization: `Bearer ${tokens.access_token}`,
                Accept: "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            };
            const [profileResponse, emailResponse] = await Promise.all([
                fetch("https://api.github.com/user", {
                    headers,
                    signal: AbortSignal.timeout(8000),
                    redirect: "error",
                }),
                fetch("https://api.github.com/user/emails?per_page=100", {
                    headers,
                    signal: AbortSignal.timeout(8000),
                    redirect: "error",
                }),
            ]);
            if (!profileResponse.ok || !emailResponse.ok)
                throw Error();
            const p = zod_1.z
                .object({
                id: zod_1.z.number().int().positive(),
                name: zod_1.z.string().nullable(),
                login: zod_1.z.string(),
            })
                .parse(await profileResponse.json());
            const emails = zod_1.z
                .array(zod_1.z.object({
                email: zod_1.z.email().max(254),
                verified: zod_1.z.boolean(),
                primary: zod_1.z.boolean(),
            }))
                .parse(await emailResponse.json()), email = emails.find((m) => m.primary && m.verified);
            return {
                provider: t.provider,
                subject: String(p.id),
                email: email?.email.toLowerCase() ?? null,
                verified: !!email,
                name: p.name ?? p.login,
            };
        }
        catch (error) {
            const e = error;
            if (error instanceof TypeError ||
                ["AbortError", "TimeoutError"].includes(e.name ?? "") ||
                e.code === "ERR_JWKS_TIMEOUT" ||
                (e.response?.status ?? 0) >= 500 ||
                e.response?.status === 429)
                throw new errors_1.AppException("UNAVAILABLE", "The provider is temporarily unavailable. Please retry");
            throw new errors_1.AppException("UNAUTHENTICATED", "The provider could not confirm this sign-in. Please start again");
        }
    }
};
exports.ProviderClient = ProviderClient;
exports.ProviderClient = ProviderClient = __decorate([
    (0, common_1.Injectable)()
], ProviderClient);
