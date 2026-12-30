"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reportSchema = exports.reportLimitsSchema = exports.reportNoteScopeSchema = exports.reportQuerySchema = void 0;
const zod_1 = require("zod");
const graph_schema_1 = require("../phase2/graph.schema");
const notes_schema_1 = require("./notes.schema");
exports.reportQuerySchema = zod_1.z.strictObject({
    revision: zod_1.z.coerce.number().int().positive().optional(),
    run: zod_1.z.uuid().optional(),
});
exports.reportNoteScopeSchema = zod_1.z.enum(["all", "decisions", "none"]);
const component = zod_1.z.strictObject({
    id: zod_1.z.string(),
    label: zod_1.z.string(),
    type: zod_1.z.string(),
    region: zod_1.z.string(),
    peak: zod_1.z.number().nonnegative(),
    rho: zod_1.z.number().nonnegative(),
    status: zod_1.z.enum(["idle", "ok", "warn", "fail"]),
    errors: zod_1.z.number().min(0).max(1),
});
const simulation = zod_1.z.strictObject({
    verdict: zod_1.z.enum(["pass", "strained", "fail"]),
    p50: zod_1.z.number().nonnegative(),
    p95: zod_1.z.number().nonnegative(),
    p99: zod_1.z.number().nonnegative(),
    errorRate: zod_1.z.number().min(0).max(1),
    throughput: zod_1.z.number().nonnegative(),
    sloMet: zod_1.z.boolean(),
    p95Target: zod_1.z.number().positive(),
    errorBudget: zod_1.z.number().min(0).max(1),
    bottleneck: zod_1.z.strictObject({ label: zod_1.z.string(), type: zod_1.z.string(), rho: zod_1.z.number().nonnegative() }).nullable(),
    components: zod_1.z.array(component).max(50),
});
exports.reportLimitsSchema = zod_1.z.strictObject({
    runId: zod_1.z.uuid(),
    createdAt: zod_1.z.iso.datetime(),
    state: zod_1.z.enum(["found", "failsAtMinimumLoad", "notReachedWithinRange"]),
    passingRps: zod_1.z.number().nonnegative().nullable(),
    failingRps: zod_1.z.number().nonnegative().nullable(),
    headroom: zod_1.z.number().nonnegative().nullable(),
    firstComponent: zod_1.z.string().nullable(),
    cause: zod_1.z.enum(["latency", "errors", "both"]).nullable(),
});
const run = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    kind: zod_1.z.enum(["simulation", "limits"]),
    status: zod_1.z.enum(["pending", "completed", "failed"]),
    designRevision: zod_1.z.number().int().positive(),
    matchesRevision: zod_1.z.boolean(),
    engineVersion: zod_1.z.string(),
    createdAt: zod_1.z.iso.datetime(),
    traffic: graph_schema_1.trafficSchema,
    simulation: simulation.nullable(),
    failure: zod_1.z.strictObject({ code: zod_1.z.string(), message: zod_1.z.string() }).nullable(),
});
const note = zod_1.z.strictObject({
    revision: zod_1.z.number().int().positive(),
    component: zod_1.z.string().nullable(),
    kind: notes_schema_1.noteKindSchema,
    text: zod_1.z.string(),
    createdAt: zod_1.z.iso.datetime(),
});
exports.reportSchema = zod_1.z.strictObject({
    designId: zod_1.z.uuid(),
    name: zod_1.z.string(),
    description: zod_1.z.string(),
    source: zod_1.z.enum(["blank", "template", "import", "scripted", "ai"]),
    revision: zod_1.z.number().int().positive(),
    isCurrentRevision: zod_1.z.boolean(),
    versionCreatedAt: zod_1.z.iso.datetime(),
    generatedAt: zod_1.z.iso.datetime(),
    graph: graph_schema_1.graphSchema,
    traffic: graph_schema_1.trafficSchema,
    run: run.nullable(),
    limits: exports.reportLimitsSchema.nullable(),
    noteScope: exports.reportNoteScopeSchema,
    notes: zod_1.z.array(note).max(100),
    limitations: zod_1.z.array(zod_1.z.string()).min(1).max(10),
});
