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
exports.AiTasksController = exports.AiWhatIfRequestDto = exports.AiFixIntentRequestDto = exports.AiDescribeRequestDto = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const nestjs_zod_1 = require("nestjs-zod");
const decorators_1 = require("../../common/decorators");
const ai_tasks_schema_1 = require("../../common/contracts/phase3/ai-tasks.schema");
const ai_describe_service_1 = require("./ai-describe.service");
const ai_fix_intent_service_1 = require("./ai-fix-intent.service");
const ai_task_service_1 = require("./ai-task.service");
const ai_what_if_service_1 = require("./ai-what-if.service");
class AiDescribeRequestDto extends (0, nestjs_zod_1.createZodDto)(ai_tasks_schema_1.aiDescribeRequestSchema) {
}
exports.AiDescribeRequestDto = AiDescribeRequestDto;
class AiFixIntentRequestDto extends (0, nestjs_zod_1.createZodDto)(ai_tasks_schema_1.aiFixIntentRequestSchema) {
}
exports.AiFixIntentRequestDto = AiFixIntentRequestDto;
class AiWhatIfRequestDto extends (0, nestjs_zod_1.createZodDto)(ai_tasks_schema_1.aiWhatIfRequestSchema) {
}
exports.AiWhatIfRequestDto = AiWhatIfRequestDto;
let AiTasksController = class AiTasksController {
    tasks;
    describe;
    fixIntentService;
    whatIfService;
    constructor(tasks, describe, fixIntentService, whatIfService) {
        this.tasks = tasks;
        this.describe = describe;
        this.fixIntentService = fixIntentService;
        this.whatIfService = whatIfService;
    }
    async readiness(user) {
        return { tasks: await Promise.all(ai_tasks_schema_1.AI_TASK_NAMES.map((task) => this.tasks.readiness(task, user.id))) };
    }
    async prepare(user, dto, req, res) {
        return this.cancellable(req, res, (signal) => this.describe.prepare(user.id, dto.text, signal));
    }
    async fixIntent(user, dto, req, res) {
        return this.cancellable(req, res, (signal) => this.fixIntentService.interpret(user.id, dto.goal, signal));
    }
    async whatIf(user, dto, req, res) {
        return this.cancellable(req, res, (signal) => this.whatIfService.interpret(user.id, dto.text, signal));
    }
    async cancellable(req, res, work) {
        const controller = new AbortController();
        const onClose = () => {
            if (!res.writableFinished)
                controller.abort();
        };
        res.on("close", onClose);
        if (req.socket.destroyed || res.destroyed)
            controller.abort();
        try {
            return await work(controller.signal);
        }
        finally {
            res.off("close", onClose);
        }
    }
};
exports.AiTasksController = AiTasksController;
__decorate([
    (0, common_1.Get)("readiness"),
    __param(0, (0, decorators_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AiTasksController.prototype, "readiness", null);
__decorate([
    (0, common_1.Post)("describe"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, AiDescribeRequestDto, Object, Object]),
    __metadata("design:returntype", Promise)
], AiTasksController.prototype, "prepare", null);
__decorate([
    (0, common_1.Post)("fix-intent"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, AiFixIntentRequestDto, Object, Object]),
    __metadata("design:returntype", Promise)
], AiTasksController.prototype, "fixIntent", null);
__decorate([
    (0, common_1.Post)("what-if"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, AiWhatIfRequestDto, Object, Object]),
    __metadata("design:returntype", Promise)
], AiTasksController.prototype, "whatIf", null);
exports.AiTasksController = AiTasksController = __decorate([
    (0, swagger_1.ApiTags)("experimental-ai"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("ai/tasks"),
    __metadata("design:paramtypes", [ai_task_service_1.AiTaskService,
        ai_describe_service_1.AiDescribeService,
        ai_fix_intent_service_1.AiFixIntentService,
        ai_what_if_service_1.AiWhatIfService])
], AiTasksController);
