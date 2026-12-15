"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.preparedDesignSchema = exports.prepareDesignSchema = void 0;
const zod_1 = require("zod");
const api_schema_1 = require("../../common/contracts/phase2/api.schema");
const graph_schema_1 = require("../../common/contracts/phase2/graph.schema");
exports.prepareDesignSchema = zod_1.z.discriminatedUnion("source", [
    zod_1.z.strictObject({
        source: zod_1.z.literal("blank"),
        name: zod_1.z.string().trim().min(1).max(100),
        region: graph_schema_1.region,
        start: zod_1.z.enum(["clients", "empty"]),
        preset: zod_1.z.enum(["steady", "evening", "flash", "launch", "ingest"]),
    }),
    zod_1.z.strictObject({ source: zod_1.z.literal("import"), text: zod_1.z.string().max(65536) }),
    zod_1.z.strictObject({
        source: zod_1.z.literal("scripted"),
        text: zod_1.z.string().trim().min(1).max(1000),
    }),
]);
exports.preparedDesignSchema = zod_1.z.strictObject({
    design: api_schema_1.createDesignSchema,
    assumptions: zod_1.z.array(zod_1.z.string().max(300)).max(10),
});
