"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateRegionResult = validateRegionResult;
const dns_failover_1 = require("../engine/v2/dns-failover");
const autoscale_controller_1 = require("../engine/v2/autoscale-controller");
const node_crypto_1 = require("node:crypto");
const zod_1 = require("zod");
const region_policy_1 = require("../region-policy");
const scenario_v2_1 = require("../engine/v2/scenario-v2");
const regional_engine_v2_1 = require("../engine/v2/regional-engine-v2");
const regional_engine_1 = require("../engine/regional-engine");
const regional_input_1 = require("../engine/regional-input");
const result_codec_1 = require("../results/result-codec");
function assert(v) {
    if (!v)
        throw new Error("Invalid isolated Region Lab result");
}
const integer = (n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
function finite(value) {
    if (typeof value === "number")
        assert(Number.isFinite(value));
    else if (Array.isArray(value))
        value.forEach(finite);
    else if (value && typeof value === "object")
        Object.values(value).forEach(finite);
}
function summary(s, maxAttempts, failureKeys) {
    assert(s &&
        integer(s.offeredRequests) &&
        integer(s.successfulRequests) &&
        integer(s.failedRequests) &&
        integer(s.unresolvedRequests) &&
        integer(s.attempts));
    assert(s.offeredRequests ===
        s.successfulRequests + s.failedRequests + s.unresolvedRequests &&
        s.attempts >= s.offeredRequests &&
        s.attempts <= s.offeredRequests * maxAttempts);
    const denominator = s.offeredRequests
        ? s.failedRequests / s.offeredRequests
        : null;
    assert(denominator === null
        ? s.errorRateRatio === null
        : Math.abs(denominator - s.errorRateRatio) < 1e-12);
    assert(s.failures &&
        (0, region_policy_1.hash)(Object.keys(s.failures).sort()) === (0, region_policy_1.hash)([...failureKeys].sort()) &&
        failureKeys.every((k) => integer(s.failures[k])) &&
        Object.values(s.failures).reduce((a, b) => a + b, 0) ===
            s.failedRequests);
    assert(s.latency?.count === s.successfulRequests);
    let previous = 0;
    for (const [field, min] of [
        ["p50Ms", 1],
        ["p95Ms", 1000],
        ["p99Ms", 10000],
    ]) {
        const value = s.latency[field];
        assert(s.successfulRequests < min
            ? value === null
            : typeof value === "number" && value >= previous);
        if (value !== null)
            previous = value;
    }
    assert(s.successfulRequests
        ? typeof s.latency.meanMs === "number" && s.latency.meanMs >= 0
        : s.latency.meanMs === null);
    assert(["pass", "fail", "indeterminate"].includes(s.verdict));
}
function validateRegionResult(snapshot, raw) {
    assert(Buffer.byteLength(JSON.stringify(raw)) <= 2 * 1024 * 1024);
    finite(raw);
    const result = raw;
    const scenario = snapshot.scenario;
    const resolved = (0, scenario_v2_1.adaptVersionedRegionalScenario)(scenario);
    const isV2 = resolved.schemaVersion === 2;
    const failureKeys = isV2 ? result_codec_1.V2_FAILURE_KEYS : result_codec_1.V1_FAILURE_KEYS;
    const expectedEngineVersion = isV2
        ? regional_engine_v2_1.REGIONAL_ENGINE_V2_VERSION
        : regional_engine_1.REGIONAL_ENGINE_VERSION;
    const expectedStage = isV2
        ? "uncalibrated-regional-v2"
        : "uncalibrated-regional";
    assert((0, region_policy_1.hash)(Object.keys(result ?? {})
        .filter((k) => !["wireVersion", "telemetry"].includes(k))
        .sort()) ===
        (0, region_policy_1.hash)([
            "engineVersion",
            "mode",
            "repetitions",
            "processedEvents",
            "scenarioHash",
            "provenance",
        ].sort()));
    let expectedScenarioHash;
    let expectedProvenance;
    if (isV2) {
        const manifest = (0, scenario_v2_1.stripVisualMetadataV2)(resolved.scenario);
        expectedScenarioHash = (0, node_crypto_1.createHash)("sha256")
            .update(JSON.stringify(manifest))
            .digest("hex");
        const sortedProfiles = [...resolved.scenario.profiles].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version);
        expectedProvenance = sortedProfiles.map((p) => ({
            id: p.id,
            version: p.version,
            origin: p.origin,
            provenance: p.provenance,
        }));
    }
    else {
        const manifest = structuredClone(resolved.scenario);
        manifest.regions.sort();
        manifest.profiles.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version);
        manifest.graph.nodes.sort((a, b) => (a.id < b.id ? -1 : 1));
        manifest.graph.edges.sort((a, b) => (a.id < b.id ? -1 : 1));
        manifest.graph.edges.forEach((e) => e.operationIds.sort());
        manifest.workload.operations.sort((a, b) => (a.id < b.id ? -1 : 1));
        manifest.workload.regionalShares.sort((a, b) => a.region < b.region ? -1 : 1);
        manifest.network.sort((a, b) => a.from + ">" + a.to < b.from + ">" + b.to ? -1 : 1);
        manifest.routing.sort((a, b) => a.originRegion + ">" + a.operationId <
            b.originRegion + ">" + b.operationId
            ? -1
            : 1);
        manifest.targets.perRegion.sort((a, b) => (a.region < b.region ? -1 : 1));
        manifest.outage?.affectedNodeIds.sort();
        expectedScenarioHash = (0, node_crypto_1.createHash)("sha256")
            .update(JSON.stringify(manifest))
            .digest("hex");
        expectedProvenance = manifest.profiles.map((p) => ({
            id: p.id,
            version: p.version,
            origin: p.origin,
            provenance: p.provenance,
        }));
    }
    assert(result.scenarioHash === expectedScenarioHash);
    assert((0, region_policy_1.hash)(result.provenance) === (0, region_policy_1.hash)(expectedProvenance));
    assert(result?.engineVersion === expectedEngineVersion &&
        result.mode === scenario.runOptions.mode &&
        Array.isArray(result.repetitions) &&
        result.repetitions.length === scenario.runOptions.repetitions);
    const attempts = Math.max(...scenario.workload.operations.map((o) => o.retry.maxAttempts));
    let eventTotal = 0;
    const allExtSides = [];
    for (let i = 0; i < result.repetitions.length; i++) {
        const repetition = result.repetitions[i], seed = i === 0
            ? scenario.runOptions.seed
            : (0, node_crypto_1.createHash)("sha256")
                .update(JSON.stringify([scenario.runOptions.seed, "replicate", i]))
                .digest()
                .readUInt32BE(0);
        assert(repetition.repetition === i && repetition.seed === seed);
        for (const side of ["baseline", "outage"]) {
            const wanted = result.mode === "paired" || result.mode === side;
            assert(wanted ? !!repetition[side] : repetition[side] === undefined);
            if (!wanted)
                continue;
            const view = repetition[side];
            const sideInput = isV2
                ? scenario_v2_1.regionalInputV2Schema.parse({
                    ...resolved.input,
                    seed,
                    outage: side === "baseline" ? null : resolved.input.outage,
                })
                : regional_input_1.regionalInputSchema.parse({
                    ...resolved.input,
                    seed,
                    outage: side === "baseline" ? null : resolved.input.outage,
                });
            if (isV2)
                (0, scenario_v2_1.canonicalV2)(sideInput);
            else
                (0, regional_engine_1.canonical)(sideInput);
            const expected = (0, node_crypto_1.createHash)("sha256")
                .update(JSON.stringify(sideInput))
                .digest("hex");
            assert(view.engineVersion === expectedEngineVersion &&
                view.stage === expectedStage &&
                view.inputHash === expected);
            summary(view.summary, attempts, failureKeys);
            assert((0, region_policy_1.hash)(Object.keys(view.origins).sort()) ===
                (0, region_policy_1.hash)(sideInput.workload.origins.map((o) => o.id).sort()));
            assert((0, region_policy_1.hash)(Object.keys(view.operations).sort()) ===
                (0, region_policy_1.hash)(sideInput.workload.operations.map((o) => o.id).sort()));
            for (const group of [view.origins, view.operations]) {
                Object.values(group).forEach((s) => summary(s, attempts, failureKeys));
                for (const key of [
                    "offeredRequests",
                    "successfulRequests",
                    "failedRequests",
                    "unresolvedRequests",
                    "attempts",
                ])
                    assert(Object.values(group).reduce((a, s) => a + s[key], 0) ===
                        view.summary[key]);
            }
            const state = (s, p95, errors) => (s.errorRateRatio !== null && s.errorRateRatio > errors) ||
                (s.latency.p95Ms !== null && s.latency.p95Ms > p95)
                ? "fail"
                : s.unresolvedRequests || s.latency.p95Ms === null
                    ? "indeterminate"
                    : "pass";
            let verdict = state(view.summary, sideInput.targets.p95Ms, sideInput.targets.errorBudgetRatio);
            for (const t of sideInput.regionalTargets) {
                const v = state(view.origins[t.region], t.p95Ms, t.errorBudgetRatio);
                if (v === "fail")
                    verdict = "fail";
                else if (v === "indeterminate" && verdict !== "fail")
                    verdict = "indeterminate";
            }
            assert(view.summary.verdict === verdict &&
                Array.isArray(view.nodes) &&
                view.nodes.length === sideInput.nodes.length);
            for (const n of view.nodes) {
                const definition = sideInput.nodes.find((d) => d.id === n.id);
                assert(definition && n.type === definition.type);
                assert(n.utilizationRatio === null
                    ? ["client", "queue"].includes(n.type)
                    : n.utilizationRatio >= 0 && n.utilizationRatio <= 1 + 1e-9);
                for (const k of [
                    "offeredCalls",
                    "completedCalls",
                    "failedCalls",
                    "rejectedCalls",
                    "rateLimitedCalls",
                    "peakQueueDepth",
                    "peakBusySlots",
                ])
                    assert(integer(n[k]));
                if (n.queue) {
                    const q = n.queue;
                    for (const k of [
                        "accepted",
                        "completed",
                        "dropped",
                        "deadLettered",
                        "waiting",
                        "inFlight",
                        "delayed",
                    ])
                        assert(integer(q[k]));
                    assert(q.accepted ===
                        q.completed +
                            q.dropped +
                            q.deadLettered +
                            q.waiting +
                            q.inFlight +
                            q.delayed);
                }
            }
            if (isV2) {
                assert(view.extensions &&
                    typeof view.extensions === "object" &&
                    !Array.isArray(view.extensions) &&
                    (0, region_policy_1.hash)(Object.keys(view.extensions).sort()) ===
                        (0, region_policy_1.hash)(["autoscaleControllers", "circuitBreakers", "connectionPools", "dnsFailover", "retryBudgets"]) &&
                    Array.isArray(view.extensions.connectionPools) &&
                    Array.isArray(view.extensions.circuitBreakers) &&
                    Array.isArray(view.extensions.retryBudgets) && Array.isArray(view.extensions.autoscaleControllers));
                allExtSides.push(view.extensions);
                const expectedPools = sideInput.nodes.filter((n) => n.type === "connection_pool");
                const expectedPoolMap = new Map(expectedPools.map((p) => [p.id, p]));
                assert(view.extensions.connectionPools.length === expectedPools.length);
                const seenPoolIds = new Set();
                const expectedPoolKeys = (0, region_policy_1.hash)([
                    "poolId",
                    "targetDbNodeId",
                    "calls",
                    "acquiredImmediate",
                    "acquiredAfterWait",
                    "acquireTimeouts",
                    "queueRejections",
                    "cancelledWhileWaiting",
                    "setupsStarted",
                    "setupsCompleted",
                    "evictions",
                    "peakInUse",
                    "peakConnecting",
                    "peakWaiting",
                    "occupancyRatio",
                    "acquireWaitMs",
                    "leaseDurationMs",
                    "endState",
                    "postDrainState",
                ].sort());
                const expectedWaitKeys = (0, region_policy_1.hash)(["meanMs", "p50Ms", "p95Ms", "p99Ms", "maxMs"].sort());
                const expectedLeaseKeys = (0, region_policy_1.hash)(["meanMs", "p95Ms"].sort());
                const expectedEndStateKeys = (0, region_policy_1.hash)(["ready", "inUse", "connecting", "waiting"].sort());
                const expectedPostDrainKeys = (0, region_policy_1.hash)([
                    "ready",
                    "inUse",
                    "connecting",
                    "waiting",
                    "unfinishedLeasesAtStop",
                    "unfinishedSetupsAtStop",
                ].sort());
                for (const pt of view.extensions.connectionPools) {
                    assert(pt &&
                        typeof pt === "object" &&
                        !Array.isArray(pt) &&
                        (0, region_policy_1.hash)(Object.keys(pt).sort()) === expectedPoolKeys);
                    assert(typeof pt.poolId === "string" && !seenPoolIds.has(pt.poolId));
                    seenPoolIds.add(pt.poolId);
                    const def = expectedPoolMap.get(pt.poolId);
                    assert(def && pt.targetDbNodeId === def.targetDbNodeId);
                    for (const k of [
                        "calls",
                        "acquiredImmediate",
                        "acquiredAfterWait",
                        "acquireTimeouts",
                        "queueRejections",
                        "cancelledWhileWaiting",
                        "setupsStarted",
                        "setupsCompleted",
                        "evictions",
                        "peakInUse",
                        "peakConnecting",
                        "peakWaiting",
                    ])
                        assert(integer(pt[k]));
                    assert(pt.peakInUse <= def.properties.maxConnections &&
                        pt.peakConnecting <= def.properties.maxConnections &&
                        pt.peakWaiting <= def.properties.maxWaitingRequests);
                    assert(typeof pt.occupancyRatio === "number" &&
                        pt.occupancyRatio >= 0 &&
                        pt.occupancyRatio <= 1 + 1e-9);
                    const es = pt.endState;
                    assert(es &&
                        typeof es === "object" &&
                        !Array.isArray(es) &&
                        (0, region_policy_1.hash)(Object.keys(es).sort()) === expectedEndStateKeys &&
                        integer(es.ready) &&
                        integer(es.inUse) &&
                        integer(es.connecting) &&
                        integer(es.waiting) &&
                        es.ready + es.inUse + es.connecting <=
                            def.properties.maxConnections &&
                        es.waiting <= def.properties.maxWaitingRequests);
                    const pd = pt.postDrainState;
                    assert(pd &&
                        typeof pd === "object" &&
                        !Array.isArray(pd) &&
                        (0, region_policy_1.hash)(Object.keys(pd).sort()) === expectedPostDrainKeys &&
                        integer(pd.ready) &&
                        integer(pd.inUse) &&
                        integer(pd.connecting) &&
                        integer(pd.waiting) &&
                        integer(pd.unfinishedLeasesAtStop) &&
                        integer(pd.unfinishedSetupsAtStop) &&
                        pd.unfinishedLeasesAtStop === pd.inUse &&
                        pd.unfinishedSetupsAtStop === pd.connecting &&
                        pd.waiting <= def.properties.maxWaitingRequests);
                    const totalConn = pd.ready + pd.inUse + pd.connecting;
                    assert(totalConn <= def.properties.maxConnections);
                    assert(totalConn ===
                        def.properties.initialReadyConnections +
                            pt.setupsStarted -
                            pt.evictions);
                    assert(pt.setupsStarted === pt.setupsCompleted + pd.connecting);
                    if (def.properties.idleEvictionMs === null) {
                        assert(pt.evictions === 0);
                    }
                    if (def.properties.maxWaitingRequests === 0) {
                        assert(pt.peakWaiting === 0 &&
                            pt.acquiredAfterWait === 0 &&
                            pt.acquireTimeouts === 0 &&
                            pt.cancelledWhileWaiting === 0 &&
                            es.waiting === 0 &&
                            pd.waiting === 0);
                    }
                    const resolvedMeasured = pt.acquiredImmediate +
                        pt.acquiredAfterWait +
                        pt.acquireTimeouts +
                        pt.queueRejections +
                        pt.cancelledWhileWaiting;
                    assert(resolvedMeasured <= pt.calls &&
                        pt.calls - resolvedMeasured <= pd.waiting);
                    const aw = pt.acquireWaitMs;
                    assert(aw &&
                        typeof aw === "object" &&
                        !Array.isArray(aw) &&
                        (0, region_policy_1.hash)(Object.keys(aw).sort()) === expectedWaitKeys);
                    const acquiredCount = pt.acquiredImmediate + pt.acquiredAfterWait;
                    if (acquiredCount === 0) {
                        assert(aw.meanMs === null &&
                            aw.p50Ms === null &&
                            aw.p95Ms === null &&
                            aw.p99Ms === null &&
                            aw.maxMs === null);
                    }
                    else {
                        assert(typeof aw.meanMs === "number" &&
                            typeof aw.p50Ms === "number" &&
                            typeof aw.p95Ms === "number" &&
                            typeof aw.p99Ms === "number" &&
                            typeof aw.maxMs === "number" &&
                            aw.meanMs >= 0 &&
                            aw.p50Ms >= 0 &&
                            aw.p50Ms <= aw.p95Ms &&
                            aw.p95Ms <= aw.p99Ms &&
                            aw.p99Ms <= aw.maxMs &&
                            aw.meanMs <= aw.maxMs + 1e-9);
                        if (pt.acquiredAfterWait === 0) {
                            assert(aw.meanMs === 0 &&
                                aw.p50Ms === 0 &&
                                aw.p95Ms === 0 &&
                                aw.p99Ms === 0 &&
                                aw.maxMs === 0);
                        }
                    }
                    const ld = pt.leaseDurationMs;
                    assert(ld &&
                        typeof ld === "object" &&
                        !Array.isArray(ld) &&
                        (0, region_policy_1.hash)(Object.keys(ld).sort()) === expectedLeaseKeys);
                    const ldAllNull = ld.meanMs === null && ld.p95Ms === null;
                    const ldAllNum = typeof ld.meanMs === "number" &&
                        typeof ld.p95Ms === "number" &&
                        ld.meanMs >= 0 &&
                        ld.p95Ms >= 0;
                    assert(ldAllNull || ldAllNum);
                    if (acquiredCount === 0) {
                        assert(ldAllNull);
                    }
                    else if (acquiredCount > pd.unfinishedLeasesAtStop) {
                        assert(ldAllNum);
                    }
                }
                assert(seenPoolIds.size === expectedPools.length);
                const expectedBreakers = sideInput.circuitBreakers ?? [];
                const expectedBreakerMap = new Map(expectedBreakers.map((b) => [b.id, b]));
                assert(view.extensions.circuitBreakers.length === expectedBreakers.length);
                const seenBreakerIds = new Set();
                const baseBreakerKeys = [
                    "breakerId",
                    "edgeId",
                    "admittedCalls",
                    "rejectedOpenCalls",
                    "probesAdmitted",
                    "probesSucceeded",
                    "probesFailed",
                    "staleEpochCompletions",
                    "transitionsToOpen",
                    "transitionsToHalfOpen",
                    "transitionsToClosed",
                    "timeOpenMs",
                    "timeHalfOpenMs",
                    "timelineTruncated",
                    "droppedTimelineEntries",
                    "stateTimeline",
                ];
                const expectedBreakerKeys = (0, region_policy_1.hash)([...baseBreakerKeys].sort());
                const expectedBreakerKeysWithOmit = (0, region_policy_1.hash)([...baseBreakerKeys, "timelineOmittedForBudget"].sort());
                const warmupMs = sideInput.workload.warmupMs;
                const durationMs = sideInput.workload.durationMs;
                const measureEndMs = warmupMs + durationMs;
                for (const cb of view.extensions.circuitBreakers) {
                    assert(cb && typeof cb === "object" && !Array.isArray(cb));
                    const keyHash = (0, region_policy_1.hash)(Object.keys(cb).sort());
                    assert(keyHash === expectedBreakerKeys ||
                        keyHash === expectedBreakerKeysWithOmit);
                    assert(typeof cb.breakerId === "string" &&
                        !seenBreakerIds.has(cb.breakerId));
                    seenBreakerIds.add(cb.breakerId);
                    const def = expectedBreakerMap.get(cb.breakerId);
                    assert(def && cb.edgeId === def.scope.edgeId);
                    for (const k of [
                        "admittedCalls",
                        "rejectedOpenCalls",
                        "probesAdmitted",
                        "probesSucceeded",
                        "probesFailed",
                        "staleEpochCompletions",
                        "transitionsToOpen",
                        "transitionsToHalfOpen",
                        "transitionsToClosed",
                        "droppedTimelineEntries",
                    ]) {
                        assert(integer(cb[k]));
                    }
                    assert(cb.probesAdmitted <= cb.admittedCalls &&
                        cb.probesSucceeded + cb.probesFailed <= cb.probesAdmitted &&
                        cb.staleEpochCompletions <= cb.admittedCalls);
                    assert(typeof cb.timeOpenMs === "number" &&
                        typeof cb.timeHalfOpenMs === "number" &&
                        cb.timeOpenMs >= 0 &&
                        cb.timeHalfOpenMs >= 0 &&
                        cb.timeOpenMs + cb.timeHalfOpenMs <= durationMs + 1e-9);
                    assert(typeof cb.timelineTruncated === "boolean" &&
                        Array.isArray(cb.stateTimeline) &&
                        cb.stateTimeline.length <= scenario_v2_1.M3B_LIMITS.maxTimelineEntries);
                    if (cb.timelineOmittedForBudget !== undefined) {
                        assert(cb.timelineOmittedForBudget === true &&
                            cb.stateTimeline.length === 0 &&
                            cb.timelineTruncated === true &&
                            cb.droppedTimelineEntries > 0);
                    }
                    const totalTransitions = cb.transitionsToOpen +
                        cb.transitionsToHalfOpen +
                        cb.transitionsToClosed;
                    assert(totalTransitions ===
                        cb.stateTimeline.length + cb.droppedTimelineEntries);
                    assert(cb.timelineTruncated ===
                        (cb.droppedTimelineEntries > 0 ||
                            cb.timelineOmittedForBudget === true));
                    if (cb.droppedTimelineEntries > 0 &&
                        cb.timelineOmittedForBudget !== true) {
                        assert(cb.stateTimeline.length === scenario_v2_1.M3B_LIMITS.maxTimelineEntries);
                    }
                    const warmupCarryMargin = warmupMs > 0 ? 1 : 0;
                    assert(cb.transitionsToOpen <= cb.transitionsToHalfOpen + 1 &&
                        cb.transitionsToHalfOpen <=
                            cb.transitionsToOpen + warmupCarryMargin &&
                        cb.transitionsToClosed <=
                            cb.transitionsToHalfOpen + warmupCarryMargin);
                    const isLegalAdjacentState = (from, to) => (from === 0 && to === 1) ||
                        (from === 1 && to === 2) ||
                        (from === 2 && (to === 0 || to === 1));
                    let prevAtMs = warmupMs;
                    let prevCode = null;
                    let recordedOpen = 0;
                    let recordedHalfOpen = 0;
                    let recordedClosed = 0;
                    for (const entry of cb.stateTimeline) {
                        assert(Array.isArray(entry) &&
                            entry.length === 2 &&
                            integer(entry[0]) &&
                            entry[0] >= prevAtMs &&
                            entry[0] < measureEndMs &&
                            (entry[1] === 0 || entry[1] === 1 || entry[1] === 2));
                        const code = entry[1];
                        if (prevCode === null) {
                            if (warmupMs === 0) {
                                assert(code === 1);
                            }
                        }
                        else {
                            assert(isLegalAdjacentState(prevCode, code));
                        }
                        if (code === 1)
                            recordedOpen++;
                        else if (code === 2)
                            recordedHalfOpen++;
                        else
                            recordedClosed++;
                        prevAtMs = entry[0];
                        prevCode = code;
                    }
                    if (cb.droppedTimelineEntries === 0) {
                        assert(recordedOpen === cb.transitionsToOpen &&
                            recordedHalfOpen === cb.transitionsToHalfOpen &&
                            recordedClosed === cb.transitionsToClosed);
                    }
                    else {
                        assert(recordedOpen <= cb.transitionsToOpen &&
                            recordedHalfOpen <= cb.transitionsToHalfOpen &&
                            recordedClosed <= cb.transitionsToClosed);
                    }
                    if (!def.enabled) {
                        assert(cb.admittedCalls === 0 &&
                            cb.rejectedOpenCalls === 0 &&
                            cb.probesAdmitted === 0 &&
                            cb.probesSucceeded === 0 &&
                            cb.probesFailed === 0 &&
                            cb.staleEpochCompletions === 0 &&
                            totalTransitions === 0 &&
                            cb.timeOpenMs === 0 &&
                            cb.timeHalfOpenMs === 0 &&
                            cb.timelineTruncated === false &&
                            cb.droppedTimelineEntries === 0 &&
                            cb.stateTimeline.length === 0 &&
                            cb.timelineOmittedForBudget === undefined);
                    }
                }
                assert(seenBreakerIds.size === expectedBreakers.length);
                const expectedRetryBudgets = sideInput.retryBudgets ?? [];
                const expectedRetryMap = new Map(expectedRetryBudgets.map((b) => [b.id, b]));
                assert(view.extensions.retryBudgets.length === expectedRetryBudgets.length);
                const seenRetryIds = new Set();
                const expectedRetryKeys = (0, region_policy_1.hash)([
                    "budgetId",
                    "scopeKind",
                    "scopeTarget",
                    "firstAttempts",
                    "retriesRequested",
                    "retriesGranted",
                    "retriesSuppressedByBudget",
                    "retriesSuppressedByDeadline",
                    "retriesSuppressedByPolicy",
                    "amplificationRatio",
                    "minTokensObserved",
                    "endTokens",
                ].sort());
                for (const rb of view.extensions.retryBudgets) {
                    assert(rb &&
                        typeof rb === "object" &&
                        !Array.isArray(rb) &&
                        (0, region_policy_1.hash)(Object.keys(rb).sort()) === expectedRetryKeys);
                    assert(typeof rb.budgetId === "string" && !seenRetryIds.has(rb.budgetId));
                    seenRetryIds.add(rb.budgetId);
                    const def = expectedRetryMap.get(rb.budgetId);
                    assert(def);
                    const expectedTarget = def.scope.kind === "global"
                        ? "global"
                        : def.scope.kind === "region"
                            ? def.scope.region
                            : def.scope.operationId;
                    assert(rb.scopeKind === def.scope.kind &&
                        rb.scopeTarget === expectedTarget);
                    for (const k of [
                        "firstAttempts",
                        "retriesRequested",
                        "retriesGranted",
                        "retriesSuppressedByBudget",
                        "retriesSuppressedByDeadline",
                        "retriesSuppressedByPolicy",
                    ]) {
                        assert(integer(rb[k]));
                    }
                    assert(rb.retriesGranted +
                        rb.retriesSuppressedByBudget +
                        rb.retriesSuppressedByDeadline <=
                        rb.retriesRequested);
                    assert(typeof rb.amplificationRatio === "number" &&
                        typeof rb.minTokensObserved === "number" &&
                        typeof rb.endTokens === "number");
                    const expectedAmp = rb.firstAttempts > 0
                        ? (rb.firstAttempts + rb.retriesGranted) / rb.firstAttempts
                        : 1;
                    assert(Math.abs(rb.amplificationRatio - expectedAmp) < 1e-12);
                    assert(rb.minTokensObserved >= 0 &&
                        rb.endTokens >= 0 &&
                        rb.minTokensObserved <= rb.endTokens + 1e-12 &&
                        rb.endTokens <= def.burstAllowance + 1e-9);
                    if (!def.enabled) {
                        assert(rb.firstAttempts === 0 &&
                            rb.retriesRequested === 0 &&
                            rb.retriesGranted === 0 &&
                            rb.retriesSuppressedByBudget === 0 &&
                            rb.retriesSuppressedByDeadline === 0 &&
                            rb.retriesSuppressedByPolicy === 0 &&
                            rb.amplificationRatio === 1 &&
                            rb.minTokensObserved === def.initialTokens &&
                            rb.endTokens === def.initialTokens);
                    }
                    else {
                        const pop = rb.scopeKind === "global"
                            ? view.summary
                            : rb.scopeKind === "region"
                                ? view.origins[rb.scopeTarget]
                                : view.operations[rb.scopeTarget];
                        assert(pop &&
                            rb.firstAttempts === pop.offeredRequests &&
                            rb.firstAttempts + rb.retriesGranted === pop.attempts);
                        assert(rb.retriesSuppressedByPolicy +
                            (rb.retriesRequested - rb.retriesGranted) ===
                            pop.failedRequests);
                        assert(rb.retriesSuppressedByPolicy >=
                            (pop.failures?.DEADLINE ?? 0) +
                                (pop.failures?.CIRCUIT_OPEN ?? 0));
                        const opRetryCap = (op) => op.idempotent ? Math.max(0, op.retry.maxAttempts - 1) : 0;
                        const globalRetryCap = sideInput.workload.operations.reduce((sum, op) => sum +
                            (view.operations[op.id]?.offeredRequests ?? 0) * opRetryCap(op), 0);
                        let maxScopeRetryRequests;
                        if (rb.scopeKind === "global") {
                            maxScopeRetryRequests = globalRetryCap;
                        }
                        else if (rb.scopeKind === "operation") {
                            const opDef = sideInput.workload.operations.find((o) => o.id === rb.scopeTarget);
                            assert(opDef);
                            maxScopeRetryRequests = pop.offeredRequests * opRetryCap(opDef);
                        }
                        else {
                            const maxOpCap = sideInput.workload.operations.reduce((m, op) => Math.max(m, opRetryCap(op)), 0);
                            maxScopeRetryRequests = Math.min(pop.offeredRequests * maxOpCap, globalRetryCap);
                        }
                        assert(rb.retriesRequested <= maxScopeRetryRequests &&
                            rb.retriesGranted <= maxScopeRetryRequests);
                    }
                }
                assert(seenRetryIds.size === expectedRetryBudgets.length);
                const expectedAutoscalers = sideInput.autoscaleControllers;
                assert(view.extensions.autoscaleControllers.length === expectedAutoscalers.length);
                const seenControllers = new Set();
                for (const raw of view.extensions.autoscaleControllers) {
                    const parsed = autoscale_controller_1.autoscaleTelemetrySchema.safeParse(raw);
                    assert(parsed.success);
                    const a = parsed.data;
                    assert(!seenControllers.has(a.controllerId));
                    seenControllers.add(a.controllerId);
                    const def = expectedAutoscalers.find(c => c.id === a.controllerId);
                    assert(def && def.targetNodeId === a.targetNodeId);
                    const initial = sideInput.nodes.find(n => n.id === def.targetNodeId);
                    assert(initial.type !== "client");
                    const counts = a.endReplicas;
                    assert(counts.desired === counts.ready + counts.starting && counts.desired >= def.minReplicas && counts.desired <= def.maxReplicas && counts.ready + counts.starting + counts.draining <= def.maxReplicas);
                    assert(a.minReadyReplicas <= a.maxReadyReplicas && a.maxReadyReplicas <= def.maxReplicas);
                    const maxTicks = Math.max(0, Math.ceil((sideInput.workload.warmupMs + sideInput.workload.durationMs) / def.evaluationIntervalMs) - 1);
                    assert(a.evaluations <= maxTicks && a.scaleUpDecisions + a.scaleDownDecisions <= a.evaluations);
                    assert(a.replicasStarted >= a.scaleUpDecisions && a.replicasStarted <= a.scaleUpDecisions * def.scaleUpStepMax);
                    assert(a.timelineTruncated === (a.droppedTimelineEntries > 0));
                    assert(a.timelineOmittedForBudget === undefined || (a.timelineOmittedForBudget === true && a.timeline.length === 0 && a.droppedTimelineEntries > 0));
                    if (a.droppedTimelineEntries > 0 && !a.timelineOmittedForBudget)
                        assert(a.timeline.length === 32);
                    const warmup = sideInput.workload.warmupMs;
                    const end = warmup + sideInput.workload.durationMs;
                    const firstMeasuredTick = Math.max(1, Math.ceil(warmup / def.evaluationIntervalMs));
                    const lastMeasuredTick = Math.ceil(end / def.evaluationIntervalMs) - 1;
                    const measuredTicks = Math.max(0, lastMeasuredTick - firstMeasuredTick + 1);
                    assert(a.evaluations === (def.enabled ? measuredTicks : 0));
                    assert(a.timeline.length + a.droppedTimelineEntries ===
                        a.evaluations + a.replicasReady + a.replicasDrainedClean + a.replicasForceTerminated);
                    const warmupTicks = Math.max(0, Math.ceil(warmup / def.evaluationIntervalMs) - 1);
                    const possibleWarmupStarts = warmupTicks * def.scaleUpStepMax;
                    const possibleStarts = possibleWarmupStarts + a.replicasStarted;
                    assert(a.replicasReady <= possibleStarts);
                    assert(a.replicasDrainedClean + a.replicasForceTerminated <= initial.replicas + possibleStarts);
                    assert(a.replicasDrainedClean + a.replicasForceTerminated <=
                        (warmupTicks + a.scaleDownDecisions) * def.scaleDownStepMax);
                    assert(a.maxReadyReplicas <= initial.replicas + possibleStarts);
                    if (warmup === 0)
                        assert(a.minReadyReplicas <= initial.replicas && a.maxReadyReplicas >= initial.replicas);
                    assert("serviceSlotsPerReplica" in initial.properties && "waitingCapacity" in initial.properties);
                    assert(a.callsAbortedOnForceDrain <= a.replicasForceTerminated *
                        (initial.properties.serviceSlotsPerReplica + initial.properties.waitingCapacity));
                    let previousTime = sideInput.workload.warmupMs;
                    for (const row of a.timeline) {
                        assert(row[0] >= previousTime && row[0] < sideInput.workload.warmupMs + sideInput.workload.durationMs);
                        assert(row[2] >= a.minReadyReplicas && row[2] <= a.maxReadyReplicas);
                        assert(row[1] === row[2] + row[3] && row[1] >= def.minReplicas && row[1] <= def.maxReplicas && row[2] + row[3] + row[4] <= def.maxReplicas);
                        previousTime = row[0];
                    }
                    if (!def.enabled) {
                        for (const k of ["evaluations", "scaleUpDecisions", "scaleDownDecisions", "replicasStarted", "replicasReady", "replicasDrainedClean", "replicasForceTerminated", "callsAbortedOnForceDrain", "droppedTimelineEntries"])
                            assert(a[k] === 0);
                        assert(a.minReadyReplicas === initial.replicas && a.maxReadyReplicas === initial.replicas && counts.ready === initial.replicas && counts.starting === 0 && counts.draining === 0 && a.timeline.length === 0 && !a.timelineTruncated);
                    }
                }
                assert(seenControllers.size === expectedAutoscalers.length);
                const dnsDef = sideInput.dnsFailover;
                if (!dnsDef?.enabled)
                    assert(view.extensions.dnsFailover === null);
                else {
                    const parsed = dns_failover_1.dnsTelemetrySchema.safeParse(view.extensions.dnsFailover);
                    assert(parsed.success);
                    const d = parsed.data;
                    assert(d.totalResolutions === view.summary.attempts && d.cacheHits + d.cacheMisses === d.totalResolutions);
                    assert(d.coalescedWaiters <= d.cacheMisses && d.lookupDeadlineExpiries <= d.cacheMisses && d.requestsSentToStaleAnswer <= d.totalResolutions);
                    assert(d.perCohort.length === dnsDef.cohorts.length && new Set(d.perCohort.map(c => c.cohortId)).size === d.perCohort.length);
                    for (const c of d.perCohort) {
                        const def = dnsDef.cohorts.find(x => x.id === c.cohortId);
                        assert(def && c.region === def.region);
                        assert(c.staleRequests <= c.hits + c.misses);
                        if (!c.misses)
                            assert(c.avgLookupMs === 0);
                    }
                    assert(d.perCohort.reduce((n, c) => n + c.hits, 0) === d.cacheHits && d.perCohort.reduce((n, c) => n + c.misses, 0) === d.cacheMisses && d.perCohort.reduce((n, c) => n + c.staleRequests, 0) === d.requestsSentToStaleAnswer);
                    for (const [region, pop] of Object.entries(view.origins))
                        assert(d.perCohort.filter(c => c.region === region).reduce((n, c) => n + c.hits + c.misses, 0) === pop.attempts);
                    const end = sideInput.workload.warmupMs + sideInput.workload.durationMs, stop = end + sideInput.workload.drainMs;
                    const ticks = Math.max(0, Math.ceil(end / dnsDef.authoritativeHealthCheckMs) - 1);
                    assert(d.authoritativeAnswerChanges <= ticks * sideInput.routing.length);
                    const refreshes = dnsDef.cohorts.reduce((n, c) => n + sideInput.workload.operations.length * (1 + Math.ceil(stop / Math.max(c.ttlClampMinMs, Math.min(c.ttlClampMaxMs, dnsDef.answerTtlMs)))), 0);
                    for (const c of d.perCohort)
                        assert(c.answerChanges <= refreshes);
                    assert(d.timelineTruncated === (d.droppedTimelineEntries > 0));
                    assert(d.timelineOmittedForBudget === undefined || (d.timeline.length === 0 && d.droppedTimelineEntries > 0));
                    if (d.timelineTruncated && !d.timelineOmittedForBudget)
                        assert(d.timeline.length === 64);
                    assert(d.timeline.length + d.droppedTimelineEntries <= dnsDef.cohorts.length * sideInput.workload.operations.length + ticks * sideInput.routing.length + refreshes);
                    let previous = sideInput.workload.warmupMs;
                    for (const row of d.timeline) {
                        assert(row[0] >= previous && row[0] < end);
                        previous = row[0];
                        assert(row[1] < dnsDef.cohorts.length && row[2] < sideInput.nodes.length);
                        if (row[3] === 1 || row[3] === 2)
                            assert(row[1] === -1);
                        else
                            assert(row[1] >= 0);
                        if (row[3] === 0)
                            assert(row[0] === 0);
                        if (row[2] >= 0)
                            assert(sideInput.routing.some(r => [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds].includes(sideInput.nodes[row[2]].id)));
                    }
                    if (!d.timelineTruncated)
                        assert(d.timeline.filter(r => r[3] === 1 || r[3] === 2).length === d.authoritativeAnswerChanges);
                }
            }
            assert(new Set(view.nodes.map((n) => n.id)).size === view.nodes.length);
            assert(integer(view.diagnostics?.processedEvents));
            eventTotal += view.diagnostics.processedEvents;
            assert(view.regional?.links.length === sideInput.network.length);
            for (const link of view.regional.links)
                assert(sideInput.network.some((n) => n.from + ">" + n.to === link.pair) &&
                    integer(link.bytes) &&
                    integer(link.transfers) &&
                    integer(link.pending));
        }
        if (result.mode === "paired") {
            for (const key of ["offeredRequests"])
                assert(repetition.baseline.summary[key] === repetition.outage.summary[key]);
            for (const id of Object.keys(repetition.baseline.origins))
                assert(repetition.baseline.origins[id].offeredRequests ===
                    repetition.outage.origins[id].offeredRequests);
        }
    }
    if (isV2) {
        assert(Buffer.byteLength(JSON.stringify(allExtSides)) <=
            scenario_v2_1.M3A_LIMITS.maxExtensionAggregateBytes);
    }
    assert(eventTotal === result.processedEvents &&
        eventTotal <= snapshot.budgets.maxEvents);
    assert(zod_1.z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .safeParse(result.scenarioHash).success);
    assert(Buffer.byteLength(JSON.stringify(raw)) <= snapshot.budgets.maxResultBytes);
    if (result.wireVersion !== undefined || result.telemetry !== undefined)
        (0, result_codec_1.validateTelemetry)(result, snapshot.scenario.workload.durationSeconds * 1000);
    return raw;
}
