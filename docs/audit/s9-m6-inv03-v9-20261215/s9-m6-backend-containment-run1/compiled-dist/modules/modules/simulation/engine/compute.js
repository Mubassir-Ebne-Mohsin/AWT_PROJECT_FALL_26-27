"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.computeResultSchema = exports.calculationSchema = void 0;
exports.calculate = calculate;
const zod_1 = require("zod");
const graph_schema_1 = require("../../../common/contracts/phase2/graph.schema");
const result_schema_1 = require("../../../common/contracts/phase2/result.schema");
const fingerprint_1 = require("../../../common/contracts/phase2/fingerprint");
const budget_1 = require("./budget");
const graph_1 = require("./graph");
const simulate_1 = require("./simulate");
const timeline_1 = require("./timeline");
const limits_1 = require("./limits");
const wire_1 = require("./wire");
exports.calculationSchema = zod_1.z.strictObject({
    kind: zod_1.z.enum(["simulation", "limits", "preview"]),
    snapshot: graph_schema_1.snapshotSchema,
});
exports.computeResultSchema = zod_1.z.strictObject({
    validation: result_schema_1.validationSchema,
    output: result_schema_1.outputSchema.nullable(),
    preview: result_schema_1.simulationSchema.nullable(),
    fingerprint: zod_1.z.string().regex(/^[a-f0-9]{64}$/),
    engineVersion: zod_1.z.literal(graph_schema_1.MODEL_VERSION),
    stats: zod_1.z.strictObject({
        pairAttempts: zod_1.z.number().int().nonnegative(),
        walkCalls: zod_1.z.number().int().nonnegative(),
    }),
});
function calculate(value) {
    const { kind, snapshot } = exports.calculationSchema.parse(value);
    const { graph, traffic } = snapshot;
    const budget = new budget_1.WorkBudget(), validation = (0, wire_1.toValidation)((0, graph_1.validate)(graph));
    const result = {
        validation,
        output: null,
        preview: null,
        fingerprint: (0, fingerprint_1.inputFingerprint)(snapshot),
        engineVersion: graph_schema_1.MODEL_VERSION,
        stats: { pairAttempts: 0, walkCalls: 0 },
    };
    if (!validation.ok)
        return result;
    try {
        if (kind === "limits")
            result.output = (0, limits_1.findLimits)(graph, traffic, budget);
        else {
            const summary = (0, wire_1.toSummary)((0, timeline_1.successful)((0, simulate_1.simulate)(graph, traffic, { budget })));
            if (kind === "preview")
                result.preview = summary;
            else
                result.output = result_schema_1.simulationOutputSchema.parse({
                    kind: "simulation",
                    summary,
                    paths: (0, simulate_1.paths)(graph, traffic, { budget }).map(({ seq: _seq, ...path }) => path),
                    timeline: (0, timeline_1.timeline)(graph, traffic, budget),
                    timelineLabel: "illustrative sampled timeline",
                });
        }
        result.stats = {
            pairAttempts: budget.pairAttempts,
            walkCalls: budget.walkCalls,
        };
        const checked = exports.computeResultSchema.parse(result);
        if (Buffer.byteLength(JSON.stringify(checked), "utf8") >
            budget_1.ENGINE_BOUNDS.responseBytes) {
            throw new budget_1.EngineFault("COMPLEXITY_LIMIT", "This design exceeds the supported result-size budget.");
        }
        return checked;
    }
    catch (error) {
        if (error instanceof budget_1.EngineFault)
            throw error;
        throw new budget_1.EngineFault("COMPUTE_FAILED", "The model could not produce a finite, valid result.");
    }
}
