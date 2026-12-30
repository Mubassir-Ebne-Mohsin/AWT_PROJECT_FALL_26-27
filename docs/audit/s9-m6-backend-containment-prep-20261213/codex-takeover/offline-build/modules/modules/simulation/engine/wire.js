"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.bounded = bounded;
exports.toValidation = toValidation;
exports.toSummary = toSummary;
const result_schema_1 = require("../../../common/contracts/phase2/result.schema");
const budget_1 = require("./budget");
function bounded(value) {
    if (value === Infinity)
        return { kind: "unbounded" };
    if (!Number.isFinite(value) || value < 0)
        throw new budget_1.EngineFault("COMPUTE_FAILED", "The model produced an invalid number.");
    return { kind: "finite", value };
}
function toValidation(report) {
    const issue = (i) => ({
        code: i.code,
        message: i.msg,
        repair: i.fix,
        nodeIds: i.nodeIds,
        severity: i.level,
    });
    return result_schema_1.validationSchema.parse({
        ok: report.ok,
        errors: report.errors.map(issue),
        warnings: report.warnings.map(issue),
    });
}
function toSummary(source) {
    const { ok: _ok, byId: _byId, bottleneck, ...summary } = source;
    if (Object.keys(source.flows).length > 200)
        throw new budget_1.EngineFault("COMPLEXITY_LIMIT", "This design exceeds the supported flow-output budget.");
    return result_schema_1.simulationSchema.parse({
        ...summary,
        validation: toValidation(source.validation),
        bottleneckId: bottleneck?.id ?? null,
        nodes: source.nodes.map((n) => ({
            ...n,
            cap: bounded(n.cap),
            satRps: bounded(n.satRps),
        })),
        queues: source.queues.map((q) => ({ ...q, lag: bounded(q.lag) })),
        flows: Object.entries(source.flows).map(([edge, rps]) => {
            const [from, to] = edge.split(">");
            return { from, to, rps };
        }),
    });
}
