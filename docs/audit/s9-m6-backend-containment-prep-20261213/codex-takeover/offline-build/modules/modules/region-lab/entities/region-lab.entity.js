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
exports.RegionExecutionSlot = exports.RegionRequest = exports.RegionRun = exports.RegionVersion = exports.RegionExperiment = void 0;
const typeorm_1 = require("typeorm");
let RegionExperiment = class RegionExperiment {
    id;
    ownerId;
    name;
    description;
    revision;
    createdAt;
    updatedAt;
};
exports.RegionExperiment = RegionExperiment;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)("uuid"),
    __metadata("design:type", String)
], RegionExperiment.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid"),
    __metadata("design:type", String)
], RegionExperiment.prototype, "ownerId", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar", { length: 100 }),
    __metadata("design:type", String)
], RegionExperiment.prototype, "name", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar", { length: 2000 }),
    __metadata("design:type", String)
], RegionExperiment.prototype, "description", void 0);
__decorate([
    (0, typeorm_1.Column)("integer"),
    __metadata("design:type", Number)
], RegionExperiment.prototype, "revision", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], RegionExperiment.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], RegionExperiment.prototype, "updatedAt", void 0);
exports.RegionExperiment = RegionExperiment = __decorate([
    (0, typeorm_1.Entity)("region_lab_experiments")
], RegionExperiment);
let RegionVersion = class RegionVersion {
    experimentId;
    revision;
    snapshot;
    inputHash;
    createdAt;
};
exports.RegionVersion = RegionVersion;
__decorate([
    (0, typeorm_1.PrimaryColumn)("uuid"),
    __metadata("design:type", String)
], RegionVersion.prototype, "experimentId", void 0);
__decorate([
    (0, typeorm_1.PrimaryColumn)("integer"),
    __metadata("design:type", Number)
], RegionVersion.prototype, "revision", void 0);
__decorate([
    (0, typeorm_1.Column)("jsonb"),
    __metadata("design:type", Object)
], RegionVersion.prototype, "snapshot", void 0);
__decorate([
    (0, typeorm_1.Column)("char", { length: 64 }),
    __metadata("design:type", String)
], RegionVersion.prototype, "inputHash", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], RegionVersion.prototype, "createdAt", void 0);
exports.RegionVersion = RegionVersion = __decorate([
    (0, typeorm_1.Entity)("region_lab_versions")
], RegionVersion);
let RegionRun = class RegionRun {
    id;
    ownerId;
    experimentId;
    experimentRevision;
    requestId;
    inputHash;
    engineVersion;
    snapshot;
    status;
    result;
    failure;
    leaseToken;
    leaseExpiresAt;
    workerInstance;
    createdAt;
    startedAt;
    finishedAt;
};
exports.RegionRun = RegionRun;
__decorate([
    (0, typeorm_1.PrimaryColumn)("uuid"),
    __metadata("design:type", String)
], RegionRun.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid"),
    __metadata("design:type", String)
], RegionRun.prototype, "ownerId", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid"),
    __metadata("design:type", String)
], RegionRun.prototype, "experimentId", void 0);
__decorate([
    (0, typeorm_1.Column)("integer"),
    __metadata("design:type", Number)
], RegionRun.prototype, "experimentRevision", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid"),
    __metadata("design:type", String)
], RegionRun.prototype, "requestId", void 0);
__decorate([
    (0, typeorm_1.Column)("char", { length: 64 }),
    __metadata("design:type", String)
], RegionRun.prototype, "inputHash", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar", { length: 80 }),
    __metadata("design:type", String)
], RegionRun.prototype, "engineVersion", void 0);
__decorate([
    (0, typeorm_1.Column)("jsonb"),
    __metadata("design:type", Object)
], RegionRun.prototype, "snapshot", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar", { length: 12 }),
    __metadata("design:type", String)
], RegionRun.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)("jsonb", { nullable: true }),
    __metadata("design:type", Object)
], RegionRun.prototype, "result", void 0);
__decorate([
    (0, typeorm_1.Column)("jsonb", { nullable: true }),
    __metadata("design:type", Object)
], RegionRun.prototype, "failure", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid", { nullable: true }),
    __metadata("design:type", Object)
], RegionRun.prototype, "leaseToken", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz", { nullable: true }),
    __metadata("design:type", Object)
], RegionRun.prototype, "leaseExpiresAt", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid", { nullable: true }),
    __metadata("design:type", Object)
], RegionRun.prototype, "workerInstance", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], RegionRun.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz", { nullable: true }),
    __metadata("design:type", Object)
], RegionRun.prototype, "startedAt", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz", { nullable: true }),
    __metadata("design:type", Object)
], RegionRun.prototype, "finishedAt", void 0);
exports.RegionRun = RegionRun = __decorate([
    (0, typeorm_1.Entity)("region_lab_runs")
], RegionRun);
let RegionRequest = class RegionRequest {
    ownerId;
    requestId;
    experimentId;
    experimentRevision;
    inputHash;
    originalRunId;
    currentRunId;
    lastStatus;
    createdAt;
};
exports.RegionRequest = RegionRequest;
__decorate([
    (0, typeorm_1.PrimaryColumn)("uuid"),
    __metadata("design:type", String)
], RegionRequest.prototype, "ownerId", void 0);
__decorate([
    (0, typeorm_1.PrimaryColumn)("uuid"),
    __metadata("design:type", String)
], RegionRequest.prototype, "requestId", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid"),
    __metadata("design:type", String)
], RegionRequest.prototype, "experimentId", void 0);
__decorate([
    (0, typeorm_1.Column)("integer"),
    __metadata("design:type", Number)
], RegionRequest.prototype, "experimentRevision", void 0);
__decorate([
    (0, typeorm_1.Column)("char", { length: 64 }),
    __metadata("design:type", String)
], RegionRequest.prototype, "inputHash", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid"),
    __metadata("design:type", String)
], RegionRequest.prototype, "originalRunId", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid", { nullable: true }),
    __metadata("design:type", Object)
], RegionRequest.prototype, "currentRunId", void 0);
__decorate([
    (0, typeorm_1.Column)("varchar", { length: 12 }),
    __metadata("design:type", String)
], RegionRequest.prototype, "lastStatus", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], RegionRequest.prototype, "createdAt", void 0);
exports.RegionRequest = RegionRequest = __decorate([
    (0, typeorm_1.Entity)("region_lab_requests")
], RegionRequest);
let RegionExecutionSlot = class RegionExecutionSlot {
    id;
    runId;
    leaseToken;
    leaseExpiresAt;
};
exports.RegionExecutionSlot = RegionExecutionSlot;
__decorate([
    (0, typeorm_1.PrimaryColumn)("integer"),
    __metadata("design:type", Number)
], RegionExecutionSlot.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid", { nullable: true }),
    __metadata("design:type", Object)
], RegionExecutionSlot.prototype, "runId", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid", { nullable: true }),
    __metadata("design:type", Object)
], RegionExecutionSlot.prototype, "leaseToken", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz", { nullable: true }),
    __metadata("design:type", Object)
], RegionExecutionSlot.prototype, "leaseExpiresAt", void 0);
exports.RegionExecutionSlot = RegionExecutionSlot = __decorate([
    (0, typeorm_1.Entity)("region_lab_execution_slot")
], RegionExecutionSlot);
