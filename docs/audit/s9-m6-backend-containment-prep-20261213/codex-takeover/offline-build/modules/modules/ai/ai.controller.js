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
exports.AiController = exports.AiRequestDto = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const nestjs_zod_1 = require("nestjs-zod");
const decorators_1 = require("../../common/decorators");
const ai_schema_1 = require("../../common/contracts/phase3/ai.schema");
const ai_service_1 = require("./ai.service");
class AiRequestDto extends (0, nestjs_zod_1.createZodDto)(ai_schema_1.aiRequestSchema) {
}
exports.AiRequestDto = AiRequestDto;
let AiController = class AiController {
    ai;
    constructor(ai) {
        this.ai = ai;
    }
    readiness() {
        return this.ai.readiness();
    }
    async submit(user, dto, response) {
        const accepted = await this.ai.submit(user.id, dto);
        response.status(accepted.job.status === "pending" ? 202 : 200);
        return accepted;
    }
    get(user, id) {
        return this.ai.get(user.id, id);
    }
    evidence(user, id) {
        return this.ai.evidence(user.id, id);
    }
    cancel(user, id) {
        return this.ai.cancel(user.id, id);
    }
};
exports.AiController = AiController;
__decorate([
    (0, common_1.Get)("readiness"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AiController.prototype, "readiness", null);
__decorate([
    (0, common_1.Post)("jobs"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, AiRequestDto, Object]),
    __metadata("design:returntype", Promise)
], AiController.prototype, "submit", null);
__decorate([
    (0, common_1.Get)("jobs/:id"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], AiController.prototype, "get", null);
__decorate([
    (0, common_1.Get)("jobs/:id/evidence"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], AiController.prototype, "evidence", null);
__decorate([
    (0, common_1.Post)("jobs/:id/cancel"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], AiController.prototype, "cancel", null);
exports.AiController = AiController = __decorate([
    (0, swagger_1.ApiTags)("experimental-ai"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("ai"),
    __metadata("design:paramtypes", [ai_service_1.AiService])
], AiController);
