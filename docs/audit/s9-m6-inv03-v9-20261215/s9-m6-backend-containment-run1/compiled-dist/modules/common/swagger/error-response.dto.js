"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ErrorResponseDto = exports.errorResponseSchema = void 0;
const nestjs_zod_1 = require("nestjs-zod");
const zod_1 = require("zod");
const errors_1 = require("../errors");
const codes = Object.keys(errors_1.ERROR_CODES);
exports.errorResponseSchema = zod_1.z.object({
    error: zod_1.z.object({
        code: zod_1.z.enum(codes),
        message: zod_1.z.string(),
        details: zod_1.z.unknown().optional(),
    }),
});
class ErrorResponseDto extends (0, nestjs_zod_1.createZodDto)(exports.errorResponseSchema) {
}
exports.ErrorResponseDto = ErrorResponseDto;
