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
exports.AdminController = exports.AccountController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../../common/decorators");
const permission_decorator_1 = require("../../common/decorators/permission.decorator");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const account_roles_service_1 = require("./account-roles.service");
const admin_metrics_export_service_1 = require("./admin-metrics-export.service");
const admin_metrics_service_1 = require("./admin-metrics.service");
let AccountController = class AccountController {
    roles;
    constructor(roles) {
        this.roles = roles;
    }
    async mine(user) {
        return { roles: await this.roles.rolesOf(user.id) };
    }
};
exports.AccountController = AccountController;
__decorate([
    (0, common_1.Get)("roles"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AccountController.prototype, "mine", null);
exports.AccountController = AccountController = __decorate([
    (0, swagger_1.ApiTags)("account"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("account"),
    __metadata("design:paramtypes", [account_roles_service_1.AccountRolesService])
], AccountController);
let AdminController = class AdminController {
    roles;
    metrics;
    exports;
    constructor(roles, metrics, exports) {
        this.roles = roles;
        this.metrics = metrics;
        this.exports = exports;
    }
    metricsSnapshot() {
        return this.metrics.snapshot();
    }
    exportSnapshot(query) {
        return this.exports.export(query);
    }
    search(query) {
        return this.roles.search(query);
    }
    directory(query) {
        return this.roles.directory(query);
    }
    suspend(actor, id) {
        return this.roles.suspend({ id: actor.id, email: actor.email }, id);
    }
    restore(actor, id) {
        return this.roles.restore({ id: actor.id, email: actor.email }, id);
    }
    lookup(query) {
        return this.roles.lookup(query);
    }
    rolesOf(id) {
        return this.roles.rolesFor(id);
    }
    grant(actor, id, body) {
        return this.roles.grant({ id: actor.id, email: actor.email }, id, body);
    }
    revoke(actor, id, role) {
        return this.roles.revoke({ id: actor.id, email: actor.email }, id, role);
    }
    audit(query) {
        return this.roles.listAudit(query);
    }
};
exports.AdminController = AdminController;
__decorate([
    (0, common_1.Get)("metrics"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_METRICS_READ),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "metricsSnapshot", null);
__decorate([
    (0, common_1.Get)("metrics/export"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_METRICS_READ),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "exportSnapshot", null);
__decorate([
    (0, common_1.Get)("users"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_USERS_READ),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "search", null);
__decorate([
    (0, common_1.Get)("users/privileged"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_USERS_READ),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "directory", null);
__decorate([
    (0, common_1.Post)("users/:id/suspend"),
    (0, common_1.HttpCode)(200),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_USERS_SUSPEND),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "suspend", null);
__decorate([
    (0, common_1.Post)("users/:id/restore"),
    (0, common_1.HttpCode)(200),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_USERS_SUSPEND),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "restore", null);
__decorate([
    (0, common_1.Get)("users/lookup"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_USERS_READ),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "lookup", null);
__decorate([
    (0, common_1.Get)("users/:id/roles"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_USERS_READ),
    __param(0, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "rolesOf", null);
__decorate([
    (0, common_1.Post)("users/:id/roles"),
    (0, common_1.HttpCode)(200),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_ROLES_GRANT),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "grant", null);
__decorate([
    (0, common_1.Delete)("users/:id/roles/:role"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_ROLES_GRANT),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("role")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "revoke", null);
__decorate([
    (0, common_1.Get)("audit"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.ADMIN_AUDIT_READ),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminController.prototype, "audit", null);
exports.AdminController = AdminController = __decorate([
    (0, swagger_1.ApiTags)("admin"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("admin"),
    __metadata("design:paramtypes", [account_roles_service_1.AccountRolesService,
        admin_metrics_service_1.AdminMetricsService,
        admin_metrics_export_service_1.AdminMetricsExportService])
], AdminController);
