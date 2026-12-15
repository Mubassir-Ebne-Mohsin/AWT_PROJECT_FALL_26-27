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
exports.RoleAudit = void 0;
const typeorm_1 = require("typeorm");
let RoleAudit = class RoleAudit {
    id;
    at;
    action;
    role;
    actorId;
    actorEmail;
    targetId;
    targetEmail;
};
exports.RoleAudit = RoleAudit;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)("uuid"),
    __metadata("design:type", String)
], RoleAudit.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], RoleAudit.prototype, "at", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: "varchar", length: 16 }),
    __metadata("design:type", String)
], RoleAudit.prototype, "action", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: "varchar", length: 16 }),
    __metadata("design:type", String)
], RoleAudit.prototype, "role", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: "uuid", nullable: true }),
    __metadata("design:type", Object)
], RoleAudit.prototype, "actorId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: "varchar", length: 254 }),
    __metadata("design:type", String)
], RoleAudit.prototype, "actorEmail", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: "uuid", nullable: true }),
    __metadata("design:type", Object)
], RoleAudit.prototype, "targetId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: "varchar", length: 254 }),
    __metadata("design:type", String)
], RoleAudit.prototype, "targetEmail", void 0);
exports.RoleAudit = RoleAudit = __decorate([
    (0, typeorm_1.Entity)("role_audit")
], RoleAudit);
