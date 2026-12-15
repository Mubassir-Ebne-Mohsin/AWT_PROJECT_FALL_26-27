"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports._V1_COMPONENT_BASE_REF = exports.regionalInputV2Schema = exports.componentNodeV2Schema = exports.connectionPoolComponentNodeSchema = exports.versionedDraftScenarioSchema = exports.draftScenarioV2Schema = exports.extensionsV2Schema = exports.editorLayoutV2Schema = exports.DEFAULT_CONNECTION_POOL_PROPERTIES = exports.connectionPoolPropertiesSchema = exports.circuitBreakerInputSchema = exports.circuitBreakerDraftSchema = exports.DEFAULT_CIRCUIT_BREAKER = exports.BREAKER_COUNTABLE_FAILURES = exports.retryBudgetInputSchema = exports.retryBudgetDraftSchema = exports.retryBudgetScopeSchema = exports.DEFAULT_RETRY_BUDGET = exports.RETRY_JITTER_STRATEGIES = exports.RETRY_TOKEN_EPS = exports.M3C_LIMITS = exports.autoscaleInputSchema = exports.autoscaleDraftSchema = exports.DEFAULT_AUTOSCALE = exports.AUTOSCALE_TARGETS = exports.M3D_LIMITS = exports.M3B_LIMITS = exports.M3A_LIMITS = void 0;
exports.getRetryBudgetScopeKey = getRetryBudgetScopeKey;
exports.adaptRegionalScenarioV2 = adaptRegionalScenarioV2;
exports.adaptVersionedRegionalScenario = adaptVersionedRegionalScenario;
exports.normalizeNodesForAdmissionV2 = normalizeNodesForAdmissionV2;
exports.computeMaxPoolVisits = computeMaxPoolVisits;
exports.estimateRegionalEventsV2 = estimateRegionalEventsV2;
exports.canonicalV2 = canonicalV2;
exports.stripVisualMetadataV2 = stripVisualMetadataV2;
const dns_contract_1 = require("./dns-contract");
const zod_1 = require("zod");
const arrivals_1 = require("../arrivals");
const component_input_1 = require("../component-input");
const engine_1 = require("../engine");
const regional_scenario_1 = require("../regional-scenario");
const id = zod_1.z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
    .refine((v) => !["constructor", "prototype", "__proto__"].includes(v));
const region = zod_1.z.enum(["us-east", "eu-west", "ap-south"]);
const int = (min, max) => zod_1.z.number().int().min(min).max(max);
exports.M3A_LIMITS = Object.freeze({
    maxPools: 4,
    maxConnections: 512,
    maxWaitingRequests: 5000,
    minAcquireTimeoutMs: 1,
    maxAcquireTimeoutMs: 60000,
    minIdleEvictionMs: 1000,
    maxIdleEvictionMs: 600000,
    maxExtensionAggregateBytes: 384 * 1024,
});
exports.M3B_LIMITS = Object.freeze({
    maxBreakers: 16,
    minWindowMs: 1000,
    maxWindowMs: 60000,
    minSamples: 1,
    maxSamples: 10000,
    minFailureRateThreshold: 0.01,
    maxFailureRateThreshold: 1.0,
    minOpenDurationMs: 500,
    maxOpenDurationMs: 60000,
    minHalfOpenMaxProbes: 1,
    maxHalfOpenMaxProbes: 20,
    maxTimelineEntries: 32,
});
exports.M3D_LIMITS = Object.freeze({ maxControllers: 8, maxReplicas: 200, maxTimelineEntries: 32 });
exports.AUTOSCALE_TARGETS = ["cdn", "lb", "gateway", "app", "cache", "worker"];
exports.DEFAULT_AUTOSCALE = { label: "Autoscaler", enabled: true, minReplicas: 1, maxReplicas: 10, targetUtilization: 0.7, toleranceBand: 0.05, evaluationIntervalMs: 5000, metricWindowMs: 10000, scaleUpStepMax: 2, scaleDownStepMax: 1, scaleUpStabilizationMs: 15000, scaleDownStabilizationMs: 60000, startupReadinessMs: { kind: "constant", valueMs: 10000 }, drainGraceMs: 15000 };
const readiness = zod_1.z.discriminatedUnion("kind", [
    zod_1.z.strictObject({ kind: zod_1.z.literal("constant"), valueMs: zod_1.z.number().finite().min(0).max(300000) }),
    zod_1.z.strictObject({ kind: zod_1.z.literal("exponential"), meanMs: zod_1.z.number().finite().min(0.001).max(300000) }),
    zod_1.z.strictObject({ kind: zod_1.z.literal("lognormal"), meanMs: zod_1.z.number().finite().min(0.001).max(300000), coefficientOfVariation: zod_1.z.number().finite().min(0.01).max(3) }),
]);
const autoscaleFields = { id, enabled: zod_1.z.boolean(), targetNodeId: id, minReplicas: int(1, 200), maxReplicas: int(1, 200), targetUtilization: zod_1.z.number().finite().min(0.1).max(0.95), toleranceBand: zod_1.z.number().finite().min(0).max(0.25), evaluationIntervalMs: int(1000, 60000), metricWindowMs: int(1000, 60000), scaleUpStepMax: int(1, 50), scaleDownStepMax: int(1, 50), scaleUpStabilizationMs: int(0, 300000), scaleDownStabilizationMs: int(0, 300000), startupReadinessMs: readiness, drainGraceMs: int(0, 60000) };
exports.autoscaleDraftSchema = zod_1.z.strictObject({ ...autoscaleFields, label: zod_1.z.string().trim().min(1).max(80) });
exports.autoscaleInputSchema = zod_1.z.strictObject(autoscaleFields);
exports.M3C_LIMITS = Object.freeze({
    maxBudgets: 8,
    minMaxRetryRatio: 0,
    maxMaxRetryRatio: 1,
    minBurstAllowance: 0,
    maxBurstAllowance: 10000,
    minRetriesPerSecondMin: 0,
    minRetriesPerSecondMax: 100,
    tokenEps: 1e-12,
});
exports.RETRY_TOKEN_EPS = exports.M3C_LIMITS.tokenEps;
exports.RETRY_JITTER_STRATEGIES = ["none", "equal", "full"];
exports.DEFAULT_RETRY_BUDGET = {
    label: "Retry budget",
    enabled: true,
    maxRetryRatio: 0.2,
    burstAllowance: 10,
    initialTokens: 10,
    minRetriesPerSecond: 0,
    jitterStrategy: "full",
};
exports.retryBudgetScopeSchema = zod_1.z.discriminatedUnion("kind", [
    zod_1.z.strictObject({ kind: zod_1.z.literal("global") }),
    zod_1.z.strictObject({ kind: zod_1.z.literal("region"), region }),
    zod_1.z.strictObject({ kind: zod_1.z.literal("operation"), operationId: id }),
]);
const retryBudgetCoreFields = {
    id,
    enabled: zod_1.z.boolean(),
    scope: exports.retryBudgetScopeSchema,
    maxRetryRatio: zod_1.z
        .number()
        .finite()
        .min(exports.M3C_LIMITS.minMaxRetryRatio)
        .max(exports.M3C_LIMITS.maxMaxRetryRatio),
    burstAllowance: int(exports.M3C_LIMITS.minBurstAllowance, exports.M3C_LIMITS.maxBurstAllowance),
    initialTokens: int(exports.M3C_LIMITS.minBurstAllowance, exports.M3C_LIMITS.maxBurstAllowance),
    minRetriesPerSecond: zod_1.z
        .number()
        .finite()
        .min(exports.M3C_LIMITS.minRetriesPerSecondMin)
        .max(exports.M3C_LIMITS.minRetriesPerSecondMax),
    jitterStrategy: zod_1.z.enum(exports.RETRY_JITTER_STRATEGIES),
};
function refineRetryBudget(b, ctx) {
    if (b.initialTokens > b.burstAllowance) {
        ctx.addIssue({
            code: "custom",
            path: ["initialTokens"],
            message: "RETRY_INITIAL_EXCEEDS_BURST: initialTokens must not exceed burstAllowance",
        });
    }
}
exports.retryBudgetDraftSchema = zod_1.z
    .strictObject({
    ...retryBudgetCoreFields,
    label: zod_1.z.string().trim().min(1).max(80),
})
    .superRefine(refineRetryBudget);
