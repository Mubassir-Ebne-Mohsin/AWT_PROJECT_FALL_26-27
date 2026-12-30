"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RolesModule = void 0;
const common_1 = require("@nestjs/common");
const account_roles_service_1 = require("./account-roles.service");
const admin_metrics_export_service_1 = require("./admin-metrics-export.service");
const admin_metrics_service_1 = require("./admin-metrics.service");
const permission_guard_1 = require("./permission.guard");
const roles_controller_1 = require("./roles.controller");
let RolesModule = class RolesModule {
};
exports.RolesModule = RolesModule;
exports.RolesModule = RolesModule = __decorate([
    (0, common_1.Module)({
        controllers: [roles_controller_1.AccountController, roles_controller_1.AdminController],
        providers: [account_roles_service_1.AccountRolesService, admin_metrics_service_1.AdminMetricsService, admin_metrics_export_service_1.AdminMetricsExportService, permission_guard_1.PermissionGuard],
        exports: [account_roles_service_1.AccountRolesService, permission_guard_1.PermissionGuard],
    })
], RolesModule);
