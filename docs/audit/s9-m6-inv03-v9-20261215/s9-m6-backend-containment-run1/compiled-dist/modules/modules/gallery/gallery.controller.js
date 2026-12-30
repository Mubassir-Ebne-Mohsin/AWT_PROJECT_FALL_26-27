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
exports.GalleryController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../../common/decorators");
const gallery_service_1 = require("./gallery.service");
let GalleryController = class GalleryController {
    gallery;
    constructor(gallery) {
        this.gallery = gallery;
    }
    publish(u, id, body) {
        return this.gallery.publish(u.id, id, body);
    }
    list(u, query) {
        return this.gallery.list(u.id, query);
    }
    get(u, id) {
        return this.gallery.get(u.id, id);
    }
    unpublish(u, id) {
        return this.gallery.unpublish(u.id, id);
    }
    remix(u, id) {
        return this.gallery.remix(u.id, id);
    }
};
exports.GalleryController = GalleryController;
__decorate([
    (0, common_1.Post)("designs/:id/gallery"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], GalleryController.prototype, "publish", null);
__decorate([
    (0, common_1.Get)("gallery"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], GalleryController.prototype, "list", null);
__decorate([
    (0, common_1.Get)("gallery/:id"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], GalleryController.prototype, "get", null);
__decorate([
    (0, common_1.Post)("gallery/:id/unpublish"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], GalleryController.prototype, "unpublish", null);
__decorate([
    (0, common_1.Post)("gallery/:id/remix"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], GalleryController.prototype, "remix", null);
exports.GalleryController = GalleryController = __decorate([
    (0, swagger_1.ApiTags)("gallery"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [gallery_service_1.GalleryService])
], GalleryController);
