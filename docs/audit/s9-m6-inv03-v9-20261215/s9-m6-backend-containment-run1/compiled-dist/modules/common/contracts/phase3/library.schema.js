"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.archiveStateSchema = exports.libraryListSchema = exports.libraryItemSchema = exports.libraryQuerySchema = exports.LIBRARY_SORTS = void 0;
const zod_1 = require("zod");
const graph_schema_1 = require("../phase2/graph.schema");
exports.LIBRARY_SORTS = ["updated", "name", "lastRun"];
exports.libraryQuerySchema = zod_1.z.strictObject({
    q: zod_1.z.string().trim().max(100).optional(),
    sort: zod_1.z.enum(exports.LIBRARY_SORTS).default("updated"),
    verdict: zod_1.z.enum(["pass", "strained", "fail", "none"]).optional(),
    archived: zod_1.z.enum(["active", "archived", "all"]).default("active"),
    page: zod_1.z.coerce.number().int().min(1).default(1),
    pageSize: zod_1.z.coerce.number().int().min(1).max(50).default(20),
});
const latestRunSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    kind: zod_1.z.enum(["simulation", "limits"]),
    status: zod_1.z.enum(["pending", "completed", "failed"]),
    designRevision: zod_1.z.number().int().positive(),
    createdAt: zod_1.z.iso.datetime(),
    verdict: zod_1.z.enum(["pass", "strained", "fail"]).nullable(),
    p95: zod_1.z.number().nonnegative().nullable(),
});
exports.libraryItemSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    name: zod_1.z.string(),
    description: zod_1.z.string(),
    revision: zod_1.z.number().int().positive(),
    createdAt: zod_1.z.iso.datetime(),
    updatedAt: zod_1.z.iso.datetime(),
    archivedAt: zod_1.z.iso.datetime().nullable(),
    nodeCount: zod_1.z.number().int().min(0),
    edgeCount: zod_1.z.number().int().min(0),
    latestRun: latestRunSchema.nullable(),
    preview: graph_schema_1.topologyPreviewSchema.optional(),
});
exports.libraryListSchema = zod_1.z.strictObject({
    data: zod_1.z.array(exports.libraryItemSchema).max(50),
    meta: zod_1.z.strictObject({
        page: zod_1.z.number().int().positive(),
        pageSize: zod_1.z.number().int().min(1).max(50),
        total: zod_1.z.number().int().nonnegative(),
    }),
});
exports.archiveStateSchema = zod_1.z.strictObject({
    designId: zod_1.z.uuid(),
    archived: zod_1.z.boolean(),
    archivedAt: zod_1.z.iso.datetime().nullable(),
});
