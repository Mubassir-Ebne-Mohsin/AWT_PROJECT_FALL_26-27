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
exports.PreviewController = exports.PreviewRequestDto = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const nestjs_zod_1 = require("nestjs-zod");
const decorators_1 = require("../../common/decorators");
const preview_throttle_decorator_1 = require("../../common/decorators/preview-throttle.decorator");
const api_schema_1 = require("../../common/contracts/phase2/api.schema");
const preview_service_1 = require("./preview.service");
class PreviewRequestDto extends (0, nestjs_zod_1.createZodDto)(api_schema_1.previewRequestSchema) {
}
exports.PreviewRequestDto = PreviewRequestDto;
let PreviewController = class PreviewController {
    previews;
    constructor(previews) {
        this.previews = previews;
    }
    async preview(u, dto, req, res) {
        const controller = new AbortController();
        const onClose = () => {
            if (!res.writableFinished)
                controller.abort();
        };
        res.on("close", onClose);
        if (req.socket.destroyed || res.destroyed)
            controller.abort();
        try {
            return await this.previews.preview(u.id, dto, controller.signal);
        }
        finally {
            res.off("close", onClose);
        }
    }
};
exports.PreviewController = PreviewController;
__decorate([
    (0, common_1.Post)("preview"),
    (0, common_1.HttpCode)(200),
    (0, preview_throttle_decorator_1.PreviewThrottle)(),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, PreviewRequestDto, Object, Object]),
    __metadata("design:returntype", Promise)
], PreviewController.prototype, "preview", null);
exports.PreviewController = PreviewController = __decorate([
    (0, swagger_1.ApiTags)("simulation"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("simulation"),
    __metadata("design:paramtypes", [preview_service_1.PreviewService])
], PreviewController);
