"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.actionSchema = exports.providerSchema = void 0;
exports.providerOf = providerOf;
exports.safeReturn = safeReturn;
const zod_1 = require("zod");
const errors_1 = require("../../common/errors");
exports.providerSchema = zod_1.z.enum(["google", "github"]);
var social_schema_1 = require("../../common/contracts/phase3/social.schema");
Object.defineProperty(exports, "actionSchema", { enumerable: true, get: function () { return social_schema_1.socialActionSchema; } });
function providerOf(raw) {
    const p = exports.providerSchema.safeParse(raw);
    if (!p.success)
        throw new errors_1.AppException("VALIDATION_FAILED", "Unsupported sign-in provider");
    return p.data;
}
function safeReturn(raw) {
    if (typeof raw !== "string" ||
        !raw.startsWith("/") ||
        /[\\\x00-\x20\x7f]/.test(raw))
        return "/dashboard";
    try {
        const u = new URL(raw, "https://stressforge.invalid"), p = decodeURIComponent(u.pathname);
        if (u.origin !== "https://stressforge.invalid" ||
            p.startsWith("//") ||
            /[\\\x00-\x20\x7f]/.test(p) ||
            /^\/(auth|login|register)(\/|$)/.test(p))
            return "/dashboard";
        return u.pathname + u.search + u.hash;
    }
    catch {
        return "/dashboard";
    }
}
