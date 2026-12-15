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
exports.LearnerChallengesController = void 0;
const common_1 = require("@nestjs/common");
const decorators_1 = require("../../common/decorators");
const errors_1 = require("../../common/errors");
const attempts_schema_1 = require("../../common/contracts/phase3/attempts.schema");
const learner_challenges_service_1 = require("./learner-challenges.service");
let LearnerChallengesController = class LearnerChallengesController {
    learners;
    constructor(learners) {
        this.learners = learners;
    }
    list() {
        return this.learners.list();
    }
    detail(id) {
        return this.learners.detail(id);
    }
    start(u, id) {
        return this.learners.start(u.id, id);
    }
    own(u, id) {
        return this.learners.own(u.id, id);
    }
    submit(u, id, body) {
        const parsed = attempts_schema_1.submitAttemptSchema.safeParse(body);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "A saved revision and request identity are required");
        return this.learners.submit(u.id, id, parsed.data);
    }
    progress(u) {
        return this.learners.progress(u.id);
    }
};
exports.LearnerChallengesController = LearnerChallengesController;
__decorate([
    (0, common_1.Get)("challenges"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], LearnerChallengesController.prototype, "list", null);
__decorate([
    (0, common_1.Get)("challenges/:id"),
    __param(0, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LearnerChallengesController.prototype, "detail", null);
__decorate([
    (0, common_1.Post)("challenges/:id/attempt"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], LearnerChallengesController.prototype, "start", null);
__decorate([
    (0, common_1.Get)("attempts/:id"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], LearnerChallengesController.prototype, "own", null);
__decorate([
    (0, common_1.Post)("attempts/:id/submissions"),
    (0, common_1.HttpCode)(202),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], LearnerChallengesController.prototype, "submit", null);
__decorate([
    (0, common_1.Get)("progress/challenges"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], LearnerChallengesController.prototype, "progress", null);
exports.LearnerChallengesController = LearnerChallengesController = __decorate([
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [learner_challenges_service_1.LearnerChallengesService])
], LearnerChallengesController);
