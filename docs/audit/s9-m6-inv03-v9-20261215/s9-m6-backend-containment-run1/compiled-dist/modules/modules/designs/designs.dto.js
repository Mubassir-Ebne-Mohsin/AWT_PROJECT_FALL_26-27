"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrepareDesignDto = exports.PatchNoteDto = exports.CreateNoteDto = exports.WhatIfRequestDto = exports.LadderRequestDto = exports.FixesRequestDto = exports.RestoreVersionDto = exports.ValidateDesignDto = exports.RunRequestDto = exports.PatchDesignDto = exports.CreateDesignDto = void 0;
const zod_1 = require("zod");
const nestjs_zod_1 = require("nestjs-zod");
const api_schema_1 = require("../../common/contracts/phase2/api.schema");
class CreateDesignDto extends (0, nestjs_zod_1.createZodDto)(api_schema_1.createDesignSchema) {
}
exports.CreateDesignDto = CreateDesignDto;
class PatchDesignDto extends (0, nestjs_zod_1.createZodDto)(api_schema_1.patchDesignSchema) {
}
exports.PatchDesignDto = PatchDesignDto;
class RunRequestDto extends (0, nestjs_zod_1.createZodDto)(api_schema_1.runRequestSchema) {
}
exports.RunRequestDto = RunRequestDto;
class ValidateDesignDto extends (0, nestjs_zod_1.createZodDto)(api_schema_1.validateRequestSchema) {
}
exports.ValidateDesignDto = ValidateDesignDto;
const creation_schema_1 = require("./creation.schema");
const history_schema_1 = require("../../common/contracts/phase3/history.schema");
const fixes_schema_1 = require("../../common/contracts/phase3/fixes.schema");
const ladder_schema_1 = require("../../common/contracts/phase3/ladder.schema");
class RestoreVersionDto extends (0, nestjs_zod_1.createZodDto)(history_schema_1.restoreVersionRequestSchema) {
}
exports.RestoreVersionDto = RestoreVersionDto;
class FixesRequestDto extends (0, nestjs_zod_1.createZodDto)(fixes_schema_1.fixesRequestSchema) {
}
exports.FixesRequestDto = FixesRequestDto;
class LadderRequestDto extends (0, nestjs_zod_1.createZodDto)(ladder_schema_1.ladderRequestSchema) {
}
exports.LadderRequestDto = LadderRequestDto;
const what_if_schema_1 = require("../../common/contracts/phase3/what-if.schema");
class WhatIfRequestDto extends (0, nestjs_zod_1.createZodDto)(what_if_schema_1.whatIfRequestSchema) {
}
exports.WhatIfRequestDto = WhatIfRequestDto;
const notes_schema_1 = require("../../common/contracts/phase3/notes.schema");
class CreateNoteDto extends (0, nestjs_zod_1.createZodDto)(notes_schema_1.createNoteRequestSchema) {
}
exports.CreateNoteDto = CreateNoteDto;
class PatchNoteDto extends (0, nestjs_zod_1.createZodDto)(notes_schema_1.patchNoteRequestSchema) {
}
exports.PatchNoteDto = PatchNoteDto;
class PrepareDesignDto extends (0, nestjs_zod_1.createZodDto)(zod_1.z.strictObject({ input: creation_schema_1.prepareDesignSchema })) {
}
exports.PrepareDesignDto = PrepareDesignDto;
