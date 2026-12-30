"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.profiles = exports.REGISTRY_DIGEST = exports.hash = exports.REGION_POLICY = void 0;
exports.canonical = canonical;
exports.codeDigest = codeDigest;
exports.resolveScenario = resolveScenario;
exports.frozenSnapshot = frozenSnapshot;
exports.cursor = cursor;
exports.parseCursor = parseCursor;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const regional_engine_1 = require("./engine/regional-engine");
const scenario_v2_1 = require("./engine/v2/scenario-v2");
const regional_engine_v2_1 = require("./engine/v2/regional-engine-v2");
const arrivals_1 = require("./engine/arrivals");
const engine_1 = require("./engine/engine");
const errors_1 = require("../../common/errors");
const zod_1 = require("zod");
exports.REGION_POLICY = Object.freeze({
    maxInputBytes: 90 * 1024,
    maxExperiments: 100,
    maxVersions: 1000,
    maxRuns: 100,
    ownerQueued: 2,
    globalQueued: 64,
    wallMs: 45000,
    rssBytes: 256 * 1024 * 1024,
    leaseMs: 60000,
    pollMs: 250,
});
function canonical(value) {
    if (Array.isArray(value))
        return value.map(canonical);
    if (value && typeof value === "object")
        return Object.fromEntries(Object.keys(value)
            .sort()
            .map((k) => [k, canonical(value[k])]));
    return value;
}
const hash = (value) => (0, node_crypto_1.createHash)("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
exports.hash = hash;
const service = {
    serviceTime: { kind: "constant", valueMs: 10 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
};
const rw = {
    readServiceTime: { kind: "constant", valueMs: 3 },
    writeServiceTime: { kind: "constant", valueMs: 7 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
};
const definitions = {
    app: service,
    lb: { ...service, serviceTime: { kind: "constant", valueMs: 1 } },
    gateway: { ...service, rateLimitRps: 1000, rateLimitBurstRequests: 1000 },
    cdn: { ...service, hitRatio: 0.8, hitTime: { kind: "constant", valueMs: 2 } },
    cache: {
        ...service,
        hitRatio: 0.8,
        hitTime: { kind: "constant", valueMs: 1 },
    },
    db: rw,
    replica: {
        ...service,
        replicationApplyTime: { kind: "constant", valueMs: 4 },
    },
    queue: {
        maxDepthJobs: 100,
        ackTime: { kind: "constant", valueMs: 2 },
        overflowPolicy: "reject_new",
        maxDeliveryAttempts: 3,
        redeliveryDelayMs: 100,
    },
    worker: { ...service, waitingCapacity: 0 },
    storage: { ...rw, aggregateBandwidthMbps: 100 },
    external: { ...service, rateLimitRps: 100, rateLimitBurstRequests: 100 },
};
const registry = [
    ...Object.entries(definitions).map(([component, properties]) => ({
        id: "sf_region_" + component,
        version: 1,
        label: "Region Lab " + component + " reference",
        origin: "reference",
        provenance: "StressForge explicit engineering assumption v1; uncalibrated, not a hardware benchmark",
        component,
        properties,
    })),
    {
        id: "sf_region_connection_pool",
        version: 1,
        label: "Region Lab connection_pool reference",
        origin: "reference",
        provenance: "StressForge explicit engineering assumption v2; uncalibrated, not a hardware benchmark",
        component: "connection_pool",
        properties: scenario_v2_1.DEFAULT_CONNECTION_POOL_PROPERTIES,
    },
];
exports.REGISTRY_DIGEST = (0, exports.hash)(registry);
const profiles = () => structuredClone(registry);
exports.profiles = profiles;
function codeDigest(schemaVersion = 1) {
    const extension = __filename.endsWith(".ts") ? "ts" : "js";
    const files = [
        "input",
        "heap",
        "arrivals",
        "random",
        "engine",
        "component-input",
        "component-engine",
        "component-resources",
        "regional-input",
        "regional-runtime",
        "regional-engine",
        "regional-scenario",
        "../results/result-codec",
    ];
    if (schemaVersion === 2) {
        files.push("v2/scenario-v2", "v2/connection-pool", "v2/circuit-breaker", "v2/retry-budget", "v2/autoscale-controller", "v2/dns-contract", "v2/dns-failover", "v2/regional-engine-v2");
    }
    return (0, exports.hash)(files.map((name) => [
        name,
        (0, node_crypto_1.createHash)("sha256")
            .update((0, node_fs_1.readFileSync)((0, node_path_1.resolve)(__dirname, "engine", name + "." + extension)))
            .digest("hex"),
    ]));
}
function resolveScenario(raw) {
    try {
        if (Buffer.byteLength(JSON.stringify(raw)) > exports.REGION_POLICY.maxInputBytes)
            throw new Error("large");
    }
    catch {
        throw new errors_1.AppException("VALIDATION_FAILED", "Region Lab input exceeds the bounded JSON allowance");
    }
    let adapted;
    try {
        adapted = (0, scenario_v2_1.adaptVersionedRegionalScenario)(raw);
    }
    catch (error) {
        if (error instanceof engine_1.FoundationError &&
            error.code === "UNSUPPORTED_CAPABILITY" &&
            error.message.includes("EXTENSION_NOT_IMPLEMENTED")) {
            throw new errors_1.AppException("VALIDATION_FAILED", error.message, {
                reason: "EXTENSION_NOT_IMPLEMENTED",
            });
        }
        throw new errors_1.AppException("VALIDATION_FAILED", "Invalid or unsupported Region Lab scenario", { reason: "REGION_SCENARIO_INVALID" });
    }
    for (const p of adapted.scenario.profiles)
        if (p.origin !== "custom") {
            const trusted = registry.find((r) => r.id === p.id && r.version === p.version);
            if (!trusted || (0, exports.hash)(trusted) !== (0, exports.hash)(p))
                throw new errors_1.AppException("VALIDATION_FAILED", "Unknown or modified operator profile", { reason: "REGION_PROFILE_UNTRUSTED", profileId: p.id });
        }
    if (adapted.schemaVersion === 2) {
        const { scenario, input } = adapted;
        const est = (0, scenario_v2_1.estimateRegionalEventsV2)(input, scenario.runOptions);
        if (est.estimatedEvents > engine_1.FOUNDATION_LIMITS.maxEvents) {
            throw new errors_1.AppException("VALIDATION_FAILED", "Region Lab expanded work exceeds admission limits", { reason: "REGION_ADMISSION_LIMIT" });
        }
        (0, scenario_v2_1.canonicalV2)(input);
        const numerical = {
            ...input,
            network: input.network.map(({ provenance: _p, ...n }) => n),
            runOptions: scenario.runOptions,
            engineVersion: regional_engine_v2_1.REGIONAL_ENGINE_V2_VERSION,
            budgets: engine_1.FOUNDATION_LIMITS,
        };
        return {
            scenario: structuredClone(scenario),
            inputHash: (0, exports.hash)(numerical),
            estimatedEvents: est.estimatedEvents,
        };
    }
    const { scenario, input } = adapted;
    const memo = new Map();
    const visits = (id) => {
        if (memo.has(id))
            return memo.get(id);
        const n = input.nodes.find((n) => n.id === id);
        let v = 1 +
            input.edges
                .filter((e) => e.from === id)
                .reduce((sum, e) => sum + visits(e.to), 0);
        if (n.type === "queue")
            v *= n.properties.maxDeliveryAttempts;
        if (n.type === "db")
            v += input.nodes.filter((n) => n.type === "replica").length;
        memo.set(id, v);
        return v;
    };
    const mass = new arrivals_1.ArrivalSchedule(input.workload).totalMass;
    const roots = mass === 0
        ? 0
        : input.workload.arrival === "constant_rate"
            ? Math.floor(mass + 0.5)
            : Math.ceil(mass + 10 * Math.sqrt(mass) + 32);
    const estimatedEvents = (100 +
        roots *
            (5 +
                12 *
                    Math.max(...input.workload.operations.map((o) => o.retry.maxAttempts)) *
                    Math.max(...input.routing
                        .flatMap((r) => [
                        r.primaryEntryNodeId,
                        ...r.fallbackEntryNodeIds,
                    ])
                        .map(visits)))) *
        scenario.runOptions.repetitions *
        (scenario.runOptions.mode === "paired" ? 2 : 1);
    if (estimatedEvents > engine_1.FOUNDATION_LIMITS.maxEvents)
        throw new errors_1.AppException("VALIDATION_FAILED", "Region Lab expanded work exceeds admission limits", { reason: "REGION_ADMISSION_LIMIT" });
    (0, regional_engine_1.canonical)(input);
    const numerical = {
        ...input,
        network: input.network.map(({ provenance: _p, ...n }) => n),
        runOptions: scenario.runOptions,
        engineVersion: regional_engine_1.REGIONAL_ENGINE_VERSION,
        budgets: engine_1.FOUNDATION_LIMITS,
    };
    return {
        scenario: structuredClone(scenario),
        inputHash: (0, exports.hash)(numerical),
        estimatedEvents,
    };
}
function frozenSnapshot(raw) {
    const resolved = resolveScenario(raw);
    const schemaVersion = resolved.scenario.schemaVersion === 2 ? 2 : 1;
    const engineDigest = codeDigest(schemaVersion);
    const engineVersion = schemaVersion === 2 ? regional_engine_v2_1.REGIONAL_ENGINE_V2_VERSION : regional_engine_1.REGIONAL_ENGINE_VERSION;
    return {
        ...resolved,
        inputHash: (0, exports.hash)({ numerical: resolved.inputHash, engineDigest }),
        engineVersion,
        engineDigest,
        registryDigest: exports.REGISTRY_DIGEST,
        budgets: { ...engine_1.FOUNDATION_LIMITS },
    };
}
function cursor(owner, scope, row) {
    return Buffer.from(JSON.stringify({
        owner,
        scope,
        at: row.cursor_at ?? row.created_at.toISOString(),
        id: row.id,
    })).toString("base64url");
}
function parseCursor(value, owner, scope) {
    if (value === undefined)
        return null;
    try {
        if (typeof value !== "string" || value.length > 512)
            throw Error();
        const p = zod_1.z
            .strictObject({
            owner: zod_1.z.uuid(),
            scope: zod_1.z.string(),
            at: zod_1.z.iso.datetime(),
            id: zod_1.z.uuid(),
        })
            .parse(JSON.parse(Buffer.from(value, "base64url").toString()));
        if (p.owner !== owner || p.scope !== scope)
            throw Error();
        return p;
    }
    catch {
        throw new errors_1.AppException("VALIDATION_FAILED", "Invalid owner-scoped cursor");
    }
}
