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
exports.ReviewsController = exports.DesignReviewsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../../common/decorators");
const permission_decorator_1 = require("../../common/decorators/permission.decorator");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const review_comments_service_1 = require("./review-comments.service");
const review_grants_service_1 = require("./review-grants.service");
let DesignReviewsController = class DesignReviewsController {
    grants;
    comments;
    constructor(grants, comments) {
        this.grants = grants;
        this.comments = comments;
    }
    create(u, id, body) {
        return this.grants.create(u.id, id, body);
    }
    list(u, id) {
        return this.grants.list(u.id, id);
    }
    revoke(u, id, grantId) {
        return this.grants.revoke(u.id, id, grantId);
    }
    threadForOwner(u, id, grantId) {
        return this.comments.listForOwner(u.id, id, grantId);
    }
    reply(u, id, grantId, body) {
        return this.comments.reply(u.id, id, grantId, body);
    }
};
exports.DesignReviewsController = DesignReviewsController;
__decorate([
    (0, common_1.Post)(":id/reviews"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], DesignReviewsController.prototype, "create", null);
__decorate([
    (0, common_1.Get)(":id/reviews"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DesignReviewsController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(":id/reviews/:grantId/revoke"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("grantId", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", void 0)
], DesignReviewsController.prototype, "revoke", null);
__decorate([
    (0, common_1.Get)(":id/reviews/:grantId/comments"),
    (0, common_1.Header)("Cache-Control", "no-store"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("grantId", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", void 0)
], DesignReviewsController.prototype, "threadForOwner", null);
__decorate([
    (0, common_1.Post)(":id/reviews/:grantId/comments"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("grantId", common_1.ParseUUIDPipe)),
    __param(3, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, Object]),
    __metadata("design:returntype", void 0)
], DesignReviewsController.prototype, "reply", null);
exports.DesignReviewsController = DesignReviewsController = __decorate([
    (0, swagger_1.ApiTags)("reviews"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("designs"),
    __metadata("design:paramtypes", [review_grants_service_1.ReviewGrantsService,
        review_comments_service_1.ReviewCommentsService])
], DesignReviewsController);
let ReviewsController = class ReviewsController {
    grants;
    comments;
    constructor(grants, comments) {
        this.grants = grants;
        this.comments = comments;
    }
    sharedWithMe(u) {
        return this.grants.sharedWithMe(u.id);
    }
    view(u, id) {
        return this.grants.view(u.id, id);
    }
    thread(u, id) {
        return this.comments.listForReviewer(u.id, id);
    }
    comment(u, id, body) {
        return this.comments.create(u.id, id, body);
    }
    edit(u, id, commentId, body) {
        return this.comments.edit(u.id, id, commentId, body);
    }
    remove(u, id, commentId) {
        return this.comments.remove(u.id, id, commentId);
    }
};
exports.ReviewsController = ReviewsController;
__decorate([
    (0, common_1.Get)("shared-with-me"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.REVIEW_READ),
    (0, common_1.Header)("Cache-Control", "no-store"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], ReviewsController.prototype, "sharedWithMe", null);
__decorate([
    (0, common_1.Get)(":id"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.REVIEW_READ),
    (0, common_1.Header)("Cache-Control", "no-store"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], ReviewsController.prototype, "view", null);
__decorate([
    (0, common_1.Get)(":id/comments"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.REVIEW_READ),
    (0, common_1.Header)("Cache-Control", "no-store"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], ReviewsController.prototype, "thread", null);
__decorate([
    (0, common_1.Post)(":id/comments"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.REVIEW_READ),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], ReviewsController.prototype, "comment", null);
__decorate([
    (0, common_1.Patch)(":id/comments/:commentId"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.REVIEW_READ),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("commentId", common_1.ParseUUIDPipe)),
    __param(3, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, Object]),
    __metadata("design:returntype", void 0)
], ReviewsController.prototype, "edit", null);
__decorate([
    (0, common_1.Delete)(":id/comments/:commentId"),
    (0, common_1.HttpCode)(200),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.REVIEW_READ),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("commentId", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", void 0)
], ReviewsController.prototype, "remove", null);
exports.ReviewsController = ReviewsController = __decorate([
    (0, swagger_1.ApiTags)("reviews"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("reviews"),
    __metadata("design:paramtypes", [review_grants_service_1.ReviewGrantsService,
        review_comments_service_1.ReviewCommentsService])
], ReviewsController);
