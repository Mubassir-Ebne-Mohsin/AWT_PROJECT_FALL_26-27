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
exports.AccountController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const config_1 = require("../../config");
const decorators_1 = require("../../common/decorators");
const auth_controller_1 = require("../auth/auth.controller");
const account_service_1 = require("./account.service");
const sensitive = { default: { limit: config_1.appConfig.env.AUTH_THROTTLE_LIMIT, ttl: 60_000 } };
let AccountController = class AccountController {
    account;
    constructor(account) {
        this.account = account;
    }
    profile(u, body) {
        return this.account.updateProfile(u.id, body);
    }
    export(u) {
        return this.account.exportData(u.id);
    }
    async remove(u, body, res) {
        await this.account.deleteAccount(u.id, body);
        res.clearCookie(auth_controller_1.REFRESH_COOKIE, (0, auth_controller_1.cookieOptions)());
    }
};
exports.AccountController = AccountController;
__decorate([
    (0, common_1.Patch)("profile"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], AccountController.prototype, "profile", null);
__decorate([
    (0, common_1.Get)("export"),
    (0, throttler_1.Throttle)(sensitive),
    (0, common_1.Header)("Cache-Control", "no-store"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AccountController.prototype, "export", null);
__decorate([
    (0, common_1.Post)("delete"),
    (0, common_1.HttpCode)(204),
    (0, throttler_1.Throttle)(sensitive),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], AccountController.prototype, "remove", null);
exports.AccountController = AccountController = __decorate([
    (0, swagger_1.ApiTags)("account"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("account"),
    __metadata("design:paramtypes", [account_service_1.AccountService])
], AccountController);
