"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ValidateRegionDto = exports.DuplicateRegionDto = exports.RunRegionDto = exports.PatchRegionDto = exports.CreateRegionDto = void 0;
const nestjs_zod_1 = require("nestjs-zod");
const zod_1 = require("zod");
const scenario_v2_1 = require("./engine/v2/scenario-v2");
const regionDraftScenarioDtoSchema = scenario_v2_1.versionedDraftScenarioSchema;
const source = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    revision: zod_1.z.number().int().positive(),
});
class CreateRegionDto extends (0, nestjs_zod_1.createZodDto)(zod_1.z.strictObject({
    name: zod_1.z.string().trim().min(1).max(100),
    description: zod_1.z.string().max(2000).default(""),
    scenario: regionDraftScenarioDtoSchema,
    sourceDesign: source.nullable().optional(),
})) {
}
exports.CreateRegionDto = CreateRegionDto;
class PatchRegionDto extends (0, nestjs_zod_1.createZodDto)(zod_1.z
    .strictObject({
    expectedRevision: zod_1.z.number().int().positive(),
    name: zod_1.z.string().trim().min(1).max(100).optional(),
    description: zod_1.z.string().max(2000).optional(),
    scenario: regionDraftScenarioDtoSchema.optional(),
})
    .refine((v) => Object.keys(v).length > 1, "Supply a mutable field")) {
}
exports.PatchRegionDto = PatchRegionDto;
class RunRegionDto extends (0, nestjs_zod_1.createZodDto)(zod_1.z.strictObject({
    expectedRevision: zod_1.z.number().int().positive(),
    requestId: zod_1.z.uuid(),
})) {
}
exports.RunRegionDto = RunRegionDto;
class DuplicateRegionDto extends (0, nestjs_zod_1.createZodDto)(zod_1.z.strictObject({
    expectedRevision: zod_1.z.number().int().positive(),
    name: zod_1.z.string().trim().min(1).max(100),
})) {
}
exports.DuplicateRegionDto = DuplicateRegionDto;
const ValidateRegionDtoBase = (0, nestjs_zod_1.createZodDto)(regionDraftScenarioDtoSchema);
class ValidateRegionDto extends ValidateRegionDtoBase {
}
exports.ValidateRegionDto = ValidateRegionDto;
