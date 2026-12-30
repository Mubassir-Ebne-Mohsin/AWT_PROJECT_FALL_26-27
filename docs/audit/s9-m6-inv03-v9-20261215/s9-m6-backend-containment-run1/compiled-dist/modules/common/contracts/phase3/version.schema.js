"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.versionListQuerySchema = exports.designVersionSchema = void 0;
const zod_1 = require("zod");
const api_schema_1 = require("../phase2/api.schema");
exports.designVersionSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    designId: zod_1.z.uuid(),
    revision: zod_1.z.number().int().positive(),
    origin: zod_1.z.enum(["baseline", "create", "edit", "restore"]),
    restoredFromRevision: zod_1.z.number().int().positive().nullable().default(null),
    createdAt: zod_1.z.iso.datetime(),
    snapshot: api_schema_1.designSchema,
});
exports.versionListQuerySchema = zod_1.z.strictObject({
    beforeRevision: zod_1.z.coerce.number().int().positive().optional(),
    limit: zod_1.z.coerce.number().int().min(1).max(50).default(20),
});
