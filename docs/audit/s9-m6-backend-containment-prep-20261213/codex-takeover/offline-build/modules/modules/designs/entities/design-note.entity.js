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
exports.DesignNote = void 0;
const typeorm_1 = require("typeorm");
let DesignNote = class DesignNote {
    id;
    designId;
    revision;
    kind;
    componentId;
    text;
    createdAt;
    updatedAt;
};
exports.DesignNote = DesignNote;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)("uuid"),
    __metadata("design:type", String)
], DesignNote.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)("uuid"),
    __metadata("design:type", String)
], DesignNote.prototype, "designId", void 0);
__decorate([
    (0, typeorm_1.Column)("integer"),
    __metadata("design:type", Number)
], DesignNote.prototype, "revision", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: "varchar", length: 16 }),
    __metadata("design:type", String)
], DesignNote.prototype, "kind", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: "varchar", length: 64, nullable: true }),
    __metadata("design:type", Object)
], DesignNote.prototype, "componentId", void 0);
__decorate([
    (0, typeorm_1.Column)("text"),
    __metadata("design:type", String)
], DesignNote.prototype, "text", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], DesignNote.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.Column)("timestamptz"),
    __metadata("design:type", Date)
], DesignNote.prototype, "updatedAt", void 0);
exports.DesignNote = DesignNote = __decorate([
    (0, typeorm_1.Entity)("design_notes")
], DesignNote);
