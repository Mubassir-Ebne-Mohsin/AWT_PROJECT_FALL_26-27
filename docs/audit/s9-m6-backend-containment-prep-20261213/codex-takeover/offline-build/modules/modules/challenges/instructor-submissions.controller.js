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
exports.InstructorSubmissionsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../../common/decorators");
const permission_decorator_1 = require("../../common/decorators/permission.decorator");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const instructor_submissions_service_1 = require("./instructor-submissions.service");
let InstructorSubmissionsController = class InstructorSubmissionsController {
    submissions;
    constructor(submissions) {
        this.submissions = submissions;
    }
    list(u, id) {
        return this.submissions.list(u.id, id);
    }
    detail(u, id) {
        return this.submissions.detail(u.id, id);
    }
    feedback(u, id, body) {
        return this.submissions.addFeedback(u.id, id, body);
    }
};
exports.InstructorSubmissionsController = InstructorSubmissionsController;
__decorate([
    (0, common_1.Get)("challenges/:id/submissions"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.CHALLENGE_MANAGE),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], InstructorSubmissionsController.prototype, "list", null);
__decorate([
    (0, common_1.Get)("submissions/:id"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.CHALLENGE_MANAGE),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], InstructorSubmissionsController.prototype, "detail", null);
__decorate([
    (0, common_1.Post)("submissions/:id/feedback"),
    (0, permission_decorator_1.RequirePermission)(account_role_enum_1.Permission.CHALLENGE_MANAGE),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], InstructorSubmissionsController.prototype, "feedback", null);
exports.InstructorSubmissionsController = InstructorSubmissionsController = __decorate([
    (0, swagger_1.ApiTags)("instructor"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("instructor"),
    __metadata("design:paramtypes", [instructor_submissions_service_1.InstructorSubmissionsService])
], InstructorSubmissionsController);
