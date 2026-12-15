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
exports.AiDescribeService = void 0;
const common_1 = require("@nestjs/common");
const ai_task_service_1 = require("./ai-task.service");
const provider_1 = require("./provider");
const describe_v2_1 = require("./tasks/describe-v2");
let AiDescribeService = class AiDescribeService {
    tasks;
    provider;
    constructor(tasks, provider) {
        this.tasks = tasks;
        this.provider = provider;
    }
    prepare(owner, text, signal) {
        const { cleaned } = (0, describe_v2_1.cleanDescription)(text);
        if (!cleaned)
            return Promise.reject((0, describe_v2_1.notASystem)());
        return this.tasks.run({
            task: "describe",
            owner,
            userText: cleaned,
            request: (0, describe_v2_1.describeV2Task)(cleaned),
            parse: (0, describe_v2_1.describeV2Parse)(text, this.provider.model),
            signal,
        });
    }
};
exports.AiDescribeService = AiDescribeService;
exports.AiDescribeService = AiDescribeService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(provider_1.EXPLANATION_PROVIDER)),
    __metadata("design:paramtypes", [ai_task_service_1.AiTaskService, Object])
], AiDescribeService);
