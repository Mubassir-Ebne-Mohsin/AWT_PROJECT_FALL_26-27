"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.outputSchema = exports.limitsOutputSchema = exports.simulationOutputSchema = exports.simulationSchema = exports.queueMetricSchema = exports.nodeMetricSchema = exports.validationSchema = exports.issueSchema = exports.boundedValue = void 0;
const zod_1 = require("zod");
const graph_schema_1 = require("./graph.schema");
const nonnegative = zod_1.z.number().nonnegative();
const ratio = zod_1.z.number().min(0).max(1);
exports.boundedValue = zod_1.z.discriminatedUnion("kind", [
    zod_1.z.strictObject({ kind: zod_1.z.literal("finite"), value: nonnegative }),
    zod_1.z.strictObject({ kind: zod_1.z.literal("unbounded") }),
]);
exports.issueSchema = zod_1.z.strictObject({
    code: zod_1.z.enum(["EMPTY", "NO_ENTRY", "ENTRY_UNCONNECTED", "EDGE_INTO_ENTRY", "CYCLE", "UNREACHABLE", "QUEUE_NO_CONSUMER", "WRITES_TO_REPLICA", "NO_WRITE_TARGET", "COMPLEXITY_LIMIT"]),
    message: zod_1.z.string(), repair: zod_1.z.string(), nodeIds: zod_1.z.array(graph_schema_1.localId).max(50),
    severity: zod_1.z.enum(["error", "warning", "info"]),
});
exports.validationSchema = zod_1.z.strictObject({
    ok: zod_1.z.boolean(), errors: zod_1.z.array(exports.issueSchema), warnings: zod_1.z.array(exports.issueSchema),
}).superRefine((report, ctx) => {
    if (report.ok !== (report.errors.length === 0) || report.errors.some(i => i.severity !== "error") || report.warnings.some(i => i.severity === "error"))
        ctx.addIssue({ code: "custom", message: "Validation status/severity mismatch" });
});
exports.nodeMetricSchema = zod_1.z.strictObject({
    id: graph_schema_1.localId, type: graph_schema_1.componentType, label: zod_1.z.string(), region: graph_schema_1.region,
    reads: nonnegative, writes: nonnegative, async: nonnegative, peak: nonnegative,
    cap: exports.boundedValue, rho: nonnegative, status: zod_1.z.enum(["idle", "ok", "warn", "fail"]),
    background: zod_1.z.boolean(), T: nonnegative, S: nonnegative, Wq: nonnegative,
    servers: zod_1.z.number().int().positive().nullable(), errors: ratio, visit: nonnegative,
    contribution: nonnegative, satRps: exports.boundedValue,
}).superRefine((metric, ctx) => {
    if ((metric.type === "client") !== (metric.servers === null))
        ctx.addIssue({ code: "custom", path: ["servers"], message: "Clients have no service pool; other components require a server count" });
});
exports.queueMetricSchema = zod_1.z.strictObject({
    id: graph_schema_1.localId, label: zod_1.z.string(), arrival: nonnegative, peakArrival: nonnegative,
    drain: nonnegative, backlog: nonnegative, lag: exports.boundedValue, overflow: ratio,
    maxDepth: nonnegative, state: zod_1.z.enum(["idle", "clear", "growing", "absorbing"]), syncShare: nonnegative,
});
exports.simulationSchema = zod_1.z.strictObject({
    traffic: graph_schema_1.trafficSchema, rps: nonnegative, peakRps: nonnegative,
    p50: nonnegative, p95: nonnegative, p99: nonnegative, mean: nonnegative,
    errorRate: ratio, throughput: nonnegative, sloMet: zod_1.z.boolean(),
    verdict: zod_1.z.enum(["pass", "strained", "fail"]), validation: exports.validationSchema,
    nodes: zod_1.z.array(exports.nodeMetricSchema).max(50), bottleneckId: graph_schema_1.localId.nullable(), maxRho: nonnegative,
    queues: zod_1.z.array(exports.queueMetricSchema).max(50),
    backgroundIssues: zod_1.z.array(zod_1.z.strictObject({ id: graph_schema_1.localId, label: zod_1.z.string(), rho: nonnegative, dropped: ratio })),
    flows: zod_1.z.array(zod_1.z.strictObject({ from: graph_schema_1.localId, to: graph_schema_1.localId, rps: nonnegative })).max(200),
    crossRegion: zod_1.z.array(zod_1.z.strictObject({ from: graph_schema_1.localId, to: graph_schema_1.localId, fromRegion: graph_schema_1.region, toRegion: graph_schema_1.region, rtt: nonnegative, flow: nonnegative })).max(200),
});
const pathSchema = zod_1.z.strictObject({
    kind: zod_1.z.enum(["Read", "Write"]), p: ratio, mean: nonnegative, p95: nonnegative, ok: ratio,
    steps: zod_1.z.array(zod_1.z.strictObject({ id: graph_schema_1.localId, label: zod_1.z.string(), type: graph_schema_1.componentType, hop: nonnegative, T: nonnegative })).max(50),
});
const timelinePoint = zod_1.z.strictObject({ t: nonnegative, rps: nonnegative, p95: nonnegative, err: ratio });
exports.simulationOutputSchema = zod_1.z.strictObject({
    kind: zod_1.z.literal("simulation"), summary: exports.simulationSchema, paths: zod_1.z.array(pathSchema).max(6),
    timeline: zod_1.z.array(timelinePoint).max(48), timelineLabel: zod_1.z.literal("illustrative sampled timeline"),
});
const limitBase = {
    kind: zod_1.z.literal("limits"), minimumTestedRps: zod_1.z.literal(1), maximumTestedRps: nonnegative,
    searchIterations: zod_1.z.number().int().min(0).max(24),
    current: exports.simulationSchema, headroom: exports.boundedValue,
    firstId: graph_schema_1.localId.nullable(), cause: zod_1.z.enum(["latency", "errors", "both"]).nullable(),
    orderLabel: zod_1.z.literal("predicted saturation under unshed demand"),
    order: zod_1.z.array(zod_1.z.strictObject({ id: graph_schema_1.localId, label: zod_1.z.string(), type: graph_schema_1.componentType, satRps: exports.boundedValue })).max(50),
    curve: zod_1.z.array(zod_1.z.strictObject({ rps: nonnegative, p50: nonnegative, p95: nonnegative, p99: nonnegative, err: ratio, maxRho: nonnegative })).max(45),
};
exports.limitsOutputSchema = zod_1.z.discriminatedUnion("state", [
    zod_1.z.strictObject({ ...limitBase, state: zod_1.z.literal("found"), passingRps: nonnegative, failingRps: nonnegative, at: exports.simulationSchema }),
    zod_1.z.strictObject({ ...limitBase, state: zod_1.z.literal("failsAtMinimumLoad"), lowerThreshold: zod_1.z.literal("unknown"), headroom: zod_1.z.null(), at: exports.simulationSchema }),
    zod_1.z.strictObject({ ...limitBase, state: zod_1.z.literal("notReachedWithinRange"), headroom: zod_1.z.number().nonnegative().nullable(), headroomIsLowerBound: zod_1.z.literal(true), at: zod_1.z.null() }),
]).superRefine((limits, ctx) => {
    if (limits.maximumTestedRps < 1 || (limits.state === "found" && !(1 <= limits.passingRps && limits.passingRps < limits.failingRps && limits.failingRps <= limits.maximumTestedRps)))
        ctx.addIssue({ code: "custom", message: "Invalid tested range/threshold bracket" });
});
exports.outputSchema = zod_1.z.union([exports.simulationOutputSchema, exports.limitsOutputSchema]);
