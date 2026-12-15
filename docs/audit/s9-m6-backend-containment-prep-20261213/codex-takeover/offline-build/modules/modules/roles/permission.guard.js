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
exports.PermissionGuard = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const permission_decorator_1 = require("../../common/decorators/permission.decorator");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const errors_1 = require("../../common/errors");
const account_roles_service_1 = require("./account-roles.service");
let PermissionGuard = class PermissionGuard {
    reflector;
    roles;
    constructor(reflector, roles) {
        this.reflector = reflector;
        this.roles = roles;
    }
    async canActivate(context) {
        const needed = this.reflector.getAllAndOverride(permission_decorator_1.PERMISSION_KEY, [context.getHandler(), context.getClass()]);
        if (!needed)
            return true;
        const user = context.switchToHttp().getRequest().user;
        if (!user)
            throw new errors_1.AppException("UNAUTHENTICATED", "You are not signed in");
        if (!(0, account_role_enum_1.hasPermission)(await this.roles.rolesOf(user.id), needed))
            throw new errors_1.AppException("FORBIDDEN", "You do not have permission to do that");
        return true;
    }
};
exports.PermissionGuard = PermissionGuard;
exports.PermissionGuard = PermissionGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.Reflector,
        account_roles_service_1.AccountRolesService])
], PermissionGuard);
