"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.importSchema = exports.snapshotSchema = exports.TRAFFIC_DEFAULTS = exports.trafficSchema = exports.graphSchema = exports.topologyPreviewSchema = exports.graphEdge = exports.graphNode = exports.coordinate = exports.localId = exports.templateId = exports.region = exports.componentType = exports.BOUNDS = exports.MODEL_VERSION = exports.SCHEMA_VERSION = void 0;
const zod_1 = require("zod");
exports.SCHEMA_VERSION = 1;
exports.MODEL_VERSION = "reference-port-v1";
exports.BOUNDS = { nodes: 50, edges: 200, importBytes: 65536, replicas: 200 };
exports.componentType = zod_1.z.enum(["client", "cdn", "lb", "gateway", "app", "worker", "cache", "db", "replica", "queue", "storage", "external"]);
exports.region = zod_1.z.enum(["us-east", "eu-west", "ap-south"]);
exports.templateId = zod_1.z.enum(["three-tier", "content", "ingest", "checkout", "mvp", "media"]);
const reserved = Object.getOwnPropertyNames(Object.prototype).concat(["prototype"]);
exports.localId = zod_1.z.string().min(1).max(64).regex(/^[A-Za-z][A-Za-z0-9_-]*$/)
    .refine(id => !reserved.includes(id), "Reserved identifier");
exports.coordinate = zod_1.z.number().min(-100000).max(100000);
const ratio = zod_1.z.number().min(0).max(1);
const ordinaryProps = {
    replicas: zod_1.z.number().int().min(1).max(exports.BOUNDS.replicas).optional(),
    capacity: zod_1.z.number().positive().max(1e9).optional(),
    latency: zod_1.z.number().min(0).max(60000).optional(),
    region: exports.region.optional(),
};
const common = { id: exports.localId, label: zod_1.z.string().trim().min(1).max(80), x: exports.coordinate, y: exports.coordinate };
function node(type, props) {
    return zod_1.z.strictObject({ ...common, type: zod_1.z.literal(type), props: zod_1.z.strictObject(props) });
}
const plain = (type) => node(type, ordinaryProps);
exports.graphNode = zod_1.z.discriminatedUnion("type", [
    node("client", { region: exports.region.optional(), share: zod_1.z.number().min(0).max(1e6).optional() }),
    node("cdn", { replicas: ordinaryProps.replicas, capacity: ordinaryProps.capacity, latency: ordinaryProps.latency, hitRatio: ratio.optional() }),
    plain("lb"), plain("gateway"), plain("app"), plain("worker"),
    node("cache", { ...ordinaryProps, hitRatio: ratio.optional() }),
    plain("db"), plain("replica"),
    node("queue", { ...ordinaryProps, maxDepth: zod_1.z.number().int().min(1).max(1e9).optional() }),
    node("storage", { ...ordinaryProps, share: ratio.optional() }),
    node("external", { ...ordinaryProps, share: ratio.optional() }),
]);
exports.graphEdge = zod_1.z.strictObject({ id: exports.localId, from: exports.localId, to: exports.localId });
exports.topologyPreviewSchema = zod_1.z.strictObject({
    nodes: zod_1.z.array(zod_1.z.strictObject({ id: exports.localId, type: exports.componentType, label: zod_1.z.string().max(80), x: exports.coordinate, y: exports.coordinate })).max(exports.BOUNDS.nodes),
    edges: zod_1.z.array(exports.graphEdge).max(exports.BOUNDS.edges),
});
const graphShape = { nodes: zod_1.z.array(exports.graphNode).max(exports.BOUNDS.nodes), edges: zod_1.z.array(exports.graphEdge).max(exports.BOUNDS.edges) };
function safeTopology(graph, ctx) {
    const nodeIds = new Set(), allIds = new Set(), pairs = new Set();
    const issue = (path, message) => ctx.addIssue({ code: "custom", path, message });
    graph.nodes.forEach((n, i) => {
        if (allIds.has(n.id))
            issue(["nodes", i, "id"], "Duplicate identifier");
        nodeIds.add(n.id);
        allIds.add(n.id);
    });
    graph.edges.forEach((e, i) => {
        if (e.id && allIds.has(e.id))
            issue(["edges", i, "id"], "Duplicate identifier");
        if (e.id)
            allIds.add(e.id);
        if (!nodeIds.has(e.from))
            issue(["edges", i, "from"], "Unknown source node");
        if (!nodeIds.has(e.to))
            issue(["edges", i, "to"], "Unknown target node");
        if (e.from === e.to)
            issue(["edges", i], "Self edges are not supported");
        const pair = e.from + ">" + e.to;
        if (pairs.has(pair))
            issue(["edges", i], "Duplicate directed edge");
        pairs.add(pair);
    });
}
exports.graphSchema = zod_1.z.strictObject(graphShape).superRefine(safeTopology);
exports.trafficSchema = zod_1.z.strictObject({
    preset: zod_1.z.enum(["custom", "steady", "evening", "flash", "launch", "ingest"]),
    rps: zod_1.z.number().min(0).max(1e7),
    burst: zod_1.z.number().min(1).max(100),
    readRatio: ratio,
    sloP95: zod_1.z.number().min(1).max(60000),
    errorBudget: ratio,
    durationMin: zod_1.z.number().min(1).max(1440),
    shape: zod_1.z.enum(["steady", "ramp", "spike"]),
});
exports.TRAFFIC_DEFAULTS = {
    preset: "custom", rps: 500, burst: 1.5, readRatio: 0.8, sloP95: 300,
    errorBudget: 0.01, durationMin: 10, shape: "steady",
};
exports.snapshotSchema = zod_1.z.strictObject({
    schemaVersion: zod_1.z.literal(exports.SCHEMA_VERSION), graph: exports.graphSchema, traffic: exports.trafficSchema,
});
const importOptions = exports.graphNode.options.map(n => n.extend({
    label: common.label.optional(), x: exports.coordinate.optional(), y: exports.coordinate.optional(),
    props: n.shape.props.optional(),
}));
const importNode = zod_1.z.union([importOptions[0], importOptions[1], ...importOptions.slice(2)]);
const importShape = {
    name: zod_1.z.string().trim().min(1).max(100).optional(),
    description: zod_1.z.string().max(2000).optional(),
    nodes: zod_1.z.array(importNode).max(exports.BOUNDS.nodes),
    edges: zod_1.z.array(exports.graphEdge.extend({ id: exports.localId.optional() })).max(exports.BOUNDS.edges).optional(),
    traffic: exports.trafficSchema.partial().optional(),
};
exports.importSchema = zod_1.z.union([
    zod_1.z.strictObject({ ...importShape, schemaVersion: zod_1.z.literal(1) }),
    zod_1.z.strictObject(importShape),
]).superRefine((value, ctx) => safeTopology({ ...value, edges: value.edges ?? [] }, ctx));
