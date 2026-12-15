"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.socialDeleteRequestSchema = exports.socialPasswordRequestSchema = exports.socialReauthRequestSchema = exports.socialProofRequestSchema = exports.socialPasswordProofSchema = exports.socialRegistrationSchema = exports.socialActionSchema = exports.socialSessionSchema = exports.proofSchema = exports.completionSchema = exports.pendingSocialSchema = exports.identitiesSchema = exports.providerAvailabilitySchema = void 0;
const zod_1 = require("zod");
const auth_dto_1 = require("../../../modules/auth/dto/auth.dto");
const account_schema_1 = require("./account.schema");
const auth_dto_2 = require("../../../modules/auth/dto/auth.dto");
exports.providerAvailabilitySchema = zod_1.z.strictObject({
    google: zod_1.z.boolean(),
    github: zod_1.z.boolean(),
});
exports.identitiesSchema = zod_1.z.strictObject({
    hasPassword: zod_1.z.boolean(),
    available: exports.providerAvailabilitySchema,
    providers: zod_1.z.array(zod_1.z.strictObject({
        provider: zod_1.z.enum(["google", "github"]),
        enabled: zod_1.z.boolean(),
        linkedAt: zod_1.z.iso.datetime(),
        lastUsedAt: zod_1.z.iso.datetime(),
    })),
});
exports.pendingSocialSchema = zod_1.z.strictObject({
    email: zod_1.z.email().nullable(),
    displayName: zod_1.z.string(),
    csrf: zod_1.z.string(),
});
exports.completionSchema = zod_1.z.strictObject({
    kind: zod_1.z.enum(["login", "linked", "proof"]),
    next: zod_1.z.string(),
    proof: zod_1.z.string().optional(),
    owner: zod_1.z.string().optional(),
    action: zod_1.z.string().optional(),
});
exports.proofSchema = zod_1.z.strictObject({
    proof: zod_1.z.string(),
    owner: zod_1.z.string(),
    action: zod_1.z.string(),
});
exports.socialSessionSchema = auth_dto_2.authSessionSchema.extend({
    next: zod_1.z.string().optional(),
});
exports.socialActionSchema = zod_1.z.enum([
    "link:google",
    "link:github",
    "unlink:google",
    "unlink:github",
    "set-password",
    "delete",
]);
const proof = zod_1.z.string().regex(/^[A-Za-z0-9_-]{43}$/);
exports.socialRegistrationSchema = auth_dto_1.registerSchema
    .omit({ email: true, password: true })
    .extend({ terms: zod_1.z.literal(true), csrf: zod_1.z.string().min(1) })
    .strict();
exports.socialPasswordProofSchema = zod_1.z.strictObject({
    password: zod_1.z.string().min(1).max(128),
    action: exports.socialActionSchema,
});
exports.socialProofRequestSchema = zod_1.z.strictObject({ proof });
exports.socialReauthRequestSchema = zod_1.z.strictObject({
    action: exports.socialActionSchema,
});
exports.socialPasswordRequestSchema = zod_1.z.strictObject({
    proof,
    newPassword: account_schema_1.newPasswordSchema,
});
exports.socialDeleteRequestSchema = zod_1.z.strictObject({
    proof,
    confirmation: zod_1.z.literal("delete my account"),
});
