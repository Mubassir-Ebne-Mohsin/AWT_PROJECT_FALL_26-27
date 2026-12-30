"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SupportModule = void 0;
const notifications_module_1 = require("../notifications/notifications.module");
const common_1 = require("@nestjs/common");
const roles_module_1 = require("../roles/roles.module");
const support_controller_1 = require("./support.controller");
const saved_replies_service_1 = require("./saved-replies.service");
const merge_service_1 = require("./merge.service");
const saved_replies_controller_1 = require("./saved-replies.controller");
const support_service_1 = require("./support.service");
let SupportModule = class SupportModule {
};
exports.SupportModule = SupportModule;
exports.SupportModule = SupportModule = __decorate([
    (0, common_1.Module)({
        imports: [roles_module_1.RolesModule, notifications_module_1.NotificationsModule],
        controllers: [support_controller_1.SupportReportsController, support_controller_1.SupportInboxController, saved_replies_controller_1.SavedRepliesController],
        providers: [support_service_1.SupportService, saved_replies_service_1.SavedRepliesService, merge_service_1.MergeService],
        exports: [support_service_1.SupportService],
    })
], SupportModule);
