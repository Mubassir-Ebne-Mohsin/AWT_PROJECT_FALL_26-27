"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inputFingerprint = inputFingerprint;
const node_crypto_1 = require("node:crypto");
const graph_schema_1 = require("./graph.schema");
function canonical(value) {
    if (value === null || typeof value !== "object")
        return JSON.stringify(value);
    if (Array.isArray(value))
        return "[" + value.map(canonical).join(",") + "]";
    const object = value;
    return "{" + Object.keys(object).sort().map(key => JSON.stringify(key) + ":" + canonical(object[key])).join(",") + "}";
}
function inputFingerprint(input, engineVersion = graph_schema_1.MODEL_VERSION) {
    const parsed = graph_schema_1.snapshotSchema.parse(input);
    const semantic = {
        schemaVersion: parsed.schemaVersion, engineVersion, traffic: parsed.traffic,
        nodes: parsed.graph.nodes.map(({ id, type, label, props }) => ({ id, type, label, props })),
        edges: parsed.graph.edges.map(({ from, to }) => ({ from, to })),
    };
    return (0, node_crypto_1.createHash)("sha256").update(canonical(semantic)).digest("hex");
}
