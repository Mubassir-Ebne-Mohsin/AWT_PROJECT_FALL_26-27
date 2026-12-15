"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OCCUPIED_CPU_REVIEW_V2_VERSION = void 0;
exports.simulateRegionalOccupiedCpuReviewV2 = simulateRegionalOccupiedCpuReviewV2;
const node_crypto_1 = require("node:crypto");
const occupied_cpu_review_v2_component_engine_1 = require("./occupied-cpu-review-v2-component-engine");
const regional_engine_1 = require("../regional-engine");
const engine_1 = require("../engine");
const occupied_cpu_input_1 = require("../occupied-cpu-input");
exports.OCCUPIED_CPU_REVIEW_V2_VERSION = occupied_cpu_review_v2_component_engine_1.OCCUPIED_CPU_REVIEW_V2_COMPONENT_VERSION;
function simulateRegionalOccupiedCpuReviewV2(value, options = {}) {
    let p;
    try {
        p = (0, occupied_cpu_input_1.parseOccupiedCpuInput)(value);
    }
    catch (error) {
        throw new engine_1.FoundationError("INVALID_INPUT", error instanceof Error ? error.message : "Invalid occupied CPU envelope");
    }
    const result = executeValidatedRegional(p.input, options, exports.OCCUPIED_CPU_REVIEW_V2_VERSION, {
        deadlinePolicy: "continue_admitted_work",
        arrivalPlan: p.arrivalPlan,
        clientChannels: p.clientChannels,
        occupiedBindings: p.bindings,
    });
    const output = {
        ...result,
        inputHash: (0, node_crypto_1.createHash)("sha256").update(JSON.stringify(value)).digest("hex"),
        evidenceKind: "synthetic-engineering",
        calibrationProvenance: { fitHash: p.fitHash },
        limitations: [
            ...result.limitations,
            "Private CPU occupancy review-v2 engineering candidate only; not physical fitting or acceptance evidence",
        ],
    };
    if (Buffer.byteLength(JSON.stringify(output)) >
        (options.limits?.maxResultBytes ?? engine_1.FOUNDATION_LIMITS.maxResultBytes))
        throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Occupied result exceeds byte limit");
    return output;
}
function executeValidatedRegional(input, options, engineVersion, calibration) {
    (0, regional_engine_1.canonical)(input);
    const result = (0, occupied_cpu_review_v2_component_engine_1.executeOccupiedCpuReviewV2Model)({ ...input, componentVersion: 1 }, options, input, calibration);
    const global = result.summary;
    const check = (s, p95Ms, errorBudgetRatio) => {
        if ((s.errorRateRatio !== null && s.errorRateRatio > errorBudgetRatio) ||
            (s.latency.p95Ms !== null && s.latency.p95Ms > p95Ms))
            return "fail";
        if (s.unresolvedRequests || s.latency.p95Ms === null)
            return "indeterminate";
        return "pass";
    };
    let verdict = check(global, input.targets.p95Ms, input.targets.errorBudgetRatio);
    for (const t of input.regionalTargets) {
        const s = result.origins[t.region];
        const v = check(s, t.p95Ms, t.errorBudgetRatio);
        if (v === "fail")
            verdict = "fail";
        else if (v === "indeterminate" && verdict !== "fail")
            verdict = "indeterminate";
    }
    const warnings = [...result.warnings];
    if (input.outage)
        for (const r of input.routing)
            if ([r.primaryEntryNodeId, ...r.fallbackEntryNodeIds].every((id) => input.outage.affectedNodeIds.includes(id)))
                warnings.push("No surviving entry candidate for " +
                    r.originRegion +
                    ">" +
                    r.operationId);
    const output = {
        ...result,
        engineVersion,
        stage: "uncalibrated-regional",
        inputHash: (0, node_crypto_1.createHash)("sha256").update(JSON.stringify(input)).digest("hex"),
        summary: {
            ...global,
            failures: {
                ...global.failures,
                UNAVAILABLE: "UNAVAILABLE" in global.failures ? global.failures.UNAVAILABLE : 0,
            },
            verdict,
        },
        warnings,
        limitations: [
            "Directed network matrix is an explicit measured or assumed input; no geographic accuracy inferred",
            "Application-deployment outages only; no DB promotion, network partition or autoscaling",
            "Workers reserve a processing slot while fetching across the network; private worker buffers are unsupported",
            "Replica commits serialize requestBytes; apply is ordered on a dedicated lane",
            "No real-system calibration, HDR wire serialization, API/UI integration or hosted worker isolation",
        ],
    };
    const limit = options.limits?.maxResultBytes ?? engine_1.FOUNDATION_LIMITS.maxResultBytes;
    if (Buffer.byteLength(JSON.stringify(output)) > limit)
        throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Regional result exceeds size limit");
    return output;
}
