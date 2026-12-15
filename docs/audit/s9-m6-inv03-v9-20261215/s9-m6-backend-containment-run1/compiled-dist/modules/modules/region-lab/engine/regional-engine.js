"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REGIONAL_ENGINE_VERSION = exports.CALIBRATION_EMPIRICAL_ENGINE_VERSION = void 0;
exports.simulateRegional = simulateRegional;
exports.simulateRegionalEmpirical = simulateRegionalEmpirical;
exports.simulateRegionalRetainedEmpirical = simulateRegionalRetainedEmpirical;
exports.simulateRegionalMeasured = simulateRegionalMeasured;
exports.canonical = canonical;
exports.simulateRegionalExperiment = simulateRegionalExperiment;
const node_crypto_1 = require("node:crypto");
const node_perf_hooks_1 = require("node:perf_hooks");
const regional_input_1 = require("./regional-input");
const component_engine_1 = require("./component-engine");
const engine_1 = require("./engine");
const measured_calibration_1 = require("./measured-calibration");
const empirical_calibration_1 = require("./empirical-calibration");
exports.CALIBRATION_EMPIRICAL_ENGINE_VERSION = "region-lab-calibration-empirical-v2";
exports.REGIONAL_ENGINE_VERSION = "region-lab-regions-v1";
function simulateRegional(value, options = {}) {
    const parsed = regional_input_1.regionalInputSchema.safeParse(value);
    if (!parsed.success)
        throw new engine_1.FoundationError("INVALID_INPUT", parsed.error.issues
            .slice(0, 8)
            .map((i) => i.message)
            .join("; "));
    return executeValidatedRegional(parsed.data, options, exports.REGIONAL_ENGINE_VERSION);
}
function simulateRegionalEmpirical(value, options = {}) {
    let input;
    try {
        input = (0, empirical_calibration_1.parseEmpiricalRegional)(value);
    }
    catch (error) {
        throw new engine_1.FoundationError("INVALID_INPUT", error instanceof Error ? error.message : "Invalid empirical input");
    }
    return executeValidatedRegional(input, options, exports.CALIBRATION_EMPIRICAL_ENGINE_VERSION);
}
function simulateRegionalRetainedEmpirical(value, options = {}) {
    let input;
    try {
        input = (0, empirical_calibration_1.parseEmpiricalRegional)(value);
    }
    catch (error) {
        throw new engine_1.FoundationError("INVALID_INPUT", error instanceof Error ? error.message : "Invalid empirical input");
    }
    if (input.workload.operations.some((o) => o.retry.maxAttempts !== 1))
        throw new engine_1.FoundationError("UNSUPPORTED_CAPABILITY", "Retained-work preview supports one foreground attempt only");
    return executeValidatedRegional(input, options, "region-lab-calibration-retained-v3-preview", { deadlinePolicy: "continue_admitted_work" });
}
function simulateRegionalMeasured(value, options = {}) {
    let parsed;
    try {
        parsed = (0, measured_calibration_1.parseMeasuredCalibration)(value);
    }
    catch (error) {
        throw new engine_1.FoundationError("INVALID_INPUT", error instanceof Error ? error.message : "Invalid measured calibration envelope");
    }
    const output = executeValidatedRegional(parsed.input, options, "region-lab-calibration-measured-v3", {
        deadlinePolicy: "continue_admitted_work",
        arrivalPlan: parsed.arrivalPlan.roots,
        clientChannels: parsed.clientChannels,
    });
    const result = {
        ...output,
        inputHash: (0, node_crypto_1.createHash)("sha256").update(JSON.stringify(value)).digest("hex"),
        calibrationProvenance: { arrivalPlanSha256: parsed.arrivalPlan.sha256, protocolSemanticSha256: parsed.protocolSemanticSha256, frozenFitSha256: parsed.frozenFitSha256 },
        limitations: [...output.limitations, "Fitting-only combined observation complement applied once on return; forward jitter is not reproduced", "Proxy channels model application timer delays, not packet or geographic propagation; route selection ordering remains approximate"],
    };
    if (Buffer.byteLength(JSON.stringify(result)) > (options.limits?.maxResultBytes ?? engine_1.FOUNDATION_LIMITS.maxResultBytes))
        throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Measured result exceeds size limit");
    return result;
}
function executeValidatedRegional(input, options, engineVersion, calibration) {
    canonical(input);
    const result = (0, component_engine_1.executeComponentModel)({ ...input, componentVersion: 1 }, options, input, calibration);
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
function canonical(input) {
    const order = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    input.nodes.sort(order);
    input.edges.sort(order);
    input.edges.forEach((e) => e.operationIds.sort());
    input.workload.origins.sort(order);
    input.workload.operations.sort(order);
    input.network.sort((a, b) => a.from + ">" + a.to < b.from + ">" + b.to
        ? -1
        : a.from + ">" + a.to > b.from + ">" + b.to
            ? 1
            : 0);
    input.routing.sort((a, b) => a.originRegion + ">" + a.operationId < b.originRegion + ">" + b.operationId
        ? -1
        : a.originRegion + ">" + a.operationId >
            b.originRegion + ">" + b.operationId
            ? 1
            : 0);
    input.regionalTargets.sort((a, b) => (a.region < b.region ? -1 : 1));
    input.outage?.affectedNodeIds.sort();
}
function simulateRegionalExperiment(value, mode, repetitions = 1, options = {}) {
    if (!["baseline", "outage", "paired"].includes(mode) ||
        !Number.isInteger(repetitions) ||
        repetitions < 1 ||
        repetitions > 5)
        throw new engine_1.FoundationError("INVALID_INPUT", "Invalid experiment mode/repetitions");
    const parsed = regional_input_1.regionalInputSchema.safeParse(value);
    if (!parsed.success)
        throw new engine_1.FoundationError("INVALID_INPUT", "Invalid regional experiment");
    if (mode !== "baseline" && !parsed.data.outage)
        throw new engine_1.FoundationError("INVALID_INPUT", "Outage mode requires an outage");
    const clock = options.clock ?? (() => node_perf_hooks_1.performance.now()), heap = options.heapUsed ?? (() => process.memoryUsage().heapUsed);
    const started = clock(), initialHeap = heap();
    let remaining = options.limits?.maxEvents ?? engine_1.FOUNDATION_LIMITS.maxEvents, observations = 0;
    const wall = options.limits?.maxWallTimeMs ?? engine_1.FOUNDATION_LIMITS.maxWallTimeMs;
    const runs = [];
    for (let i = 0; i < repetitions; i++) {
        const seed = i === 0
            ? parsed.data.seed
            : (0, node_crypto_1.createHash)("sha256")
                .update(JSON.stringify([parsed.data.seed, "replicate", i]))
                .digest()
                .readUInt32BE(0);
        const sides = {};
        for (const side of mode === "paired"
            ? ["baseline", "outage"]
            : [mode]) {
            const left = Math.floor(wall - (clock() - started));
            if (left < 1)
                throw new engine_1.FoundationError("DEADLINE_EXCEEDED", "Experiment wall budget exceeded");
            if (remaining < 1)
                throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Experiment event budget exceeded");
            const input = {
                ...parsed.data,
                seed,
                outage: side === "baseline" ? null : parsed.data.outage,
            };
            const result = simulateRegional(input, {
                ...options,
                limits: {
                    ...options.limits,
                    maxEvents: remaining,
                    maxWallTimeMs: left,
                },
            });
            remaining -= result.diagnostics.processedEvents;
            observations += result.regional.storedObservations;
            if (observations >
                (options.limits?.maxObservations ??
                    engine_1.FOUNDATION_LIMITS.maxObservations) ||
                heap() - initialHeap >
                    (options.limits?.maxHeapGrowthBytes ??
                        engine_1.FOUNDATION_LIMITS.maxHeapGrowthBytes))
                throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Experiment retained memory/observation limit exceeded");
            sides[side] = result;
        }
        runs.push({ repetition: i, seed, ...sides });
    }
    const output = {
        engineVersion: exports.REGIONAL_ENGINE_VERSION,
        mode,
        repetitions: runs,
        processedEvents: (options.limits?.maxEvents ?? engine_1.FOUNDATION_LIMITS.maxEvents) - remaining,
    };
    if (Buffer.byteLength(JSON.stringify(output)) >
        (options.limits?.maxResultBytes ?? engine_1.FOUNDATION_LIMITS.maxResultBytes))
        throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Experiment aggregate result too large");
    if (clock() - started > wall)
        throw new engine_1.FoundationError("DEADLINE_EXCEEDED", "Experiment wall budget exceeded");
    return output;
}
