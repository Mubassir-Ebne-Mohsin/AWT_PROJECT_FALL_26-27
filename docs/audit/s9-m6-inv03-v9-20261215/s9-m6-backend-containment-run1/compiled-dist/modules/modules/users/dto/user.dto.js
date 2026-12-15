"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserDto = exports.userResponseSchema = void 0;
const nestjs_zod_1 = require("nestjs-zod");
const zod_1 = require("zod");
const role_enum_1 = require("../../../common/enums/role.enum");
exports.userResponseSchema = zod_1.z.object({
    id: zod_1.z.uuid(),
    email: zod_1.z.string(),
    displayName: zod_1.z.string(),
    username: zod_1.z.string().optional(),
    hasPassword: zod_1.z.boolean().optional(),
    socialAuthEnabled: zod_1.z.boolean().optional(),
    role: zod_1.z.enum(role_enum_1.Role),
    createdAt: zod_1.z.string(),
});
class UserDto extends (0, nestjs_zod_1.createZodDto)(exports.userResponseSchema) {
}
exports.UserDto = UserDto;
