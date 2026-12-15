"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.documentDesigns = documentDesigns;
const zod_1 = require("zod");
const creation_schema_1 = require("./creation.schema");
const openapi_1 = require("../../common/contracts/phase2/openapi");
function documentDesigns(document) {
    const contract = (0, openapi_1.phase2OpenApi)();
    document.openapi = "3.1.0";
    const excluded = new Set();
    for (const [path, value] of Object.entries(contract.paths)) {
        if (excluded.has(path))
            continue;
        const actual = JSON.parse(JSON.stringify(value));
        for (const method of ["get", "post", "patch", "delete"]) {
            const operation = actual[method];
            if (operation)
                operation["x-implementation-status"] = "implemented";
        }
        document.paths["/v1" + path] = actual;
    }
    const json = (schema) => ({ "application/json": { schema } });
    document.paths["/v1/designs/prepare"] = {
        post: {
            operationId: "prepareDesign",
            security: [{ bearer: [] }],
            "x-implementation-status": "implemented",
            requestBody: {
                required: true,
                content: json(zod_1.z.toJSONSchema(zod_1.z.strictObject({ input: creation_schema_1.prepareDesignSchema }))),
            },
            responses: {
                200: {
                    description: "Validated draft; nothing persisted",
                    content: json({
                        type: "object",
                        required: ["data"],
                        properties: { data: zod_1.z.toJSONSchema(creation_schema_1.preparedDesignSchema) },
                    }),
                },
                ...Object.fromEntries([401, 422, 429, 500, 503].map((code) => [
                    code,
                    {
                        description: "Stable API error",
                        content: json({ $ref: "#/components/schemas/Error" }),
                    },
                ])),
            },
        },
    };
    Object.assign(document.components.schemas, contract.components.schemas);
}
