import { z } from "zod";
const id = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
  .refine((v) => !["constructor", "prototype", "__proto__"].includes(v));
const region = z.enum(["us-east", "eu-west", "ap-south"]);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
export const dnsCohortSchema = z.strictObject({
  id,
  region,
  shareBps: int(1, 10000),
  initialCacheState: z.enum(["warm", "cold"]),
  initialRemainingTtlMs: int(0, 300000),
  ttlClampMinMs: int(1000, 300000),
  ttlClampMaxMs: int(1000, 300000),
  respectsApplicationFallback: z.boolean(),
});
const lookupDelay = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("constant"),
    valueMs: z.number().finite().min(0).max(10000),
  }),
  z.strictObject({
    kind: z.literal("exponential"),
    meanMs: z.number().finite().min(0.001).max(10000),
  }),
  z.strictObject({
    kind: z.literal("lognormal"),
    meanMs: z.number().finite().min(0.001).max(10000),
    coefficientOfVariation: z.number().finite().min(0.01).max(3),
  }),
]);
export const dnsConfigSchema = z
  .strictObject({
    enabled: z.boolean(),
    dnsAvailable: z.literal(true),
    authoritativeHealthCheckMs: int(500, 60000),
    unhealthyThreshold: int(1, 10),
    healthyThreshold: int(1, 10),
    answerTtlMs: int(1000, 300000),
    lookupDelay,
    cohorts: z.array(dnsCohortSchema).min(1).max(18),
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
export type DnsConfig = z.infer<typeof dnsConfigSchema>;
export type DnsCohort = z.infer<typeof dnsCohortSchema>;
export function dnsTopologyIssues(
  d: DnsConfig,
  regions: readonly string[],
): string[] {
  const issues: string[] = [];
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
export function defaultDns(
  regions: readonly ("us-east" | "eu-west" | "ap-south")[],
  ids: ReadonlySet<string> = new Set(),
): DnsConfig {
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
      while (used.has(id)) id += "_x";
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
