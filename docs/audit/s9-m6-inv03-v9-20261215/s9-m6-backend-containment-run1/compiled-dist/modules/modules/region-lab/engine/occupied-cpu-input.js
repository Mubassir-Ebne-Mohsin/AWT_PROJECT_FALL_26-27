"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.occupiedHash = exports.OCCUPIED_RESOURCES = void 0;
exports.parseOccupiedCpuInput = parseOccupiedCpuInput;
const node_crypto_1 = require("node:crypto");
const zod_1 = require("zod");
const empirical_calibration_1 = require("./empirical-calibration");
const hash = zod_1.z.string().regex(/^[a-f0-9]{64}$/);
exports.OCCUPIED_RESOURCES = {
    single: ["app"],
    replicas: ["app-1", "app-2"],
    cache: ["backend"],
    queue: ["worker"],
    external: ["external"],
    failover: ["primary", "fallback"],
};
const bindingSchema = zod_1.z.strictObject({
    family: zod_1.z.enum([
        "single",
        "replicas",
        "cache",
        "queue",
        "external",
        "failover",
    ]),
    resourceId: zod_1.z.string().min(1).max(64),
    sourceKind: zod_1.z.literal("synthetic-engineering"),
    sourceHash: hash,
    rawOrderHash: hash,
    profileHash: hash,
    demand: empirical_calibration_1.empiricalDemandSchema,
    releaseMode: zod_1.z.literal("before_children"),
});
const channelSchema = zod_1.z.strictObject({
    observationDelay: empirical_calibration_1.empiricalDemandSchema,
    proxyRequestDelay: empirical_calibration_1.empiricalDemandSchema.optional(),
    proxyResponseDelay: empirical_calibration_1.empiricalDemandSchema.optional(),
});
const envelopeSchema = zod_1.z.strictObject({
    format: zod_1.z.literal("stressforge-region-occupied-cpu-engineering-v1"),
    evidenceKind: zod_1.z.literal("synthetic-engineering"),
    family: zod_1.z.enum([
        "single",
        "replicas",
        "cache",
        "queue",
        "external",
        "failover",
    ]),
    input: zod_1.z.unknown(),
    arrivalPlan: zod_1.z
        .array(zod_1.z.strictObject({
        id: zod_1.z.number().int().min(0),
        scheduledMs: zod_1.z.number().finite().min(0),
    }))
        .min(1)
        .max(50000),
    bindings: zod_1.z.record(zod_1.z.string().min(1).max(64), bindingSchema),
    clientChannels: zod_1.z.record(zod_1.z.string().min(1).max(64), channelSchema),
    fitHash: hash,
});
const occupiedHash = (v) => (0, node_crypto_1.createHash)("sha256").update(JSON.stringify(v)).digest("hex");
exports.occupiedHash = occupiedHash;
function parseOccupiedCpuInput(value) {
    if (Buffer.byteLength(JSON.stringify(value) ?? "") > 6 * 1024 * 1024)
        throw new Error("OCCUPIED_INPUT_BYTES");
    const p = envelopeSchema.parse(value), expected = exports.OCCUPIED_RESOURCES[p.family];
    if (Object.keys(p.bindings).length !== expected.length ||
        expected.some((id) => !p.bindings[id]) ||
        (0, exports.occupiedHash)(value.bindings) !== p.fitHash)
        throw new Error("OCCUPIED_COVERAGE_OR_FIT_HASH");
    const input = structuredClone(p.input);
    if (!input || !Array.isArray(input.nodes))
        throw new Error("OCCUPIED_GRAPH");
    for (const [id, b] of Object.entries(p.bindings)) {
        const { profileHash, ...body } = b;
        if (id !== b.resourceId ||
            b.family !== p.family ||
            (0, exports.occupiedHash)(body) !== profileHash)
            throw new Error("OCCUPIED_PROFILE_LINEAGE");
        const node = input.nodes.find((n) => n.id === id);
        const type = p.family === "queue"
            ? "worker"
            : p.family === "external"
                ? "external"
                : "app";
        if (!node ||
            node.type !== type ||
            !("properties" in node) ||
            !("serviceTime" in node.properties))
            throw new Error("OCCUPIED_RESOURCE_TYPE");
        node.properties.serviceTime =
            b.demand;
    }
    const checked = (0, empirical_calibration_1.parseEmpiricalRegional)(input), w = checked.workload;
    if (p.arrivalPlan.some((r, i) => r.id !== i ||
        r.scheduledMs >= w.warmupMs + w.durationMs ||
        (i > 0 && r.scheduledMs <= p.arrivalPlan[i - 1].scheduledMs)))
        throw new Error("OCCUPIED_ARRIVAL_PLAN");
    if (w.operations.some((o) => o.retry.maxAttempts !== 1))
        throw new Error("OCCUPIED_RETRIES_UNSUPPORTED");
    const entries = new Set(checked.routing.flatMap((r) => [
        r.primaryEntryNodeId,
        ...r.fallbackEntryNodeIds,
    ]));
    if (Object.keys(p.clientChannels).length !== entries.size ||
        [...entries].some((id) => !p.clientChannels[id]))
        throw new Error("OCCUPIED_CHANNEL_COVERAGE");
    let samples = 0;
    const budgets = new Map();
    const add = (profile, count) => {
        samples += count;
        const b = budgets.get(profile) ?? { stages: 0, samples: 0 };
        b.stages++;
        b.samples += count;
        if (b.stages > 32 || b.samples > 50000)
            throw new Error("OCCUPIED_PROFILE_BUDGET");
        budgets.set(profile, b);
    };
    for (const n of checked.nodes)
        if ("properties" in n)
            for (const d of Object.values(n.properties))
                if (d &&
                    typeof d === "object" &&
                    "samplesMs" in d &&
                    Array.isArray(d.samplesMs))
                    add(n.profileId + "@" + n.profileVersion, d.samplesMs.length);
    for (const [id, c] of Object.entries(p.clientChannels)) {
        const n = checked.nodes.find((n) => n.id === id);
        if (!n ||
            !("profileId" in n) ||
            Boolean(c.proxyRequestDelay) !== Boolean(c.proxyResponseDelay))
            throw new Error("OCCUPIED_CHANNEL_PROFILE");
        for (const d of Object.values(c))
            if (d)
                add(n.profileId + "@" + n.profileVersion, d.samplesMs.length);
    }
    if (samples > 250000)
        throw new Error("OCCUPIED_EXPANDED_BUDGET");
    return { ...p, input: checked };
}
