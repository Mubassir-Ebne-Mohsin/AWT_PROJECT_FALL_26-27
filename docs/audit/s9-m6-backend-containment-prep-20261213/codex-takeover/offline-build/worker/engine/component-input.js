"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.componentInputSchema = exports.componentInputBase = exports.componentNodeSchema = exports.demand = void 0;
exports.componentSemantics = componentSemantics;
const zod_1 = require("zod");
const input_1 = require("./input");
const id = zod_1.z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
    .refine((v) => !["constructor", "prototype", "__proto__"].includes(v));
const int = (min, max) => zod_1.z.number().int().min(min).max(max);
const num = (min, max) => zod_1.z.number().min(min).max(max);
exports.demand = zod_1.z.discriminatedUnion("kind", [
    zod_1.z.strictObject({ kind: zod_1.z.literal("constant"), valueMs: num(0, 60000) }),
    zod_1.z.strictObject({ kind: zod_1.z.literal("exponential"), meanMs: num(0.001, 60000) }),
    zod_1.z.strictObject({
        kind: zod_1.z.literal("lognormal"),
        meanMs: num(0.001, 60000),
        coefficientOfVariation: num(0.01, 3),
    }),
]);
const service = {
    serviceTime: exports.demand,
    serviceSlotsPerReplica: int(1, 1024),
    waitingCapacity: int(0, 100000),
};
const rw = {
    readServiceTime: exports.demand,
    writeServiceTime: exports.demand,
    serviceSlotsPerReplica: int(1, 1024),
    waitingCapacity: int(0, 100000),
};
const quota = {
    rateLimitRps: num(0.001, 1000000),
    rateLimitBurstRequests: int(1, 1000000),
};
const common = { id, region: zod_1.z.enum(["us-east", "eu-west", "ap-south"]) };
const profile = { profileId: id, profileVersion: int(1, 1000000) };
function node(type, properties, scalable) {
    return zod_1.z.strictObject({
        ...common,
        ...profile,
        type: zod_1.z.literal(type),
        replicas: scalable ? int(1, 200) : zod_1.z.literal(1),
        properties: zod_1.z.strictObject(properties),
    });
}
exports.componentNodeSchema = zod_1.z.discriminatedUnion("type", [
    zod_1.z.strictObject({ ...common, type: zod_1.z.literal("client") }),
    node("cdn", { ...service, hitRatio: num(0, 1), hitTime: exports.demand }, true),
    node("lb", service, true),
    node("gateway", { ...service, ...quota }, true),
    node("app", service, true),
    node("worker", { ...service, waitingCapacity: zod_1.z.literal(0) }, true),
    node("cache", { ...service, hitRatio: num(0, 1), hitTime: exports.demand }, true),
    node("db", rw, false),
    zod_1.z.strictObject({
        ...common,
        ...profile,
        type: zod_1.z.literal("replica"),
        replicas: zod_1.z.literal(1),
        primaryNodeId: id,
        properties: zod_1.z.strictObject({ ...service, replicationApplyTime: exports.demand }),
    }),
    node("queue", {
        maxDepthJobs: int(1, 1000000),
        ackTime: exports.demand,
        overflowPolicy: zod_1.z.enum(["reject_new", "drop_oldest"]),
        maxDeliveryAttempts: int(1, 3),
        redeliveryDelayMs: int(1, 60000),
    }, false),
    node("storage", { ...rw, aggregateBandwidthMbps: num(0.001, 1000000) }, false),
    node("external", { ...service, ...quota }, false),
]);
const operations = zod_1.z
    .array(input_1.foundationSchema.shape.workload.shape.operations.element.extend({
    requestBytes: int(0, 16777216),
    responseBytes: int(0, 16777216),
}))
    .min(1)
    .max(8);
