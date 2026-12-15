"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.regionalInputSchema = void 0;
const zod_1 = require("zod");
const component_input_1 = require("./component-input");
const region = zod_1.z.enum(["us-east", "eu-west", "ap-south"]);
const id = zod_1.z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
    .refine((v) => !["constructor", "prototype", "__proto__"].includes(v));
const ms = zod_1.z.number().int().min(0).max(60000);
exports.regionalInputSchema = component_input_1.componentInputBase
    .omit({ componentVersion: true })
    .extend({
    regionalVersion: zod_1.z.literal(1),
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
})
    .superRefine((s, ctx) => {
    const fail = (message) => ctx.addIssue({ code: "custom", message });
    const entries = s.routing.flatMap((r) => [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds].map((entry) => ({
        entry,
        operation: r.operationId,
    })));
    (0, component_input_1.componentSemantics)({ ...s, componentVersion: 1 }, ctx, entries);
    const regions = new Set(s.nodes.map((n) => n.region)), nodes = new Map(s.nodes.map((n) => [n.id, n]));
    if (s.workload.origins.length !== regions.size ||
        s.workload.origins.some((o) => !regions.has(o.id)))
        fail("One client/share per active region required");
    const pairs = s.network.map((n) => n.from + ">" + n.to);
    if (new Set(pairs).size !== pairs.length ||
        s.network.some((n) => !regions.has(n.from) || !regions.has(n.to)))
        fail("Unique active ordered network pairs required");
    for (const from of regions)
        for (const to of regions)
            if (!pairs.includes(from + ">" + to))
                fail("Complete directed network matrix required, including local pairs");
    if (s.edges.some((e) => e.oneWayDelayMs !== 0))
        fail("Regional edges must have zero local delay; use network matrix to avoid double counting");
    const routes = s.routing.map((r) => r.originRegion + ">" + r.operationId);
    if (new Set(routes).size !== routes.length)
        fail("Unique regional operation routes required");
    for (const origin of s.workload.origins)
        for (const op of s.workload.operations)
            if (!routes.includes(origin.id + ">" + op.id))
                fail("A route per origin and operation is required");
    for (const o of s.workload.origins)
        if (o.entryNodeId !==
            s.routing.find((r) => r.originRegion === o.id &&
                r.operationId ===
                    [...s.workload.operations].sort((a, b) => a.id < b.id ? -1 : 1)[0].id)?.primaryEntryNodeId)
            fail("Origin entry must match the canonical first operation primary route");
    for (const r of s.routing) {
        if (!regions.has(r.originRegion) ||
            !s.workload.operations.some((o) => o.id === r.operationId))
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
        if (o.startMs + o.durationMs > s.workload.durationMs ||
            !regions.has(o.region))
            fail("Outage must fit the measurement window and active regions");
        if (new Set(o.affectedNodeIds).size !== o.affectedNodeIds.length)
            fail("Repeated affected node");
        for (const id of o.affectedNodeIds) {
            const n = nodes.get(id);
            if (!n ||
                n.region !== o.region ||
                !["app", "lb", "gateway", "cache", "worker"].includes(n.type))
                fail("Only application deployment nodes in the selected region may fail");
        }
    }
});
