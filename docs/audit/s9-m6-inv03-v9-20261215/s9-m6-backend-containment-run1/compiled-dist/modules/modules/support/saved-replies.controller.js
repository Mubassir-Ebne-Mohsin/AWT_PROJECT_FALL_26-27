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
exports.SavedRepliesController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../../common/decorators");
const permission_decorator_1 = require("../../common/decorators/permission.decorator");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const saved_replies_service_1 = require("./saved-replies.service");
let SavedRepliesController = class SavedRepliesController {
    saved;
    constructor(saved) {
        this.saved = saved;
    }
    list(u) { return this.saved.list(u.id); }
    create(u, b) { return this.saved.create(u, b); }
    edit(u, id, b) { return this.saved.edit(u, id, b); }
    remove(u, id, b) { return this.saved.remove(u, id, b); }
    preview(u, id, b) { return this.saved.preview(u, id, b); }
};
exports.SavedRepliesController = SavedRepliesController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], SavedRepliesController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], SavedRepliesController.prototype, "create", null);
__decorate([
    (0, common_1.Patch)(":id"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], SavedRepliesController.prototype, "edit", null);
__decorate([
    (0, common_1.Delete)(":id"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], SavedRepliesController.prototype, "remove", null);
__decorate([
    (0, common_1.Post)(":id/preview"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], SavedRepliesController.prototype, "preview", null);
exports.SavedRepliesController = SavedRepliesController = __decorate([
    (0, swagger_1.ApiTags)("support"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("support/saved-replies"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.SUPPORT_INBOX_REPLY),
    __metadata("design:paramtypes", [saved_replies_service_1.SavedRepliesService])
], SavedRepliesController);