const workload = input_1.foundationSchema.shape.workload.extend({
    operations,
    origins: zod_1.z
        .array(input_1.foundationSchema.shape.workload.shape.origins.element.extend({
        clientNodeId: id,
    }))
        .min(1)
        .max(3),
});
exports.componentInputBase = zod_1.z.strictObject({
    componentVersion: zod_1.z.literal(1),
    seed: int(0, 4294967295),
    workload,
    nodes: zod_1.z.array(exports.componentNodeSchema).min(2).max(36),
    edges: zod_1.z
        .array(zod_1.z.strictObject({
        id,
        from: id,
        to: id,
        operationIds: zod_1.z.array(id).min(1).max(8),
        mode: zod_1.z.enum(["sync", "async"]),
        dispatch: zod_1.z.enum(["all", "weighted_one"]),
        weight: int(1, 10000),
        oneWayDelayMs: num(0, 30000),
    }))
        .max(120),
    targets: input_1.foundationSchema.shape.targets,
});
function componentSemantics(s, ctx, regionalEntries) {
    const fail = (message) => ctx.addIssue({ code: "custom", message });
    const unique = (a) => new Set(a).size === a.length;
    const nodes = new Map(s.nodes.map((n) => [n.id, n]));
    const opIds = s.workload.operations.map((o) => o.id);
    if (!unique([...s.nodes.map((n) => n.id), ...s.edges.map((e) => e.id)]))
        fail("Unique global node/edge IDs required");
    if (s.nodes.filter((n) => n.type === "db").length !== 1)
        fail("Exactly one primary required");
    if (!regionalEntries && new Set(s.nodes.map((n) => n.region)).size !== 1)
        fail("Cross-region component runs require the stage5 network adapter");
    const profileKeys = new Map();
    for (const n of s.nodes)
        if (n.type !== "client") {
            const key = n.profileId + "@" + n.profileVersion;
            const value = JSON.stringify({
                type: n.type,
                properties: n.properties,
            });
            if (profileKeys.has(key) && profileKeys.get(key) !== value)
                fail("Conflicting immutable profile version");
            profileKeys.set(key, value);
            if (n.type === "replica" && nodes.get(n.primaryNodeId)?.type !== "db")
                fail("Replica needs a valid primary");
            const p = n.properties;
            for (const k of [
                "serviceTime",
                "readServiceTime",
                "writeServiceTime",
            ])
                if (k in p) {
                    const d = exports.demand.parse(Reflect.get(p, k));
                    if (d.kind === "constant" && d.valueMs <= 0)
                        fail("Processing demand must be positive");
                }
        }
    const w = s.workload;
    if (!unique(w.origins.map((o) => o.id)) ||
        w.origins.reduce((a, o) => a + o.shareBps, 0) !== 10000)
        fail("Unique origin shares must total10000");
    if (!unique(opIds) ||
        w.operations.reduce((a, o) => a + o.shareBps, 0) !== 10000)
        fail("Unique operation shares must total10000");
    for (const o of w.origins) {
        const c = nodes.get(o.clientNodeId), entry = nodes.get(o.entryNodeId);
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
        const from = nodes.get(e.from), to = nodes.get(e.to), pair = e.from + ">" + e.to;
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
            e.operationIds.some((id) => w.operations.find((o) => o.id === id)?.kind === "write"))
            fail("Replicas are read only");
        if (from && ["db", "replica", "storage", "external"].includes(from.type))
            fail("Data/provider components must be leaves");
        if (e.dispatch === "all" && e.weight !== 1)
            fail("Fanout weight must be1");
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
        for (const op of opIds) {
            const out = s.edges.filter((e) => e.from === n.id && e.operationIds.includes(op));
            if (out.length &&
                (out.some((e) => e.dispatch !== out[0].dispatch) ||
                    (out[0].dispatch === "weighted_one" &&
                        out.reduce((sum, e) => sum + e.weight, 0) !== 10000)))
                fail("Consistent per-operation dispatch required");
        }
    }
    const gray = new Set(), black = new Set(), reached = new Set();
    function visit(id) {
        if (gray.has(id))
            return false;
        if (black.has(id))
            return true;
        gray.add(id);
        for (const e of s.edges.filter((e) => e.from === id))
            if (!visit(e.to))
                return false;
        gray.delete(id);
        black.add(id);
        return true;
    }
    if (s.nodes.some((n) => !visit(n.id)))
        fail("Request graph must be acyclic");
    function walk(id) {
        if (reached.has(id))
            return;
        reached.add(id);
        s.edges.filter((e) => e.from === id).forEach((e) => walk(e.to));
    }
    w.origins.forEach((o) => {
        reached.add(o.clientNodeId);
        walk(o.entryNodeId);
    });
    regionalEntries?.forEach((r) => walk(r.entry));
    for (const n of s.nodes)
        if (n.type === "replica" && reached.has(n.primaryNodeId))
            reached.add(n.id);
    if (s.nodes.some((n) => !reached.has(n.id)))
        fail("Unreachable component");
    function dataPath(at, op, seen = new Set()) {
        if (seen.has(at))
            return false;
        seen.add(at);
        const n = nodes.get(at);
        if (n?.type === "db" || n?.type === "replica")
            return true;
        return s.edges
            .filter((e) => e.from === at && e.mode === "sync" && e.operationIds.includes(op))
            .some((e) => dataPath(e.to, op, new Set(seen)));
    }
    if (regionalEntries) {
        for (const r of regionalEntries)
            if (!dataPath(r.entry, r.operation))
                fail("Every regional entry/operation needs a synchronous data path");
    }
    else
        for (const o of w.origins)
            for (const op of opIds)
                if (!dataPath(o.entryNodeId, op))
                    fail("Every entry/operation needs a synchronous data path");
}
exports.componentInputSchema = exports.componentInputBase.superRefine((s, ctx) => componentSemantics(s, ctx));
