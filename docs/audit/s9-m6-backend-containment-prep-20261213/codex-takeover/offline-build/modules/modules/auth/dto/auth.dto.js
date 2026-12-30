"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthSessionDto = exports.LoginDto = exports.UsernameAvailabilityDto = exports.UsernameCheckDto = exports.RegisterDto = exports.authSessionSchema = exports.loginSchema = exports.registerSchema = void 0;
const nestjs_zod_1 = require("nestjs-zod");
const zod_1 = require("zod");
const user_dto_1 = require("../../users/dto/user.dto");
const username_schema_1 = require("../../../common/contracts/username.schema");
const email = zod_1.z.string().trim().toLowerCase().max(254).email();
const newPassword = zod_1.z
    .string()
    .min(8, "Use at least 8 characters")
    .max(128, "Use at most 128 characters")
    .regex(/^(?=.*[A-Za-z])(?=.*\d)/, "Include at least one letter and one number");
exports.registerSchema = zod_1.z.object({
    email,
    password: newPassword,
    username: username_schema_1.usernameSchema.optional(),
    displayName: zod_1.z.string().trim().min(1, "Enter a display name").max(60),
});
exports.loginSchema = zod_1.z.object({
    email,
    password: zod_1.z.string().min(1, "Enter your password").max(128),
});
exports.authSessionSchema = zod_1.z.object({
    accessToken: zod_1.z.string(),
    expiresIn: zod_1.z.number().int(),
    user: user_dto_1.userResponseSchema,
});
class RegisterDto extends (0, nestjs_zod_1.createZodDto)(exports.registerSchema) {
}
exports.RegisterDto = RegisterDto;
class UsernameCheckDto extends (0, nestjs_zod_1.createZodDto)(zod_1.z.strictObject({ username: username_schema_1.usernameSchema })) {
}
exports.UsernameCheckDto = UsernameCheckDto;
class UsernameAvailabilityDto extends (0, nestjs_zod_1.createZodDto)(zod_1.z.object({ available: zod_1.z.boolean() })) {
}
exports.UsernameAvailabilityDto = UsernameAvailabilityDto;
class LoginDto extends (0, nestjs_zod_1.createZodDto)(exports.loginSchema) {
}
exports.LoginDto = LoginDto;
class AuthSessionDto extends (0, nestjs_zod_1.createZodDto)(exports.authSessionSchema) {
}
exports.AuthSessionDto = AuthSessionDto;