exports.retryBudgetInputSchema = zod_1.z
    .strictObject({
    ...retryBudgetCoreFields,
})
    .superRefine(refineRetryBudget);
function getRetryBudgetScopeKey(scope) {
    if (scope.kind === "global")
        return "global";
    if (scope.kind === "region")
        return `region:${scope.region}`;
    return `operation:${scope.operationId}`;
}
exports.BREAKER_COUNTABLE_FAILURES = [
    "QUEUE_FULL",
    "RATE_LIMITED",
    "DEADLINE",
    "UNAVAILABLE",
    "POOL_TIMEOUT",
    "POOL_QUEUE_FULL",
];
const BREAKER_COUNTABLE_SET = new Set(exports.BREAKER_COUNTABLE_FAILURES);
exports.DEFAULT_CIRCUIT_BREAKER = {
    label: "Circuit breaker",
    enabled: true,
    windowMs: 10000,
    minimumSamples: 20,
    failureRateThreshold: 0.5,
    countedFailures: [...exports.BREAKER_COUNTABLE_FAILURES],
    openDurationMs: 10000,
    halfOpenMaxProbes: 3,
    halfOpenSuccessesToClose: 2,
};
const circuitBreakerScopeSchema = zod_1.z.strictObject({
    kind: zod_1.z.literal("edge"),
    edgeId: id,
    operationIds: zod_1.z.array(id).min(1).max(8),
});
const circuitBreakerCoreFields = {
    id,
    enabled: zod_1.z.boolean(),
    scope: circuitBreakerScopeSchema,
    windowMs: int(exports.M3B_LIMITS.minWindowMs, exports.M3B_LIMITS.maxWindowMs),
    minimumSamples: int(exports.M3B_LIMITS.minSamples, exports.M3B_LIMITS.maxSamples),
    failureRateThreshold: zod_1.z
        .number()
        .finite()
        .min(exports.M3B_LIMITS.minFailureRateThreshold)
        .max(exports.M3B_LIMITS.maxFailureRateThreshold),
    countedFailures: zod_1.z.array(zod_1.z.string()).min(1).max(6),
    openDurationMs: int(exports.M3B_LIMITS.minOpenDurationMs, exports.M3B_LIMITS.maxOpenDurationMs),
    halfOpenMaxProbes: int(exports.M3B_LIMITS.minHalfOpenMaxProbes, exports.M3B_LIMITS.maxHalfOpenMaxProbes),
    halfOpenSuccessesToClose: int(exports.M3B_LIMITS.minHalfOpenMaxProbes, exports.M3B_LIMITS.maxHalfOpenMaxProbes),
};
function refineCircuitBreaker(b, ctx) {
    if (new Set(b.scope.operationIds).size !== b.scope.operationIds.length) {
        ctx.addIssue({
            code: "custom",
            path: ["scope", "operationIds"],
            message: "BREAKER_DUPLICATE_OPERATION: circuit breaker scope.operationIds must be unique",
        });
    }
    if (b.countedFailures.includes("CIRCUIT_OPEN")) {
        ctx.addIssue({
            code: "custom",
            path: ["countedFailures"],
            message: "BREAKER_SELF_COUNT_FORBIDDEN: CIRCUIT_OPEN cannot be included in countedFailures",
        });
    }
    for (const reason of b.countedFailures) {
        if (reason !== "CIRCUIT_OPEN" && !BREAKER_COUNTABLE_SET.has(reason)) {
            ctx.addIssue({
                code: "custom",
                path: ["countedFailures"],
                message: `BREAKER_INVALID_FAILURE_REASON: Unsupported counted failure reason ${reason}`,
            });
        }
    }
    if (new Set(b.countedFailures).size !== b.countedFailures.length) {
        ctx.addIssue({
            code: "custom",
            path: ["countedFailures"],
            message: "BREAKER_DUPLICATE_COUNTED_FAILURE: countedFailures must contain unique failure reasons",
        });
    }
    if (b.halfOpenSuccessesToClose > b.halfOpenMaxProbes) {
        ctx.addIssue({
            code: "custom",
            path: ["halfOpenSuccessesToClose"],
            message: "BREAKER_PROBE_BOUNDS: halfOpenSuccessesToClose must not exceed halfOpenMaxProbes",
        });
    }
}
exports.circuitBreakerDraftSchema = zod_1.z
    .strictObject({
    ...circuitBreakerCoreFields,
    label: zod_1.z.string().trim().min(1).max(80),
})
    .superRefine(refineCircuitBreaker);
exports.circuitBreakerInputSchema = zod_1.z
    .strictObject({
    ...circuitBreakerCoreFields,
})
    .superRefine(refineCircuitBreaker);
