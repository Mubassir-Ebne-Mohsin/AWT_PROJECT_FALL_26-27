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
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiTaskCall = void 0;
const typeorm_1 = require("typeorm");
let AiTaskCall = class AiTaskCall {
    id;
    ownerId;
    task;
    provider;
    model;
    returnedModel;
    outcome;
    promptTokens;
    completionTokens;
    totalTokens;
    latencyMs;
    inputLength;
    inputHash;
    createdAt;
};
exports.AiTaskCall = AiTaskCall;
__decorate([
    (0, typeorm_1.PrimaryColumn)("uuid"),
    __metadata("design:type", String)
], AiTaskCall.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid"),
    __metadata("design:type", String)
], AiTaskCall.prototype, "ownerId", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar"),
    __metadata("design:type", String)
], AiTaskCall.prototype, "task", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar"),
    __metadata("design:type", String)
], AiTaskCall.prototype, "provider", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar"),
    __metadata("design:type", String)
], AiTaskCall.prototype, "model", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar", { nullable: true }),
    __metadata("design:type", Object)
], AiTaskCall.prototype, "returnedModel", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar"),
    __metadata("design:type", String)
], AiTaskCall.prototype, "outcome", void 0);
__decorate([
    (0, typeorm_1.Column)("integer", { nullable: true }),
    __metadata("design:type", Object)
], AiTaskCall.prototype, "promptTokens", void 0);
__decorate([
    (0, typeorm_1.Column)("integer", { nullable: true }),
    __metadata("design:type", Object)
], AiTaskCall.prototype, "completionTokens", void 0);
__decorate([
    (0, typeorm_1.Column)("integer", { nullable: true }),
    __metadata("design:type", Object)
], AiTaskCall.prototype, "totalTokens", void 0);
__decorate([
    (0, typeorm_1.Column)("integer", { nullable: true }),
    __metadata("design:type", Object)
], AiTaskCall.prototype, "latencyMs", void 0);
__decorate([
    (0, typeorm_1.Column)("integer"),
    __metadata("design:type", Number)
], AiTaskCall.prototype, "inputLength", void 0);
__decorate([
    (0, typeorm_1.Column)("char", { length: 64 }),
    __metadata("design:type", String)
], AiTaskCall.prototype, "inputHash", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], AiTaskCall.prototype, "createdAt", void 0);
exports.AiTaskCall = AiTaskCall = __decorate([
    (0, typeorm_1.Entity)("ai_task_calls")
], AiTaskCall);
