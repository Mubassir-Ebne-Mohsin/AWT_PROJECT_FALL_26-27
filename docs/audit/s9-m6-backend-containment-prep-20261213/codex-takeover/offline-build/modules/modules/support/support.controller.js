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
exports.SupportInboxController = exports.SupportReportsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../../common/decorators");
const permission_decorator_1 = require("../../common/decorators/permission.decorator");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const merge_service_1 = require("./merge.service");
const support_service_1 = require("./support.service");
let SupportReportsController = class SupportReportsController {
    support;
    constructor(support) {
        this.support = support;
    }
    create(user, body) {
        return this.support.create(user, body);
    }
    list(user) {
        return this.support.listOwn(user.id);
    }
    one(user, id) {
        return this.support.own(user.id, id);
    }
    message(user, id, body) {
        return this.support.addMessage(user, id, body);
    }
};
exports.SupportReportsController = SupportReportsController;
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], SupportReportsController.prototype, "create", null);
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], SupportReportsController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(":id"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SupportReportsController.prototype, "one", null);
__decorate([
    (0, common_1.Post)(":id/messages"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], SupportReportsController.prototype, "message", null);
exports.SupportReportsController = SupportReportsController = __decorate([
    (0, swagger_1.ApiTags)("support"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("support/reports"),
    __metadata("design:paramtypes", [support_service_1.SupportService])
], SupportReportsController);
let SupportInboxController = class SupportInboxController {
    support;
    merges;
    constructor(support, merges) {
        this.support = support;
        this.merges = merges;
    }
    async merge(user, id, body) { await this.merges.change(user, id, body); return this.support.detail(user, id); }
    async unmerge(user, id, body) { await this.merges.change(user, id, body, true); return this.support.detail(user, id); }
    agents() {
        return this.support.agents();
    }
    inbox(user, query) {
        return this.support.inbox(user, query);
    }
    detail(user, id) {
        return this.support.detail(user, id);
    }
    read(user, id) {
        return this.support.markRead(user, id);
    }
    reply(user, id, body) {
        return this.support.reply(user, id, body);
    }
    update(user, id, body) {
        return this.support.update(user, id, body);
    }
};
exports.SupportInboxController = SupportInboxController;
__decorate([
    (0, common_1.Post)("inbox/:id/merge"),
    (0, common_1.HttpCode)(200),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_REPLY),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], SupportInboxController.prototype, "merge", null);
__decorate([
    (0, common_1.Post)("inbox/:id/unmerge"),
    (0, common_1.HttpCode)(200),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_REPLY),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], SupportInboxController.prototype, "unmerge", null);
__decorate([
    (0, common_1.Get)("agents"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_READ),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], SupportInboxController.prototype, "agents", null);
__decorate([
    (0, common_1.Get)("inbox"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_READ),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], SupportInboxController.prototype, "inbox", null);
__decorate([
    (0, common_1.Get)("inbox/:id"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_READ),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SupportInboxController.prototype, "detail", null);
__decorate([
    (0, common_1.Post)("inbox/:id/read"),
    (0, common_1.HttpCode)(200),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_READ),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SupportInboxController.prototype, "read", null);
__decorate([
    (0, common_1.Post)("inbox/:id/messages"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_REPLY),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], SupportInboxController.prototype, "reply", null);
__decorate([
    (0, common_1.Patch)("inbox/:id"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_REPLY),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], SupportInboxController.prototype, "update", null);
exports.SupportInboxController = SupportInboxController = __decorate([
    (0, swagger_1.ApiTags)("support"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("support"),
    __metadata("design:paramtypes", [support_service_1.SupportService, merge_service_1.MergeService])
], SupportInboxController);
