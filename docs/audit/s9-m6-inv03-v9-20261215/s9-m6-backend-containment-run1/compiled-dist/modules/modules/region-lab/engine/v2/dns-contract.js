"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dnsConfigSchema = exports.dnsCohortSchema = void 0;
exports.dnsTopologyIssues = dnsTopologyIssues;
exports.defaultDns = defaultDns;
const zod_1 = require("zod");
const id = zod_1.z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
    .refine((v) => !["constructor", "prototype", "__proto__"].includes(v));
const region = zod_1.z.enum(["us-east", "eu-west", "ap-south"]);
const int = (min, max) => zod_1.z.number().int().min(min).max(max);
exports.dnsCohortSchema = zod_1.z.strictObject({
    id,
    region,
    shareBps: int(1, 10000),
    initialCacheState: zod_1.z.enum(["warm", "cold"]),
    initialRemainingTtlMs: int(0, 300000),
    ttlClampMinMs: int(1000, 300000),
    ttlClampMaxMs: int(1000, 300000),
    respectsApplicationFallback: zod_1.z.boolean(),
});
const lookupDelay = zod_1.z.discriminatedUnion("kind", [
    zod_1.z.strictObject({
        kind: zod_1.z.literal("constant"),
        valueMs: zod_1.z.number().finite().min(0).max(10000),
    }),
    zod_1.z.strictObject({
        kind: zod_1.z.literal("exponential"),
        meanMs: zod_1.z.number().finite().min(0.001).max(10000),
    }),
    zod_1.z.strictObject({
        kind: zod_1.z.literal("lognormal"),
        meanMs: zod_1.z.number().finite().min(0.001).max(10000),
        coefficientOfVariation: zod_1.z.number().finite().min(0.01).max(3),
    }),
]);
exports.dnsConfigSchema = zod_1.z
    .strictObject({
    enabled: zod_1.z.boolean(),
    dnsAvailable: zod_1.z.literal(true),
    authoritativeHealthCheckMs: int(500, 60000),
    unhealthyThreshold: int(1, 10),
    healthyThreshold: int(1, 10),
    answerTtlMs: int(1000, 300000),
    lookupDelay,
    cohorts: zod_1.z.array(exports.dnsCohortSchema).min(1).max(18),
})
    .superRefine((d, ctx) => {
    for (const [i, c] of d.cohorts.entries()) {
        if (c.ttlClampMinMs > c.ttlClampMaxMs)
            ctx.addIssue({
                code: "custom",
                path: ["cohorts", i],
                message: "DNS_TTL_CLAMP_ORDER",
            });
        if (c.initialRemainingTtlMs > d.answerTtlMs)
            ctx.addIssue({
                code: "custom",
                path: ["cohorts", i],
                message: "DNS_INITIAL_TTL_EXCEEDS_ANSWER",
            });
        if (c.initialCacheState === "cold" && c.initialRemainingTtlMs !== 0)
            ctx.addIssue({
                code: "custom",
                path: ["cohorts", i],
                message: "DNS_COLD_CACHE_TTL",
            });
    }
});
function dnsTopologyIssues(d, regions) {
    const issues = [];
    if (d.cohorts.some((c) => !regions.includes(c.region)))
        issues.push("DNS_COHORT_INACTIVE_REGION");
    if (new Set(d.cohorts.map((c) => c.id)).size !== d.cohorts.length)
        issues.push("DNS_COHORT_DUPLICATE_ID");
    for (const r of regions) {
        const list = d.cohorts.filter((c) => c.region === r);
        if (list.length < 1 || list.length > 6)
            issues.push("DNS_COHORT_PER_REGION_LIMIT");
        if (list.reduce((n, c) => n + c.shareBps, 0) !== 10000)
            issues.push("DNS_COHORT_SHARES_INVALID");
    }
    return [...new Set(issues)];
}
function defaultDns(regions, ids = new Set()) {
    const used = new Set(ids);
    return {
        enabled: false,
        dnsAvailable: true,
        authoritativeHealthCheckMs: 5000,
        unhealthyThreshold: 2,
        healthyThreshold: 2,
        answerTtlMs: 30000,
        lookupDelay: { kind: "constant", valueMs: 15 },
        cohorts: regions.map((region) => {
            let id = "dns_" + region.replaceAll("-", "_");
            while (used.has(id))
                id += "_x";
            used.add(id);
            return {
                id,
                region,
                shareBps: 10000,
                initialCacheState: "warm",
                initialRemainingTtlMs: 30000,
                ttlClampMinMs: 1000,
                ttlClampMaxMs: 300000,
                respectsApplicationFallback: false,
            };
        }),
    };
}
