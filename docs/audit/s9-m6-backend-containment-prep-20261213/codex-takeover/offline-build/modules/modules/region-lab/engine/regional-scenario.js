"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.draftScenarioSchema = void 0;
exports.adaptRegionalScenario = adaptRegionalScenario;
exports.simulateRegionLabScenario = simulateRegionLabScenario;
const zod_1 = require("zod");
const node_crypto_1 = require("node:crypto");
const component_input_1 = require("./component-input");
const regional_input_1 = require("./regional-input");
const regional_engine_1 = require("./regional-engine");
const engine_1 = require("./engine");
const id = zod_1.z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
    .refine((v) => !["constructor", "prototype", "__proto__"].includes(v));
const region = zod_1.z.enum(["us-east", "eu-west", "ap-south"]);
const int = (min, max) => zod_1.z.number().int().min(min).max(max);
const geometry = {
    id,
    label: zod_1.z.string().trim().min(1).max(80),
    x: zod_1.z.number().min(-100000).max(100000),
    y: zod_1.z.number().min(-100000).max(100000),
    region,
};
const profiled = {
    ...geometry,
    profileId: id,
    profileVersion: int(1, 1000000),
    replicas: int(1, 200),
};
const graphNode = zod_1.z.discriminatedUnion("type", [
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
]);
const op = regional_input_1.regionalInputSchema.shape.workload.shape.operations.element.extend({
    label: zod_1.z.string().trim().min(1).max(80),
});
exports.draftScenarioSchema = zod_1.z.strictObject({
    schemaVersion: zod_1.z.literal(1),
    engineContract: zod_1.z.literal("region-lab-event-v1-draft"),
    regions: zod_1.z.array(region).min(1).max(3),
    profiles: zod_1.z
        .array(zod_1.z.strictObject({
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
        ]),
        properties: zod_1.z.record(zod_1.z.string(), zod_1.z.unknown()),
    }))
        .min(1)
        .max(36),
    graph: zod_1.z.strictObject({
        nodes: zod_1.z.array(graphNode).min(2).max(36),
        edges: zod_1.z
            .array(zod_1.z.strictObject({
            id,
            from: id,
            to: id,
            operationIds: zod_1.z.array(id).min(1).max(8),
            mode: zod_1.z.enum(["sync", "async"]),
            dispatch: zod_1.z.enum(["all", "weighted_one"]),
            weight: int(1, 10000),
        }))
            .max(120),
    }),
    network: regional_input_1.regionalInputSchema.shape.network,
    routing: regional_input_1.regionalInputSchema.shape.routing,
    workload: zod_1.z.strictObject({
        baselineRps: zod_1.z.number().min(0).max(20000),
        arrival: zod_1.z.enum(["constant_rate", "poisson"]),
        durationSeconds: int(10, 3600),
        warmupSeconds: int(0, 120),
        drainSeconds: int(1, 60),
        regionalShares: zod_1.z
            .array(zod_1.z.strictObject({ region, shareBps: int(0, 10000) }))
            .min(1)
            .max(3),
        operations: zod_1.z.array(op).min(1).max(8),
        schedule: zod_1.z
            .array(zod_1.z.strictObject({
            atSeconds: int(0, 3600),
            multiplier: zod_1.z.number().min(0).max(10),
        }))
            .min(2)
            .max(32),
    }),
    outage: zod_1.z
        .strictObject({
        id,
        scope: zod_1.z.literal("application_deployment"),
        region,
        affectedNodeIds: zod_1.z.array(id).min(1).max(12),
        startSeconds: int(0, 3600),
        durationSeconds: int(1, 3600),
        inFlightPolicy: zod_1.z.literal("abort_at_failed_node"),
    })
        .nullable(),
    targets: zod_1.z.strictObject({
        p95Ms: zod_1.z.number().min(1).max(60000),
        errorBudgetRatio: zod_1.z.number().min(0).max(1),
        perRegion: regional_input_1.regionalInputSchema.shape.regionalTargets,
    }),
    runOptions: zod_1.z.strictObject({
        mode: zod_1.z.enum(["baseline", "outage", "paired"]),
        seed: int(0, 4294967295),
        repetitions: int(1, 5),
    }),
});
function adaptRegionalScenario(value) {
    const parsed = exports.draftScenarioSchema.safeParse(value);
    if (!parsed.success)
        throw new engine_1.FoundationError("INVALID_INPUT", parsed.error.issues
            .slice(0, 8)
            .map((i) => i.message)
            .join("; "));
    if (parsed.data.runOptions.mode !== "baseline" && !parsed.data.outage)
        throw new engine_1.FoundationError("INVALID_INPUT", "Outage/paired mode requires an outage");
    const s = parsed.data, profileKeys = s.profiles.map((p) => p.id + "@" + p.version);
    if (new Set(profileKeys).size !== profileKeys.length ||
        new Set(s.regions).size !== s.regions.length)
        throw new engine_1.FoundationError("INVALID_INPUT", "Duplicate region or profile version");
    const active = new Set(s.graph.nodes.map((n) => n.region));
    if (active.size !== s.regions.length || s.regions.some((r) => !active.has(r)))
        throw new engine_1.FoundationError("INVALID_INPUT", "Declared and used regions must agree");
    for (const p of s.profiles) {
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
        if (zeroDemand || !verified.success)
            throw new engine_1.FoundationError("UNSUPPORTED_CAPABILITY", "Unsupported typed profile: " + p.id);
        if (verified.data.type !== "client")
            p.properties = { ...verified.data.properties };
    }
    const nodes = s.graph.nodes.map((n) => {
        if (n.type === "client")
            return { id: n.id, type: n.type, region: n.region };
        const p = s.profiles.find((p) => p.id === n.profileId && p.version === n.profileVersion);
        if (!p || p.component !== n.type)
            throw new engine_1.FoundationError("INVALID_INPUT", "Missing or mismatched profile for " + n.id);
        return {
            id: n.id,
            type: n.type,
            region: n.region,
            profileId: n.profileId,
            profileVersion: n.profileVersion,
            replicas: n.replicas,
            properties: p.properties,
            ...(n.type === "replica" ? { primaryNodeId: n.primaryNodeId } : {}),
        };
    });
    const first = [...s.workload.operations].sort((a, b) => a.id < b.id ? -1 : 1)[0].id;
    const input = {
        regionalVersion: 1,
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
                entryNodeId: s.routing.find((r) => r.originRegion === o.region && r.operationId === first)?.primaryEntryNodeId,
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
    };
    const valid = regional_input_1.regionalInputSchema.safeParse(input);
    if (!valid.success)
        throw new engine_1.FoundationError("INVALID_INPUT", valid.error.issues
            .slice(0, 8)
            .map((i) => i.message)
            .join("; "));
    return { scenario: s, input: valid.data };
}
function simulateRegionLabScenario(value, options = {}) {
    const { scenario, input } = adaptRegionalScenario(value);
    const result = (0, regional_engine_1.simulateRegionalExperiment)(input, scenario.runOptions.mode, scenario.runOptions.repetitions, options);
    const manifest = structuredClone(scenario);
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
    const output = {
        ...result,
        scenarioHash: (0, node_crypto_1.createHash)("sha256")
            .update(JSON.stringify(manifest))
            .digest("hex"),
        provenance: manifest.profiles.map((p) => ({
            id: p.id,
            version: p.version,
            origin: p.origin,
            provenance: p.provenance,
        })),
    };
    if (Buffer.byteLength(JSON.stringify(output)) >
        (options.limits?.maxResultBytes ?? engine_1.FOUNDATION_LIMITS.maxResultBytes))
        throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Scenario result exceeds aggregate limit");
    return output;
}