exports.connectionPoolPropertiesSchema = zod_1.z
    .strictObject({
    maxConnections: int(1, exports.M3A_LIMITS.maxConnections),
    initialReadyConnections: int(0, exports.M3A_LIMITS.maxConnections),
    maxWaitingRequests: int(0, exports.M3A_LIMITS.maxWaitingRequests),
    acquireTimeoutMs: int(exports.M3A_LIMITS.minAcquireTimeoutMs, exports.M3A_LIMITS.maxAcquireTimeoutMs),
    connectionSetupTime: component_input_1.demand,
    idleEvictionMs: int(exports.M3A_LIMITS.minIdleEvictionMs, exports.M3A_LIMITS.maxIdleEvictionMs).nullable(),
})
    .refine((p) => p.initialReadyConnections <= p.maxConnections, {
    message: "POOL_INITIAL_EXCEEDS_MAX: initialReadyConnections must not exceed maxConnections",
    path: ["initialReadyConnections"],
});
exports.DEFAULT_CONNECTION_POOL_PROPERTIES = {
    maxConnections: 16,
    initialReadyConnections: 4,
    maxWaitingRequests: 100,
    acquireTimeoutMs: 1000,
    connectionSetupTime: { kind: "constant", valueMs: 5 },
    idleEvictionMs: null,
};
const regionFrameSchema = zod_1.z.strictObject({
    x: zod_1.z.number().finite().min(-100000).max(100000),
    y: zod_1.z.number().finite().min(-100000).max(100000),
    width: zod_1.z.number().finite().min(240).max(20000),
    height: zod_1.z.number().finite().min(240).max(20000),
});
exports.editorLayoutV2Schema = zod_1.z.strictObject({
    version: zod_1.z.literal(1),
    regionFrames: zod_1.z
        .strictObject({
        "us-east": regionFrameSchema.optional(),
        "eu-west": regionFrameSchema.optional(),
        "ap-south": regionFrameSchema.optional(),
    })
        .optional(),
    collapsedPanels: zod_1.z
        .array(zod_1.z.enum(["palette", "inspector"]))
        .max(2)
        .optional(),
});
exports.extensionsV2Schema = zod_1.z.strictObject({
    circuitBreakers: zod_1.z
        .array(exports.circuitBreakerDraftSchema)
        .max(exports.M3B_LIMITS.maxBreakers, `BREAKER_MAX_COUNT_EXCEEDED: At most ${exports.M3B_LIMITS.maxBreakers} circuit breakers permitted`)
        .optional(),
    retryBudgets: zod_1.z
        .array(exports.retryBudgetDraftSchema)
        .max(exports.M3C_LIMITS.maxBudgets, `RETRY_MAX_COUNT_EXCEEDED: At most ${exports.M3C_LIMITS.maxBudgets} retry budgets permitted`)
        .optional(),
    autoscaleControllers: zod_1.z.array(exports.autoscaleDraftSchema).max(8, "AUTOSCALE_MAX_COUNT_EXCEEDED").optional(),
    dnsFailover: dns_contract_1.dnsConfigSchema.nullable().optional(),
});
const geometry = {
    id,
    label: zod_1.z.string().trim().min(1).max(80),
    x: zod_1.z.number().finite().min(-100000).max(100000),
    y: zod_1.z.number().finite().min(-100000).max(100000),
    region,
};
const profiled = {
    ...geometry,
    profileId: id,
    profileVersion: int(1, 1000000),
    replicas: int(1, 200),
};
const graphNodeV2Schema = zod_1.z.discriminatedUnion("type", [
    zod_1.z.strictObject({ ...geometry, type: zod_1.z.literal("client") }),
    zod_1.z.strictObject({
        ...profiled,
        type: zod_1.z.enum([
            "cdn",
            "lb",
            "gateway",
            "app",
            "worker",
            "cache",
            "db",
            "queue",
            "storage",
            "external",
        ]),
    }),
    zod_1.z.strictObject({
        ...profiled,
        type: zod_1.z.literal("replica"),
        primaryNodeId: id,
    }),
    zod_1.z.strictObject({
        ...geometry,
        type: zod_1.z.literal("connection_pool"),
        targetDbNodeId: id,
        profileId: id,
        profileVersion: int(1, 1000000),
        replicas: zod_1.z.literal(1),
    }),
]);
const profileV2Schema = zod_1.z.strictObject({
    id,
    version: int(1, 1000000),
    label: zod_1.z.string().trim().min(1).max(100),
    origin: zod_1.z.enum(["reference", "measured", "custom"]),
    provenance: zod_1.z.string().trim().min(1).max(500),
    component: zod_1.z.enum([
        "cdn",
        "lb",
        "gateway",
        "app",
        "worker",
        "cache",
        "db",
        "replica",
        "queue",
        "storage",
        "external",
        "connection_pool",
    ]),
    properties: zod_1.z.record(zod_1.z.string(), zod_1.z.unknown()),
});
exports.draftScenarioV2Schema = zod_1.z.strictObject({
    schemaVersion: zod_1.z.literal(2),
    engineContract: zod_1.z.literal("region-lab-event-v2-draft"),
    regions: zod_1.z.array(region).min(1).max(3),
    profiles: zod_1.z.array(profileV2Schema).min(1).max(36),
    graph: zod_1.z.strictObject({
        nodes: zod_1.z.array(graphNodeV2Schema).min(2).max(36),
        edges: regional_scenario_1.draftScenarioSchema.shape.graph.shape.edges,
    }),
    network: regional_scenario_1.draftScenarioSchema.shape.network,
    routing: regional_scenario_1.draftScenarioSchema.shape.routing,
    workload: regional_scenario_1.draftScenarioSchema.shape.workload,
    outage: regional_scenario_1.draftScenarioSchema.shape.outage,
    targets: regional_scenario_1.draftScenarioSchema.shape.targets,
    runOptions: regional_scenario_1.draftScenarioSchema.shape.runOptions,
    editorLayout: exports.editorLayoutV2Schema.optional(),
    extensions: exports.extensionsV2Schema.optional(),
});
exports.versionedDraftScenarioSchema = zod_1.z.discriminatedUnion("schemaVersion", [regional_scenario_1.draftScenarioSchema, exports.draftScenarioV2Schema]);
exports.connectionPoolComponentNodeSchema = zod_1.z.strictObject({
    id,
    region,
    profileId: id,
    profileVersion: int(1, 1000000),
    type: zod_1.z.literal("connection_pool"),
    replicas: zod_1.z.literal(1),
    targetDbNodeId: id,
    properties: exports.connectionPoolPropertiesSchema,
});
exports.componentNodeV2Schema = zod_1.z.discriminatedUnion("type", [
    ...component_input_1.componentNodeSchema.options,
    exports.connectionPoolComponentNodeSchema,
]);
const ms = zod_1.z.number().int().min(0).max(60000);
exports.regionalInputV2Schema = component_input_1.componentInputBase
    .omit({ componentVersion: true, nodes: true })
    .extend({
    regionalVersion: zod_1.z.literal(2),
    nodes: zod_1.z.array(exports.componentNodeV2Schema).min(2).max(36),
    network: zod_1.z
        .array(zod_1.z.strictObject({
        from: region,
        to: region,
        oneWayDelay: component_input_1.demand,
        bandwidthMbps: zod_1.z.number().min(0.001).max(1000000),
        provenance: zod_1.z.string().trim().min(1).max(500),
    }))
        .min(1)
        .max(9),
    routing: zod_1.z
        .array(zod_1.z.strictObject({
        originRegion: region,
        operationId: id,
        policy: zod_1.z.enum(["explicit", "nearest_healthy"]),
        primaryEntryNodeId: id,
        fallbackEntryNodeIds: zod_1.z.array(id).max(2),
        detectionMs: ms,
        switchMs: ms,
        failbackMs: ms,
        returnOnRecovery: zod_1.z.boolean(),
    }))
        .min(1)
        .max(24),
    outage: zod_1.z
        .strictObject({
        id,
        scope: zod_1.z.literal("application_deployment"),
        region,
        affectedNodeIds: zod_1.z.array(id).min(1).max(12),
        startMs: zod_1.z.number().int().min(0).max(3600000),
        durationMs: zod_1.z.number().int().min(1).max(3600000),
        inFlightPolicy: zod_1.z.literal("abort_at_failed_node"),
    })
        .nullable(),
    regionalTargets: zod_1.z
        .array(zod_1.z.strictObject({
        region,
        p95Ms: zod_1.z.number().min(1).max(60000),
        errorBudgetRatio: zod_1.z.number().min(0).max(1),
    }))
        .max(3),
    circuitBreakers: zod_1.z
        .array(exports.circuitBreakerInputSchema)
        .max(exports.M3B_LIMITS.maxBreakers, `BREAKER_MAX_COUNT_EXCEEDED: At most ${exports.M3B_LIMITS.maxBreakers} circuit breakers permitted`)
        .default([]),
    dnsFailover: dns_contract_1.dnsConfigSchema.nullable().default(null),
    autoscaleControllers: zod_1.z.array(exports.autoscaleInputSchema).max(8, "AUTOSCALE_MAX_COUNT_EXCEEDED").default([]),
    retryBudgets: zod_1.z
        .array(exports.retryBudgetInputSchema)
        .max(exports.M3C_LIMITS.maxBudgets, `RETRY_MAX_COUNT_EXCEEDED: At most ${exports.M3C_LIMITS.maxBudgets} retry budgets permitted`)
        .default([]),
})
    .superRefine((s, ctx) => {
    const fail = (message) => ctx.addIssue({ code: "custom", message });
    const unique = (a) => new Set(a).size === a.length;
    const nodes = new Map(s.nodes.map((n) => [n.id, n]));
    const opIds = s.workload.operations.map((o) => o.id);
    const regions = new Set(s.nodes.map((n) => n.region));
    const allGlobalIds = [
        ...s.nodes.map((n) => n.id),
        ...s.edges.map((e) => e.id),
        ...(s.outage ? [s.outage.id] : []),
        ...s.circuitBreakers.map((b) => b.id),
        ...s.retryBudgets.map((b) => b.id),
        ...s.autoscaleControllers.map((b) => b.id),
        ...(s.dnsFailover?.cohorts ?? []).map(c => c.id),
    ];
    if (!unique(allGlobalIds))
        fail("DUPLICATE_GLOBAL_ID: Unique global node/edge/outage/extension IDs required");
    if (s.nodes.filter((n) => n.type === "db").length !== 1)
        fail("Exactly one primary required");
    const pools = s.nodes.filter((n) => n.type === "connection_pool");
    if (pools.length > exports.M3A_LIMITS.maxPools)
        fail(`POOL_MAX_COUNT_EXCEEDED: At most ${exports.M3A_LIMITS.maxPools} connection pools permitted`);
    const profileKeys = new Map();
    for (const n of s.nodes) {
        if (n.type === "client")
            continue;
        const key = n.profileId + "@" + n.profileVersion;
        const value = JSON.stringify({ type: n.type, properties: n.properties });
        if (profileKeys.has(key) && profileKeys.get(key) !== value)
            fail("Conflicting immutable profile version");
        profileKeys.set(key, value);
        if (n.type === "replica" && nodes.get(n.primaryNodeId)?.type !== "db")
            fail("Replica needs a valid primary");
        if (n.type === "connection_pool" &&
            nodes.get(n.targetDbNodeId)?.type !== "db")
            fail("POOL_TARGET_MUST_BE_DB: connection_pool targetDbNodeId must reference the primary db");
        const p = n.properties;
        for (const k of [
            "serviceTime",
            "readServiceTime",
            "writeServiceTime",
        ]) {
            if (k in p) {
                const d = component_input_1.demand.parse(p[k]);
                if (d.kind === "constant" && d.valueMs <= 0)
                    fail("Processing demand must be positive");
            }
        }
    }
    const w = s.workload;
    if (!unique(w.origins.map((o) => o.id)) ||
        w.origins.reduce((a, o) => a + o.shareBps, 0) !== 10000)
        fail("Unique origin shares must total 10000");
    if (!unique(opIds) ||
        w.operations.reduce((a, o) => a + o.shareBps, 0) !== 10000)
        fail("Unique operation shares must total 10000");
    if (w.origins.length !== regions.size ||
        w.origins.some((o) => !regions.has(o.id)))
        fail("One client/share per active region required");
    for (const o of w.origins) {
        const c = nodes.get(o.clientNodeId);
        const entry = nodes.get(o.entryNodeId);
        if (c?.type !== "client" || c.region !== o.id)
            fail("Origin must reference its client");
        if (!entry || !["app", "lb", "gateway"].includes(entry.type))
            fail("Entry must be app/lb/gateway");
    }
    if (s.nodes.filter((n) => n.type === "client").length !== w.origins.length)
        fail("One client per origin required");
    for (const o of w.operations) {
        if (!o.idempotent && o.retry.maxAttempts > 1)
            fail("Retries require idempotency");
        if (o.retry.baseBackoffMs > o.retry.maxBackoffMs)
            fail("Backoff cap below base");
        if (o.deadlineMs > w.drainMs)
            fail("Drain must cover deadlines");
    }
    if (w.schedule[0].atMs !== 0 ||
        w.schedule.at(-1).atMs !== w.durationMs ||
        w.schedule.some((k, i) => i > 0 && k.atMs <= w.schedule[i - 1].atMs))
        fail("Ordered schedule must span measurement");
    const pairs = new Set();
    for (const e of s.edges) {
        const from = nodes.get(e.from);
        const to = nodes.get(e.to);
        const pair = e.from + ">" + e.to;
        if (!from ||
            !to ||
            from.type === "client" ||
            to.type === "client" ||
            e.from === e.to)
            fail("Invalid request edge");
        if (pairs.has(pair))
            fail("Duplicate edge");
        pairs.add(pair);
        if (!unique(e.operationIds) ||
            e.operationIds.some((o) => !opIds.includes(o)))
            fail("Unknown operation edge");
        if ((e.mode === "async") !== (to?.type === "queue"))
            fail("Only async edges may target a queue");
        if (from?.type === "queue" &&
            (to?.type !== "worker" ||
                e.mode !== "sync" ||
                e.dispatch !== "all" ||
                e.oneWayDelayMs !== 0))
            fail("Queue must have worker consumers");
        if (to?.type === "worker" && from?.type !== "queue")
            fail("Workers must consume a queue");
        if (to?.type === "replica" &&
            e.operationIds.some((oid) => w.operations.find((o) => o.id === oid)?.kind === "write"))
            fail("Replicas are read only");
        if (from &&
            ["db", "replica", "storage", "external"].includes(from.type))
            fail("Data/provider components must be leaves");
        if (e.dispatch === "all" && e.weight !== 1)
            fail("Fanout weight must be 1");
        if (e.oneWayDelayMs !== 0)
            fail("Regional edges must have zero local delay; use network matrix to avoid double counting");
        if (to?.type === "connection_pool") {
            if (e.mode !== "sync")
                fail("POOL_INCOMING_SYNC_ONLY: Edges targeting a connection_pool must use sync mode");
            if (from?.type === "connection_pool")
                fail("POOL_CHAINING_FORBIDDEN: connection_pool nodes cannot chain into another connection_pool");
        }
    }
    for (const n of s.nodes) {
        if (n.type === "worker" &&
            s.edges.filter((e) => e.to === n.id).length !== 1)
            fail("Worker must consume exactly one queue");
        if (n.type === "queue") {
            const consumers = s.edges.filter((e) => e.from === n.id);
            if (consumers.length !== 1)
                fail("Queue requires one explicitly scalable worker deployment");
            if (s.edges
                .filter((e) => e.to === n.id)
                .some((e) => e.operationIds.some((op) => !consumers[0]?.operationIds.includes(op))))
                fail("Consumer must support all queued operations");
        }
        if (n.type === "connection_pool") {
            const out = s.edges.filter((e) => e.from === n.id);
            if (out.length !== 1 ||
                out[0].to !== n.targetDbNodeId ||
                out[0].mode !== "sync" ||
                out[0].dispatch !== "all" ||
                out[0].weight !== 1) {
                fail("POOL_SINGLE_DB_EDGE_REQUIRED: connection_pool requires exactly one sync/all/weight=1 edge to targetDbNodeId");
            }
            else {
                const outOps = new Set(out[0].operationIds);
                const inc = s.edges.filter((e) => e.to === n.id);
                for (const ie of inc) {
                    if (ie.operationIds.some((op) => !outOps.has(op))) {
                        fail("POOL_EDGE_OPS_INCOMPLETE: connection_pool DB edge must cover all incoming edge operations");
                    }
                }
            }
        }
        for (const op of opIds) {
            const out = s.edges.filter((e) => e.from === n.id && e.operationIds.includes(op));
            if (out.length &&
                (out.some((e) => e.dispatch !== out[0].dispatch) ||
                    (out[0].dispatch === "weighted_one" &&
                        out.reduce((sum, e) => sum + e.weight, 0) !== 10000)))
                fail("Consistent per-operation dispatch required");
        }
    }
    const gray = new Set();
    const black = new Set();
    const visit = (nodeId) => {
        if (gray.has(nodeId))
            return false;
        if (black.has(nodeId))
            return true;
        gray.add(nodeId);
        for (const e of s.edges.filter((e) => e.from === nodeId))
            if (!visit(e.to))
                return false;
        gray.delete(nodeId);
        black.add(nodeId);
        return true;
    };
    if (s.nodes.some((n) => !visit(n.id)))
        fail("Request graph must be acyclic");
    const reached = new Set();
    const walk = (nodeId) => {
        if (reached.has(nodeId))
            return;
        reached.add(nodeId);
        s.edges.filter((e) => e.from === nodeId).forEach((e) => walk(e.to));
    };
    w.origins.forEach((o) => {
        reached.add(o.clientNodeId);
        walk(o.entryNodeId);
    });
    const entries = s.routing.flatMap((r) => [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds].map((entry) => ({
        entry,
        operation: r.operationId,
    })));
    entries.forEach((r) => walk(r.entry));
    for (const n of s.nodes)
        if (n.type === "replica" && reached.has(n.primaryNodeId))
            reached.add(n.id);
    if (s.nodes.some((n) => !reached.has(n.id)))
        fail("Unreachable component");
    const dataPath = (at, op, seen = new Set()) => {
        if (seen.has(at))
            return false;
        seen.add(at);
        const n = nodes.get(at);
        if (n?.type === "db" || n?.type === "replica")
            return true;
        return s.edges
            .filter((e) => e.from === at && e.mode === "sync" && e.operationIds.includes(op))
            .some((e) => dataPath(e.to, op, new Set(seen)));
    };
    for (const r of entries)
        if (!dataPath(r.entry, r.operation))
            fail("Every regional entry/operation needs a synchronous data path");
    const netPairs = s.network.map((n) => n.from + ">" + n.to);
    if (new Set(netPairs).size !== netPairs.length ||
        s.network.some((n) => !regions.has(n.from) || !regions.has(n.to)))
        fail("Unique active ordered network pairs required");
    for (const from of regions)
        for (const to of regions)
            if (!netPairs.includes(from + ">" + to))
                fail("Complete directed network matrix required, including local pairs");
    const routes = s.routing.map((r) => r.originRegion + ">" + r.operationId);
    if (new Set(routes).size !== routes.length)
        fail("Unique regional operation routes required");
    for (const origin of w.origins)
        for (const op of w.operations)
            if (!routes.includes(origin.id + ">" + op.id))
                fail("A route per origin and operation is required");
    const firstOp = [...w.operations].sort((a, b) => (a.id < b.id ? -1 : 1))[0]
        .id;
    for (const o of w.origins)
        if (o.entryNodeId !==
            s.routing.find((r) => r.originRegion === o.id && r.operationId === firstOp)?.primaryEntryNodeId)
            fail("Origin entry must match the canonical first operation primary route");
    for (const r of s.routing) {
        if (!regions.has(r.originRegion) ||
            !w.operations.some((o) => o.id === r.operationId))
            fail("Unknown route origin or operation");
        const candidates = [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds];
        if (new Set(candidates).size !== candidates.length)
            fail("Route candidates cannot repeat");
        for (const entry of candidates)
            if (!["app", "lb", "gateway"].includes(nodes.get(entry)?.type ?? ""))
                fail("Route entries must be app, LB or gateway");
    }
    if (new Set(s.regionalTargets.map((t) => t.region)).size !==
        s.regionalTargets.length ||
        s.regionalTargets.some((t) => !regions.has(t.region)))
        fail("Unknown or repeated regional target");
    if (s.outage) {
        const o = s.outage;
        if (o.startMs + o.durationMs > w.durationMs ||
            !regions.has(o.region))
            fail("Outage must fit the measurement window and active regions");
        if (new Set(o.affectedNodeIds).size !== o.affectedNodeIds.length)
            fail("Repeated affected node");
        for (const nid of o.affectedNodeIds) {
            const n = nodes.get(nid);
            if (n?.type === "connection_pool")
                fail("POOL_OUTAGE_TARGET_FORBIDDEN: connection_pool cannot be targeted by an application outage");
            if (!n ||
                n.region !== o.region ||
                !["app", "lb", "gateway", "cache", "worker"].includes(n.type))
                fail("Only application deployment nodes in the selected region may fail");
        }
    }
    if (s.circuitBreakers.length > exports.M3B_LIMITS.maxBreakers) {
        fail(`BREAKER_MAX_COUNT_EXCEEDED: At most ${exports.M3B_LIMITS.maxBreakers} circuit breakers permitted`);
    }
    const edgeMap = new Map(s.edges.map((e) => [e.id, e]));
    const coveredEdgeOps = new Set();
    for (const b of s.circuitBreakers) {
        const edge = edgeMap.get(b.scope.edgeId);
        if (!edge) {
            fail(`BREAKER_UNKNOWN_EDGE: Circuit breaker ${b.id} references unknown edge ${b.scope.edgeId}`);
            continue;
        }
        if (edge.mode !== "sync") {
            fail(`BREAKER_ASYNC_EDGE_FORBIDDEN: Circuit breaker ${b.id} cannot attach to async edge ${edge.id}`);
        }
        const fromNode = nodes.get(edge.from);
        const toNode = nodes.get(edge.to);
        if (fromNode?.type === "queue" && toNode?.type === "worker") {
            fail(`BREAKER_QUEUE_WORKER_FORBIDDEN: Circuit breaker ${b.id} cannot attach to queue->worker edge ${edge.id}`);
        }
        for (const opId of b.scope.operationIds) {
            if (!edge.operationIds.includes(opId)) {
                fail(`BREAKER_UNKNOWN_OPERATION: Circuit breaker ${b.id} operation ${opId} is not in edge ${edge.id}`);
            }
            const scopeKey = `${edge.id}>${opId}`;
            if (coveredEdgeOps.has(scopeKey)) {
                fail(`BREAKER_OVERLAPPING_SCOPE: Multiple circuit breakers cover edge ${edge.id} operation ${opId}`);
            }
            coveredEdgeOps.add(scopeKey);
        }
    }
    if (s.dnsFailover)
        for (const issue of (0, dns_contract_1.dnsTopologyIssues)(s.dnsFailover, [...regions]))
            fail(issue);
    const scaledTargets = new Set();
    for (const a of s.autoscaleControllers) {
        const n = nodes.get(a.targetNodeId);
        if (!n || !exports.AUTOSCALE_TARGETS.includes(n.type))
            fail("AUTOSCALE_TARGET_NOT_SCALABLE");
        if (scaledTargets.has(a.targetNodeId))
            fail("AUTOSCALE_DUPLICATE_TARGET");
        scaledTargets.add(a.targetNodeId);
        if (!n || n.type === "client" || a.minReplicas > a.maxReplicas || n.replicas < a.minReplicas || n.replicas > a.maxReplicas)
            fail("AUTOSCALE_REPLICA_BOUNDS");
    }
    if (s.retryBudgets.length > exports.M3C_LIMITS.maxBudgets) {
        fail(`RETRY_MAX_COUNT_EXCEEDED: At most ${exports.M3C_LIMITS.maxBudgets} retry budgets permitted`);
    }
    const seenRetryScopes = new Set();
    for (const rb of s.retryBudgets) {
        const scopeKey = getRetryBudgetScopeKey(rb.scope);
        if (seenRetryScopes.has(scopeKey)) {
            fail(`RETRY_DUPLICATE_SCOPE: Multiple retry budgets share scope ${scopeKey}`);
        }
        seenRetryScopes.add(scopeKey);
        if (rb.scope.kind === "region" && !regions.has(rb.scope.region)) {
            fail(`RETRY_INACTIVE_REGION: Retry budget ${rb.id} targets inactive region ${rb.scope.region}`);
        }
        if (rb.scope.kind === "operation" &&
            !opIds.includes(rb.scope.operationId)) {
            fail(`RETRY_UNKNOWN_OPERATION: Retry budget ${rb.id} targets unknown operation ${rb.scope.operationId}`);
        }
    }
});
function adaptRegionalScenarioV2(value) {
    if (value && typeof value === "object") {
        const raw = value;
        if (raw.schemaVersion === 2 &&
            raw.engineContract !== "region-lab-event-v2-draft") {
            throw new engine_1.FoundationError("INVALID_INPUT", "VERSION_CONTRACT_MISMATCH: schemaVersion 2 requires engineContract region-lab-event-v2-draft");
        }
        if (raw.schemaVersion === 1 &&
            raw.engineContract !== "region-lab-event-v1-draft") {
            throw new engine_1.FoundationError("INVALID_INPUT", "VERSION_CONTRACT_MISMATCH: schemaVersion 1 requires engineContract region-lab-event-v1-draft");
        }
    }
    const parsed = exports.draftScenarioV2Schema.safeParse(value);
    if (!parsed.success) {
        throw new engine_1.FoundationError("INVALID_INPUT", parsed.error.issues
            .slice(0, 8)
            .map((i) => i.message)
            .join("; "));
    }
    const s = parsed.data;
    if (s.runOptions.mode !== "baseline" && !s.outage) {
        throw new engine_1.FoundationError("INVALID_INPUT", "Outage/paired mode requires an outage");
    }
    const profileKeys = s.profiles.map((p) => p.id + "@" + p.version);
    if (new Set(profileKeys).size !== profileKeys.length ||
        new Set(s.regions).size !== s.regions.length) {
        throw new engine_1.FoundationError("INVALID_INPUT", "Duplicate region or profile version");
    }
    const active = new Set(s.graph.nodes.map((n) => n.region));
    if (active.size !== s.regions.length || s.regions.some((r) => !active.has(r))) {
        throw new engine_1.FoundationError("INVALID_INPUT", "Declared and used regions must agree");
    }
    for (const p of s.profiles) {
        if (p.component === "connection_pool") {
            const verified = exports.connectionPoolPropertiesSchema.safeParse(p.properties);
            if (!verified.success) {
                throw new engine_1.FoundationError("UNSUPPORTED_CAPABILITY", "Unsupported connection_pool profile " +
                    p.id +
                    ": " +
                    verified.error.issues.map((i) => i.message).join("; "));
            }
            p.properties = { ...verified.data };
            continue;
        }
        const probe = {
            id: "probe",
            type: p.component,
            region: "us-east",
            profileId: p.id,
            profileVersion: p.version,
            replicas: 1,
            properties: p.properties,
            ...(p.component === "replica" ? { primaryNodeId: "primary" } : {}),
        };
        const zeroDemand = [
            "serviceTime",
            "readServiceTime",
            "writeServiceTime",
        ].some((key) => {
            const d = p.properties[key];
            return (d !== null &&
                typeof d === "object" &&
                "kind" in d &&
                d.kind === "constant" &&
                "valueMs" in d &&
                d.valueMs === 0);
        });
        const verified = component_input_1.componentNodeSchema.safeParse(probe);
        if (zeroDemand || !verified.success) {
            throw new engine_1.FoundationError("UNSUPPORTED_CAPABILITY", "Unsupported typed profile: " + p.id);
        }
        if (verified.data.type !== "client") {
            p.properties = { ...verified.data.properties };
        }
    }
    const nodes = s.graph.nodes.map((n) => {
        if (n.type === "client") {
            return { id: n.id, type: n.type, region: n.region };
        }
        const p = s.profiles.find((pr) => pr.id === n.profileId && pr.version === n.profileVersion);
        if (!p) {
            throw new engine_1.FoundationError("INVALID_INPUT", (n.type === "connection_pool" ? "POOL_PROFILE_MISSING: " : "") +
                "Missing profile for " +
                n.id);
        }
        if (p.component !== n.type) {
            throw new engine_1.FoundationError("INVALID_INPUT", (n.type === "connection_pool"
                ? "POOL_PROFILE_COMPONENT_MISMATCH: "
                : "") +
                "Mismatched profile component for " +
                n.id);
        }
        return {
            id: n.id,
            type: n.type,
            region: n.region,
            profileId: n.profileId,
            profileVersion: n.profileVersion,
            replicas: n.replicas,
            properties: p.properties,
            ...(n.type === "replica" ? { primaryNodeId: n.primaryNodeId } : {}),
            ...(n.type === "connection_pool"
                ? { targetDbNodeId: n.targetDbNodeId }
                : {}),
        };
    });
    const firstOp = [...s.workload.operations].sort((a, b) => a.id < b.id ? -1 : 1)[0].id;
    const candidateInput = {
        regionalVersion: 2,
        seed: s.runOptions.seed,
        nodes,
        edges: s.graph.edges.map((e) => ({ ...e, oneWayDelayMs: 0 })),
        network: s.network,
        routing: s.routing,
        workload: {
            baselineRps: s.workload.baselineRps,
            arrival: s.workload.arrival,
            durationMs: s.workload.durationSeconds * 1000,
            warmupMs: s.workload.warmupSeconds * 1000,
            drainMs: s.workload.drainSeconds * 1000,
            schedule: s.workload.schedule.map((k) => ({
                atMs: k.atSeconds * 1000,
                multiplier: k.multiplier,
            })),
            operations: s.workload.operations.map(({ label: _label, ...o }) => o),
            origins: s.workload.regionalShares.map((o) => ({
                id: o.region,
                shareBps: o.shareBps,
                clientNodeId: s.graph.nodes.find((n) => n.type === "client" && n.region === o.region)?.id,
                entryNodeId: s.routing.find((r) => r.originRegion === o.region && r.operationId === firstOp)?.primaryEntryNodeId,
            })),
        },
        outage: s.outage
            ? {
                id: s.outage.id,
                scope: s.outage.scope,
                region: s.outage.region,
                affectedNodeIds: s.outage.affectedNodeIds,
                startMs: s.outage.startSeconds * 1000,
                durationMs: s.outage.durationSeconds * 1000,
                inFlightPolicy: s.outage.inFlightPolicy,
            }
            : null,
        targets: {
            p95Ms: s.targets.p95Ms,
            errorBudgetRatio: s.targets.errorBudgetRatio,
        },
        regionalTargets: s.targets.perRegion,
        circuitBreakers: (s.extensions?.circuitBreakers ?? []).map(({ label: _label, ...b }) => ({
            ...b,
            scope: { ...b.scope, operationIds: [...b.scope.operationIds] },
            countedFailures: [...b.countedFailures],
        })),
        dnsFailover: s.extensions?.dnsFailover ?? null,
        autoscaleControllers: (s.extensions?.autoscaleControllers ?? []).map(({ label: _label, ...a }) => a),
        retryBudgets: (s.extensions?.retryBudgets ?? []).map(({ label: _label, ...b }) => ({
            ...b,
            scope: { ...b.scope },
        })),
    };
    const valid = exports.regionalInputV2Schema.safeParse(candidateInput);
    if (!valid.success) {
        throw new engine_1.FoundationError("INVALID_INPUT", valid.error.issues
            .slice(0, 8)
            .map((i) => i.message)
            .join("; "));
    }
    return { scenario: s, input: valid.data };
}
function adaptVersionedRegionalScenario(value) {
    if (!value || typeof value !== "object") {
        throw new engine_1.FoundationError("INVALID_INPUT", "Scenario must be an object");
    }
    const raw = value;
    if (raw.schemaVersion === 1) {
        if (raw.engineContract !== "region-lab-event-v1-draft") {
            throw new engine_1.FoundationError("INVALID_INPUT", "VERSION_CONTRACT_MISMATCH: schemaVersion 1 requires engineContract region-lab-event-v1-draft");
        }
        return { schemaVersion: 1, ...(0, regional_scenario_1.adaptRegionalScenario)(value) };
    }
    if (raw.schemaVersion === 2) {
        return { schemaVersion: 2, ...adaptRegionalScenarioV2(value) };
    }
    throw new engine_1.FoundationError("INVALID_INPUT", "Unsupported schemaVersion; expected 1 or 2");
}
function normalizeNodesForAdmissionV2(graphNodes, profiles) {
    const byKey = new Map(profiles.map((p) => [`${p.id}@${p.version}`, p]));
    return graphNodes.map((n) => {
        const idVal = String(n.id ?? "");
        const typeVal = String(n.type ?? "");
        if (typeVal === "queue") {
            if (Object.hasOwn(n, "maxDeliveryAttempts")) {
                throw new engine_1.FoundationError("INVALID_INPUT", "LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN: queue node must not carry top-level maxDeliveryAttempts");
            }
            const p = byKey.get(`${String(n.profileId)}@${String(n.profileVersion)}`);
            if (!p) {
                throw new engine_1.FoundationError("INVALID_INPUT", `QUEUE_PROFILE_MISSING: Missing profile for queue ${idVal}`);
            }
            if (p.component !== "queue") {
                throw new engine_1.FoundationError("INVALID_INPUT", `QUEUE_PROFILE_COMPONENT_MISMATCH: Profile ${p.id}@${p.version} is ${p.component}, expected queue`);
            }
            const rawAttempts = p.properties?.maxDeliveryAttempts;
            const attempts = rawAttempts === undefined ? 1 : rawAttempts;
            if (typeof attempts !== "number" ||
                !Number.isSafeInteger(attempts) ||
                attempts < 1 ||
                attempts > 3) {
                throw new engine_1.FoundationError("INVALID_INPUT", `INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS: queue ${idVal} maxDeliveryAttempts must be integer 1..3`);
            }
            return {
                id: idVal,
                type: "queue",
                properties: { ...p.properties, maxDeliveryAttempts: attempts },
            };
        }
        if (typeVal === "connection_pool") {
            const p = byKey.get(`${String(n.profileId)}@${String(n.profileVersion)}`);
            if (!p) {
                throw new engine_1.FoundationError("INVALID_INPUT", `POOL_PROFILE_MISSING: Missing profile for connection_pool ${idVal}`);
            }
            if (p.component !== "connection_pool") {
                throw new engine_1.FoundationError("INVALID_INPUT", `POOL_PROFILE_COMPONENT_MISMATCH: Profile ${p.id}@${p.version} is ${p.component}, expected connection_pool`);
            }
            return {
                id: idVal,
                type: "connection_pool",
                targetDbNodeId: String(n.targetDbNodeId ?? ""),
                properties: { ...p.properties },
            };
        }
        return { id: idVal, type: typeVal };
    });
}
function computeMaxPoolVisits(nodes, edges, entryIds) {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const memo = new Map();
    const visits = (nodeId) => {
        if (memo.has(nodeId))
            return memo.get(nodeId);
        const n = nodeMap.get(nodeId);
        if (!n)
            return 0;
        let v = (n.type === "connection_pool" ? 1 : 0) +
            edges
                .filter((e) => e.from === nodeId)
                .reduce((sum, e) => sum + visits(e.to), 0);
        if (n.type === "queue") {
            if (Object.hasOwn(n, "maxDeliveryAttempts")) {
                throw new engine_1.FoundationError("INVALID_INPUT", "LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN: queue node must use properties.maxDeliveryAttempts");
            }
            const raw = n.properties?.maxDeliveryAttempts;
            const attempts = raw === undefined ? 1 : raw;
            if (typeof attempts !== "number" ||
                !Number.isSafeInteger(attempts) ||
                attempts < 1 ||
                attempts > 3) {
                throw new engine_1.FoundationError("INVALID_INPUT", `INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS: queue ${nodeId} maxDeliveryAttempts must be integer 1..3`);
            }
            v *= attempts;
        }
        memo.set(nodeId, v);
        return v;
    };
    return Math.max(0, ...entryIds.map(visits));
}
function estimateRegionalEventsV2(input, runOptions) {
    const entryIds = input.routing.flatMap((r) => [
        r.primaryEntryNodeId,
        ...r.fallbackEntryNodeIds,
    ]);
    const nodeMap = new Map(input.nodes.map((n) => [n.id, n]));
    const visitMemo = new Map();
    const visitsV1 = (nodeId) => {
        if (visitMemo.has(nodeId))
            return visitMemo.get(nodeId);
        const n = nodeMap.get(nodeId);
        let count = 1 +
            input.edges
                .filter((e) => e.from === nodeId)
                .reduce((sum, e) => sum + visitsV1(e.to), 0);
        if (n.type === "queue")
            count *= n.properties.maxDeliveryAttempts;
        if (n.type === "db")
            count += input.nodes.filter((x) => x.type === "replica").length;
        visitMemo.set(nodeId, count);
        return count;
    };
    const mass = new arrivals_1.ArrivalSchedule(input.workload).totalMass;
    const roots = mass === 0
        ? 0
        : input.workload.arrival === "constant_rate"
            ? Math.floor(mass + 0.5)
            : Math.ceil(mass + 10 * Math.sqrt(mass) + 32);
    const maxAttempts = Math.max(...input.workload.operations.map((o) => o.retry.maxAttempts));
    const maxEntryVisitsV1 = Math.max(...entryIds.map(visitsV1));
    const estimatedEventsV1SingleSide = 100 + roots * (5 + 12 * maxAttempts * maxEntryVisitsV1);
    const pools = input.nodes.filter((n) => n.type === "connection_pool");
    const maxPoolVisitsPerAttempt = pools.length === 0
        ? 0
        : computeMaxPoolVisits(input.nodes, input.edges, entryIds);
    const totalPoolCallsPerSide = roots * maxAttempts * maxPoolVisitsPerAttempt;
    const end = input.workload.warmupMs + input.workload.durationMs;
    const stop = end + input.workload.drainMs;
    let poolEventsPerSide = 0;
    if (pools.length > 0) {
        poolEventsPerSide += totalPoolCallsPerSide;
        for (const p of pools) {
            const { maxConnections, initialReadyConnections, idleEvictionMs } = p.properties;
            if (idleEvictionMs === null) {
                poolEventsPerSide += Math.min(totalPoolCallsPerSide, Math.max(0, maxConnections - initialReadyConnections));
            }
            else {
                const cycles = Math.ceil(end / idleEvictionMs);
                const setupBound = Math.min(totalPoolCallsPerSide, maxConnections * (1 + cycles));
                const evictBound = Math.min(totalPoolCallsPerSide + initialReadyConnections, maxConnections * cycles);
                poolEventsPerSide += setupBound + evictBound;
            }
        }
    }
    let breakerEventsPerSide = 0;
    for (const b of input.circuitBreakers) {
        if (!b.enabled)
            continue;
        breakerEventsPerSide += Math.ceil(stop / b.openDurationMs);
    }
    let autoscaleEventsPerSide = 0;
    for (const a of input.autoscaleControllers) {
        if (!a.enabled)
            continue;
        const ticks = Math.max(0, Math.ceil(end / a.evaluationIntervalMs) - 1);
        const upTicks = Math.min(ticks, 1 + Math.floor(end / Math.max(a.evaluationIntervalMs, a.scaleUpStabilizationMs)));
        const downTicks = Math.min(ticks, 1 + Math.floor(end / Math.max(a.evaluationIntervalMs, a.scaleDownStabilizationMs)));
        autoscaleEventsPerSide += ticks + upTicks * a.scaleUpStepMax + downTicks * a.scaleDownStepMax;
    }
    const dns = input.dnsFailover;
    const dnsEventsPerSide = dns?.enabled ? Math.ceil(end / dns.authoritativeHealthCheckMs) + dns.cohorts.reduce((n, c) => n + input.workload.operations.length * (1 + Math.ceil(stop / Math.max(c.ttlClampMinMs, Math.min(c.ttlClampMaxMs, dns.answerTtlMs)))), 0) : 0;
    const sideCount = runOptions.repetitions * (runOptions.mode === "paired" ? 2 : 1);
    const estimatedEvents = (estimatedEventsV1SingleSide + poolEventsPerSide + breakerEventsPerSide + autoscaleEventsPerSide + dnsEventsPerSide) *
        sideCount;
    return {
        estimatedEvents,
        estimatedEventsV1SingleSide,
        poolEventsPerSide,
        breakerEventsPerSide,
        autoscaleEventsPerSide,
        dnsEventsPerSide,
        maxPoolVisitsPerAttempt,
        totalPoolCallsPerSide,
    };
}
function canonicalV2(input) {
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
    input.circuitBreakers.sort(order);
    input.circuitBreakers.forEach((b) => {
        b.scope.operationIds.sort();
        b.countedFailures.sort();
    });
    input.dnsFailover?.cohorts.sort(order);
    input.autoscaleControllers.sort(order);
    input.retryBudgets.sort(order);
}
function stripVisualMetadataV2(scenario) {
    const manifest = structuredClone(scenario);
    delete manifest.editorLayout;
    manifest.regions.sort();
    manifest.profiles.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version);
    manifest.graph.nodes.sort((a, b) => (a.id < b.id ? -1 : 1));
    manifest.graph.edges.sort((a, b) => (a.id < b.id ? -1 : 1));
    manifest.graph.edges.forEach((e) => e.operationIds.sort());
    manifest.workload.operations.sort((a, b) => (a.id < b.id ? -1 : 1));
    manifest.workload.regionalShares.sort((a, b) => a.region < b.region ? -1 : 1);
    manifest.network.sort((a, b) => a.from + ">" + a.to < b.from + ">" + b.to ? -1 : 1);
    manifest.routing.sort((a, b) => a.originRegion + ">" + a.operationId < b.originRegion + ">" + b.operationId
        ? -1
        : 1);
    manifest.targets.perRegion.sort((a, b) => (a.region < b.region ? -1 : 1));
    manifest.outage?.affectedNodeIds.sort();
    let normalizedExtensions;
    if (manifest.extensions) {
        const ext = { ...manifest.extensions };
        if (manifest.extensions.dnsFailover)
            ext.dnsFailover = { ...manifest.extensions.dnsFailover, cohorts: [...manifest.extensions.dnsFailover.cohorts].sort((a, b) => a.id < b.id ? -1 : 1) };
        if (manifest.extensions.circuitBreakers) {
            ext.circuitBreakers = [...manifest.extensions.circuitBreakers]
                .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
                .map(({ label: _l, ...b }) => ({
                ...b,
                scope: {
                    ...b.scope,
                    operationIds: [...b.scope.operationIds].sort(),
                },
                countedFailures: [...b.countedFailures].sort(),
            }));
        }
        if (manifest.extensions.autoscaleControllers) {
            ext.autoscaleControllers = [...manifest.extensions.autoscaleControllers].sort((a, b) => a.id < b.id ? -1 : 1).map(({ label: _label, ...a }) => a);
        }
        if (manifest.extensions.retryBudgets) {
            ext.retryBudgets = [...manifest.extensions.retryBudgets]
                .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
                .map(({ label: _l, ...b }) => ({
                ...b,
                scope: { ...b.scope },
            }));
        }
        normalizedExtensions = ext;
    }
    return {
        ...manifest,
        ...(normalizedExtensions ? { extensions: normalizedExtensions } : {}),
        profiles: manifest.profiles.map(({ label: _l, ...p }) => p),
        graph: {
            nodes: manifest.graph.nodes.map(({ label: _l, x: _x, y: _y, ...n }) => n),
            edges: manifest.graph.edges,
        },
        network: manifest.network.map(({ provenance: _p, ...l }) => l),
        workload: {
            ...manifest.workload,
            operations: manifest.workload.operations.map(({ label: _l, ...o }) => o),
        },
    };
}
exports._V1_COMPONENT_BASE_REF = component_input_1.componentInputBase;
