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
exports.SocialFlowService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const auth_service_1 = require("../auth/auth.service");
const users_service_1 = require("../users/users.service");
const user_entity_1 = require("../users/entities/user.entity");
const social_store_1 = require("./social-store");
const provider_client_1 = require("./provider-client");
const social_types_1 = require("./social.types");
const social_schema_1 = require("../../common/contracts/phase3/social.schema");
let SocialFlowService = class SocialFlowService {
    store;
    provider;
    db;
    auth;
    users;
    constructor(store, provider, db, auth, users) {
        this.store = store;
        this.provider = provider;
        this.db = db;
        this.auth = auth;
        this.users = users;
    }
    async start(provider, browser, next, purpose = "login", who) {
        if (!this.provider.enabled(provider))
            throw new errors_1.AppException("UNAVAILABLE", "This sign-in provider is not configured");
        const flow = {
            provider,
            binding: (0, social_store_1.digest)(browser),
            purpose,
            verifier: (0, social_store_1.secret)(),
            nonce: (0, social_store_1.secret)(),
            next: (0, social_types_1.safeReturn)(next),
            ...who,
        };
        const state = await this.store.put("state", flow);
        return this.provider.authorize({ ...flow, state });
    }
    async takeState(provider, state, browser) {
        const flow = await this.store.read("state", state);
        if (flow.provider !== provider || flow.binding !== (0, social_store_1.digest)(browser))
            throw new errors_1.AppException("UNAUTHENTICATED", "Sign-in browser or provider changed");
        await this.store.read("state", state, true);
        return { ...flow, state: state };
    }
    async callback(flow, query, browser, refresh) {
        const identity = await this.provider.exchange(flow, query);
        if (flow.purpose !== "login") {
            if (!flow.owner ||
                !flow.family ||
                !flow.action ||
                (await this.auth.socialSessionFamily(refresh, flow.owner)) !==
                    flow.family)
                throw new errors_1.AppException("UNAUTHENTICATED", "Your account session changed");
            if (flow.purpose === "link") {
                await this.link(flow.owner, identity);
                return {
                    completion: await this.store.put("completion", {
                        kind: "linked",
                        next: "/settings/security",
                        binding: flow.binding,
                    }, 60),
                };
            }
            const [linked] = await this.db.query("SELECT user_id FROM external_identities WHERE provider=$1 AND provider_subject=$2", [identity.provider, identity.subject]);
            if (linked?.user_id !== flow.owner)
                throw new errors_1.AppException("FORBIDDEN", "Authenticate with a provider already connected to this account");
            const proof = await this.store.put("proof", {
                owner: flow.owner,
                family: flow.family,
                binding: flow.binding,
                action: flow.action,
            }, 300);
            return {
                completion: await this.store.put("completion", {
                    kind: "proof",
                    next: "/settings/security",
                    proof,
                    owner: flow.owner,
                    action: flow.action,
                    binding: flow.binding,
                }, 60),
            };
        }
        const [linked] = await this.db.query("SELECT user_id FROM external_identities WHERE provider=$1 AND provider_subject=$2", [identity.provider, identity.subject]);
        if (linked) {
            const user = await this.users.findById(linked.user_id);
            this.active(user);
            await this.db.query("UPDATE external_identities SET last_used_at=now() WHERE provider=$1 AND provider_subject=$2", [identity.provider, identity.subject]);
            return {
                session: await this.auth.issue(user, (0, social_store_1.secret)()),
                completion: await this.store.put("completion", {
                    kind: "login",
                    next: flow.next,
                    binding: flow.binding,
                }, 60),
            };
        }
        if (!identity.verified || !identity.email)
            throw new errors_1.AppException("VALIDATION_FAILED", "A verified primary email is required to create an account");
        if (await this.users.findByEmail(identity.email))
            throw new errors_1.AppException("CONFLICT", "An account already uses this email. Sign in and connect the provider in Settings");
        const pending = await this.store.put("pending", {
            identity,
            binding: (0, social_store_1.digest)(browser),
            next: flow.next,
            csrf: (0, social_store_1.secret)(),
        });
        return { pending };
    }
    active(user) {
        if (!user)
            throw new errors_1.AppException("UNAUTHENTICATED", "This account is unavailable");
        if (user.accountStatus !== "active")
            throw new errors_1.AppException("FORBIDDEN", "This account is suspended. Contact an administrator");
    }
    async pending(ticket, browser) {
        const pending = await this.store.read("pending", ticket);
        if (pending.binding !== (0, social_store_1.digest)(browser))
            throw new errors_1.AppException("UNAUTHENTICATED", "Registration browser changed");
        return pending;
    }
    async register(ticket, browser, raw) {
        const parsed = social_schema_1.socialRegistrationSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Check your registration fields", {
                fields: parsed.error.issues.map((i) => ({
                    path: String(i.path[0]),
                    message: i.message,
                })),
            });
        const pending = await this.pending(ticket, browser);
        if (parsed.data.csrf !== pending.csrf)
            throw new errors_1.AppException("FORBIDDEN", "Registration confirmation expired");
        if (parsed.data.username &&
            !(await this.users.usernameAvailable(parsed.data.username)))
            throw new errors_1.AppException("VALIDATION_FAILED", "This username is already taken");
        await this.store.read("pending", ticket, true);
        try {
            const user = await this.db.transaction(async (m) => {
                const repo = m.getRepository(user_entity_1.User), u = await repo.save(repo.create({
                    email: pending.identity.email,
                    displayName: parsed.data.displayName,
                    username: parsed.data.username ?? null,
                    passwordHash: null,
                }));
                await m.query("INSERT INTO external_identities(user_id,provider,provider_subject) VALUES($1,$2,$3)", [u.id, pending.identity.provider, pending.identity.subject]);
                return u;
            });
            return {
                session: await this.auth.issue(user, (0, social_store_1.secret)()),
                next: pending.next,
            };
        }
        catch (e) {
            if (e &&
                typeof e === "object" &&
                "driverError" in e &&
                e.driverError?.code === "23505")
                throw new errors_1.AppException("CONFLICT", "That account or username was just registered. Start again or sign in");
            throw e;
        }
    }
    async link(owner, identity) {
        try {
            await this.db.transaction(async (m) => {
                const [u] = await m.query("SELECT account_status FROM users WHERE id=$1 FOR UPDATE", [owner]);
                if (u?.account_status !== "active")
                    throw new errors_1.AppException("FORBIDDEN", "This account is unavailable");
                await m.query("INSERT INTO external_identities(user_id,provider,provider_subject) VALUES($1,$2,$3)", [owner, identity.provider, identity.subject]);
            });
        }
        catch (e) {
            if (e &&
                typeof e === "object" &&
                "driverError" in e &&
                e.driverError?.code === "23505")
                throw new errors_1.AppException("CONFLICT", "This provider is already connected to an account. Nothing was merged");
            throw e;
        }
    }
    async proof(token, browser, owner, refresh, action, consume = true) {
        const readProof = async (once = false) => {
            try {
                return await this.store.read("proof", token, once);
            }
            catch (error) {
                if (error instanceof errors_1.AppException && error.code === "UNAUTHENTICATED")
                    throw new errors_1.AppException("FORBIDDEN", "Authenticate again for this action");
                throw error;
            }
        };
        const p = await readProof();
        if (p.binding !== (0, social_store_1.digest)(browser) ||
            p.owner !== owner ||
            p.action !== action ||
            p.family !== (await this.auth.socialSessionFamily(refresh, owner)))
            throw new errors_1.AppException("FORBIDDEN", "Authenticate again for this account and action");
        if (consume)
            await readProof(true);
        return p;
    }
};
exports.SocialFlowService = SocialFlowService;
exports.SocialFlowService = SocialFlowService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [social_store_1.SocialStore,
        provider_client_1.ProviderClient,
        typeorm_1.DataSource,
        auth_service_1.AuthService,
        users_service_1.UsersService])
], SocialFlowService);
