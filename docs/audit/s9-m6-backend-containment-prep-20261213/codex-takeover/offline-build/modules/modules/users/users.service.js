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
exports.UsersService = exports.normalizeEmail = void 0;
const config_1 = require("../../config");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const errors_1 = require("../../common/errors");
const role_enum_1 = require("../../common/enums/role.enum");
const user_entity_1 = require("./entities/user.entity");
const normalizeEmail = (email) => email.trim().toLowerCase();
exports.normalizeEmail = normalizeEmail;
let UsersService = class UsersService {
    repo;
    constructor(repo) {
        this.repo = repo;
    }
    findByEmail(email) {
        return this.repo.findOneBy({ email: (0, exports.normalizeEmail)(email) });
    }
    async usernameAvailable(username) {
        return !(await this.repo.existsBy({ username }));
    }
    async setUsername(id, username) {
        try {
            await this.repo.update({ id }, { username });
        }
        catch (error) {
            this.throwUsernameConflict(error);
        }
    }
    throwUsernameConflict(error) {
        if (error instanceof typeorm_2.QueryFailedError) {
            const { code, constraint } = error.driverError;
            if (code === "23505" && constraint === "uq_users_username") {
                throw new errors_1.AppException("VALIDATION_FAILED", "Validation failed", {
                    fields: [{ path: "username", message: "This username is already taken" }],
                });
            }
        }
        throw error;
    }
    findById(id) {
        return this.repo.findOneBy({ id });
    }
    async setPassword(id, passwordHash, at) {
        await this.repo.update({ id }, { passwordHash, sessionsRevokedAt: at });
    }
    async create(input) {
        try {
            return await this.repo.save(this.repo.create({
                ...input,
                email: (0, exports.normalizeEmail)(input.email),
                role: input.role ?? role_enum_1.Role.USER,
            }));
        }
        catch (error) {
            if (error instanceof typeorm_2.QueryFailedError &&
                error.driverError.code ===
                    "23505" &&
                error.driverError.constraint ===
                    "uq_users_email") {
                throw new errors_1.AppException("VALIDATION_FAILED", "Validation failed", {
                    fields: [
                        { path: "email", message: "This email is already registered" },
                    ],
                });
            }
            this.throwUsernameConflict(error);
        }
    }
    toDto(user) {
        return {
            id: user.id,
            email: user.email,
            displayName: user.displayName,
            ...(user.username ? { username: user.username } : {}),
            role: user.role,
            ...(user.passwordHash === null ? { hasPassword: false } : {}),
            ...(config_1.appConfig.env.GOOGLE_AUTH_ENABLED || config_1.appConfig.env.GITHUB_AUTH_ENABLED ? { socialAuthEnabled: true } : {}),
            createdAt: user.createdAt.toISOString(),
        };
    }
};
exports.UsersService = UsersService;
exports.UsersService = UsersService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(user_entity_1.User)),
    __metadata("design:paramtypes", [typeorm_2.Repository])
], UsersService);
