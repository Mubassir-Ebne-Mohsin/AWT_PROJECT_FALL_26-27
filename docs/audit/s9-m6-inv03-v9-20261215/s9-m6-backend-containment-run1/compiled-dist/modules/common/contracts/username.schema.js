"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.usernameSchema = void 0;
const zod_1 = require("zod");
exports.usernameSchema = zod_1.z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,30}$/, "Use 3–30 letters, numbers or underscores.");
