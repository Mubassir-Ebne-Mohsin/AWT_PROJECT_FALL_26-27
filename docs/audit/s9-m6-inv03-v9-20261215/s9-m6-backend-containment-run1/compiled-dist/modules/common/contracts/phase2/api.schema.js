"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.schemas = exports.catalogSchema = exports.templateSchema = exports.previewErrorDetailsSchema = exports.conflictDetailsSchema = exports.previewResponseSchema = exports.previewRequestSchema = exports.dashboardSchema = exports.designListSchema = exports.listQuerySchema = exports.designSummarySchema = exports.acceptedRunSchema = exports.runSchema = exports.runKind = exports.runRequestSchema = exports.validateRequestSchema = exports.patchDesignSchema = exports.createDesignSchema = exports.designSchema = void 0;
const zod_1 = require("zod");
const graph_schema_1 = require("./graph.schema");
const graph_schema_2 = require("./graph.schema");
const result_schema_1 = require("./result.schema");
const uuid = zod_1.z.uuid();
const revision = zod_1.z.number().int().positive();
const name = zod_1.z.string().trim().min(1).max(100);
const description = zod_1.z.string().max(2000);
const date = zod_1.z.iso.datetime();
const source = zod_1.z.enum(["blank", "template", "import", "scripted", "ai"]);
const recordFields = {
    id: uuid, name, description, source, templateId: graph_schema_2.templateId.nullable(),
    revision, createdAt: date, updatedAt: date,
};
exports.designSchema = zod_1.z.strictObject({ ...recordFields, ...graph_schema_2.snapshotSchema.shape });
exports.createDesignSchema = zod_1.z.strictObject({
    name, description, source, templateId: graph_schema_2.templateId.nullable(), ...graph_schema_2.snapshotSchema.shape,
}).refine(value => value.source === "template" ? value.templateId !== null : value.templateId === null, "templateId must match source");
exports.patchDesignSchema = zod_1.z.strictObject({
    expectedRevision: revision, name: name.optional(), description: description.optional(),
    graph: graph_schema_2.graphSchema.optional(), traffic: graph_schema_2.trafficSchema.optional(),
}).refine(value => Object.keys(value).some(key => key !== "expectedRevision"), "Supply at least one editable field");
exports.validateRequestSchema = zod_1.z.strictObject({ expectedRevision: revision });
exports.runRequestSchema = zod_1.z.strictObject({ expectedRevision: revision, requestId: uuid });
exports.runKind = zod_1.z.enum(["simulation", "limits"]);
const runFields = {
    id: uuid, designId: uuid, requestId: uuid, designRevision: revision,
    fingerprint: zod_1.z.string().regex(/^[a-f0-9]{64}$/), engineVersion: zod_1.z.string().min(1),
    kind: exports.runKind, snapshot: graph_schema_2.snapshotSchema, createdAt: date,
};
const failure = zod_1.z.strictObject({
    code: zod_1.z.enum(["TIMEOUT", "WORKER_CRASH", "INTERRUPTED", "COMPUTE_FAILED", "COMPLEXITY_LIMIT"]),
    message: zod_1.z.string().max(300),
});
exports.runSchema = zod_1.z.discriminatedUnion("status", [
    zod_1.z.strictObject({ ...runFields, status: zod_1.z.literal("pending"), completedAt: zod_1.z.null(), result: zod_1.z.null(), failure: zod_1.z.null() }),
    zod_1.z.strictObject({ ...runFields, status: zod_1.z.literal("completed"), completedAt: date, result: result_schema_1.outputSchema, failure: zod_1.z.null() }),
    zod_1.z.strictObject({ ...runFields, status: zod_1.z.literal("failed"), completedAt: date, result: zod_1.z.null(), failure }),
]).superRefine((run, ctx) => {
    if (run.status === "completed" && run.result.kind !== run.kind) {
        ctx.addIssue({ code: "custom", path: ["result", "kind"], message: "Result kind differs from run kind" });
    }
});
exports.acceptedRunSchema = zod_1.z.strictObject({
    run: exports.runSchema, statusUrl: zod_1.z.string().regex(/^\/v1\/designs\/[a-f0-9-]+\/runs\/[a-f0-9-]+$/),
});
const latestRun = zod_1.z.strictObject({
    id: uuid, kind: exports.runKind, status: zod_1.z.enum(["pending", "completed", "failed"]), designRevision: revision,
    createdAt: date, verdict: zod_1.z.enum(["pass", "strained", "fail"]).nullable(), p95: zod_1.z.number().nonnegative().nullable(),
});
exports.designSummarySchema = zod_1.z.strictObject({
    ...recordFields, nodeCount: zod_1.z.number().int().min(0).max(50), edgeCount: zod_1.z.number().int().min(0).max(200),
    latestRun: latestRun.nullable(),
    preview: graph_schema_1.topologyPreviewSchema.optional(),
});
exports.listQuerySchema = zod_1.z.strictObject({ page: zod_1.z.number().int().min(1).default(1), pageSize: zod_1.z.number().int().min(1).max(50).default(20) });
exports.designListSchema = zod_1.z.strictObject({
    data: zod_1.z.array(exports.designSummarySchema).max(50),
    meta: zod_1.z.strictObject({ page: zod_1.z.number().int().positive(), pageSize: zod_1.z.number().int().min(1).max(50), total: zod_1.z.number().int().nonnegative() }),
});
exports.dashboardSchema = zod_1.z.strictObject({
    designs: zod_1.z.array(exports.designSummarySchema).max(10),
    recentRuns: zod_1.z.array(latestRun.extend({ designId: uuid, designName: name })).max(10),
    counts: zod_1.z.strictObject({ designs: zod_1.z.number().int().nonnegative(), retainedRuns: zod_1.z.number().int().nonnegative() }),
    countsLabel: zod_1.z.literal("Runs in the retained window"),
});
exports.previewRequestSchema = zod_1.z.strictObject({
    editorSessionId: uuid, sequence: zod_1.z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    ...graph_schema_2.snapshotSchema.shape,
});
exports.previewResponseSchema = zod_1.z.strictObject({
    editorSessionId: uuid, sequence: zod_1.z.number().int().nonnegative(),
    fingerprint: runFields.fingerprint, engineVersion: runFields.engineVersion,
    validation: result_schema_1.validationSchema, summary: result_schema_1.simulationOutputSchema.shape.summary.nullable(),
});
exports.conflictDetailsSchema = zod_1.z.discriminatedUnion("reason", [
    zod_1.z.strictObject({ reason: zod_1.z.literal("REVISION_MISMATCH"), currentRevision: revision }),
    zod_1.z.strictObject({ reason: zod_1.z.literal("REQUEST_ID_REUSED") }),
    zod_1.z.strictObject({ reason: zod_1.z.literal("PREVIEW_SUPERSEDED") }),
]);
exports.previewErrorDetailsSchema = zod_1.z.discriminatedUnion("reason", [
    zod_1.z.strictObject({ reason: zod_1.z.literal("PREVIEW_SUPERSEDED") }),
    zod_1.z.strictObject({ reason: zod_1.z.literal("DURABLE_PENDING") }),
    zod_1.z.strictObject({ reason: zod_1.z.literal("COMPLEXITY_LIMIT") }),
    zod_1.z.strictObject({ reason: zod_1.z.literal("PREVIEW_TIMEOUT") }),
    zod_1.z.strictObject({ reason: zod_1.z.literal("PREVIEW_FAILED") }),
]);
exports.templateSchema = zod_1.z.strictObject({
    id: graph_schema_2.templateId, name, blurb: zod_1.z.string(), ...graph_schema_2.snapshotSchema.shape,
});
exports.catalogSchema = zod_1.z.strictObject({
    engineVersion: runFields.engineVersion,
    components: zod_1.z.array(zod_1.z.strictObject({
        type: graph_schema_2.componentType,
        label: zod_1.z.string(), short: zod_1.z.string(), category: zod_1.z.string(), capacity: result_schema_1.boundedValue,
        latency: zod_1.z.number().nonnegative(), behavior: zod_1.z.enum(["none", "shed", "backlog", "timeout", "reject"]),
        blurb: zod_1.z.string(), defaults: zod_1.z.strictObject({ replicas: zod_1.z.literal(1), hitRatio: zod_1.z.number().min(0).max(1).optional(), share: zod_1.z.number().min(0).max(1).optional(), maxDepth: zod_1.z.number().int().positive().optional() }), editableProperties: zod_1.z.array(zod_1.z.enum(["capacity", "replicas", "latency", "region", "hitRatio", "share", "maxDepth"])),
    })).length(12),
    regions: zod_1.z.array(zod_1.z.strictObject({ id: graph_schema_2.region, label: zod_1.z.string() })).length(3),
    trafficDefaults: graph_schema_2.trafficSchema,
    presets: zod_1.z.array(zod_1.z.strictObject({ id: zod_1.z.enum(["steady", "evening", "flash", "launch", "ingest"]), name: zod_1.z.string(), note: zod_1.z.string(), traffic: graph_schema_2.trafficSchema })).length(5),
});
exports.schemas = {
    Graph: graph_schema_2.graphSchema, Traffic: graph_schema_2.trafficSchema, Snapshot: graph_schema_2.snapshotSchema, Import: graph_schema_2.importSchema,
    Design: exports.designSchema, CreateDesign: exports.createDesignSchema, PatchDesign: exports.patchDesignSchema,
    ValidateRequest: exports.validateRequestSchema, Validation: result_schema_1.validationSchema, RunRequest: exports.runRequestSchema,
    Run: exports.runSchema, AcceptedRun: exports.acceptedRunSchema, DesignSummary: exports.designSummarySchema,
    DesignList: exports.designListSchema, Dashboard: exports.dashboardSchema, PreviewRequest: exports.previewRequestSchema,
    PreviewResponse: exports.previewResponseSchema, ConflictDetails: exports.conflictDetailsSchema,
    PreviewErrorDetails: exports.previewErrorDetailsSchema,
    Template: exports.templateSchema, Catalog: exports.catalogSchema, SimulationOutput: result_schema_1.simulationOutputSchema,
    LimitsOutput: result_schema_1.limitsOutputSchema,
};
