import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  draftScenarioSchema,
} from "@/modules/region-lab/engine/regional-scenario";
import {
  canonical as normalizeRegional,
  REGIONAL_ENGINE_VERSION,
} from "@/modules/region-lab/engine/regional-engine";
import {
  adaptVersionedRegionalScenario,
  canonicalV2,
  DEFAULT_CONNECTION_POOL_PROPERTIES,
  estimateRegionalEventsV2,
  type VersionedDraftScenario,
} from "@/modules/region-lab/engine/v2/scenario-v2";
import { REGIONAL_ENGINE_V2_VERSION } from "@/modules/region-lab/engine/v2/regional-engine-v2";
import { ArrivalSchedule } from "@/modules/region-lab/engine/arrivals";
import {
  FOUNDATION_LIMITS,
  FoundationError,
} from "@/modules/region-lab/engine/engine";
import { AppException } from "@/common/errors";
import { z } from "zod";
export const REGION_POLICY = Object.freeze({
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
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  return value;
}
export const hash = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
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
const definitions: Record<string, unknown> = {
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
    provenance:
      "StressForge explicit engineering assumption v1; uncalibrated, not a hardware benchmark",
    component,
    properties,
  })),
  {
    id: "sf_region_connection_pool",
    version: 1,
    label: "Region Lab connection_pool reference",
    origin: "reference",
    provenance:
      "StressForge explicit engineering assumption v2; uncalibrated, not a hardware benchmark",
    component: "connection_pool",
    properties: DEFAULT_CONNECTION_POOL_PROPERTIES,
  },
];
export const REGISTRY_DIGEST = hash(registry);
export const profiles = () => structuredClone(registry);
export type Scenario = VersionedDraftScenario;
export type ScenarioV1 = z.infer<typeof draftScenarioSchema>;
export function codeDigest(schemaVersion: 1 | 2 = 1) {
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
    files.push(
      "v2/scenario-v2",
      "v2/connection-pool",
      "v2/circuit-breaker",
      "v2/retry-budget",
      "v2/autoscale-controller",
      "v2/dns-contract",
      "v2/dns-failover",
      "v2/regional-engine-v2",
    );
  }
  return hash(
    files.map((name) => [
      name,
      createHash("sha256")
        .update(
          readFileSync(resolve(__dirname, "engine", name + "." + extension)),
        )
        .digest("hex"),
    ]),
  );
}
export function resolveScenario(raw: unknown) {
  try {
    if (Buffer.byteLength(JSON.stringify(raw)) > REGION_POLICY.maxInputBytes)
      throw new Error("large");
  } catch {
    throw new AppException(
      "VALIDATION_FAILED",
      "Region Lab input exceeds the bounded JSON allowance",
    );
  }
  let adapted: ReturnType<typeof adaptVersionedRegionalScenario>;
  try {
    adapted = adaptVersionedRegionalScenario(raw);
  } catch (error) {
    if (
      error instanceof FoundationError &&
      error.code === "UNSUPPORTED_CAPABILITY" &&
      error.message.includes("EXTENSION_NOT_IMPLEMENTED")
    ) {
      throw new AppException("VALIDATION_FAILED", error.message, {
        reason: "EXTENSION_NOT_IMPLEMENTED",
      });
    }
    throw new AppException(
      "VALIDATION_FAILED",
      "Invalid or unsupported Region Lab scenario",
      { reason: "REGION_SCENARIO_INVALID" },
    );
  }
  for (const p of adapted.scenario.profiles)
    if (p.origin !== "custom") {
      const trusted = registry.find(
        (r) => r.id === p.id && r.version === p.version,
      );
      if (!trusted || hash(trusted) !== hash(p))
        throw new AppException(
          "VALIDATION_FAILED",
          "Unknown or modified operator profile",
          { reason: "REGION_PROFILE_UNTRUSTED", profileId: p.id },
        );
    }

  if (adapted.schemaVersion === 2) {
    const { scenario, input } = adapted;
    const est = estimateRegionalEventsV2(input, scenario.runOptions);
    if (est.estimatedEvents > FOUNDATION_LIMITS.maxEvents) {
      throw new AppException(
        "VALIDATION_FAILED",
        "Region Lab expanded work exceeds admission limits",
        { reason: "REGION_ADMISSION_LIMIT" },
      );
    }
    canonicalV2(input);
    const numerical = {
      ...input,
      network: input.network.map(({ provenance: _p, ...n }) => n),
      runOptions: scenario.runOptions,
      engineVersion: REGIONAL_ENGINE_V2_VERSION,
      budgets: FOUNDATION_LIMITS,
    };
    return {
      scenario: structuredClone(scenario) as Scenario,
      inputHash: hash(numerical),
      estimatedEvents: est.estimatedEvents,
    };
  }

  const { scenario, input } = adapted;
  const memo = new Map<string, number>();
  const visits = (id: string): number => {
    if (memo.has(id)) return memo.get(id)!;
    const n = input.nodes.find((n) => n.id === id)!;
    let v =
      1 +
      input.edges
        .filter((e) => e.from === id)
        .reduce((sum, e) => sum + visits(e.to), 0);
    if (n.type === "queue") v *= n.properties.maxDeliveryAttempts;
    if (n.type === "db")
      v += input.nodes.filter((n) => n.type === "replica").length;
    memo.set(id, v);
    return v;
  };
  const mass = new ArrivalSchedule(input.workload).totalMass;
  const roots =
    mass === 0
      ? 0
      : input.workload.arrival === "constant_rate"
        ? Math.floor(mass + 0.5)
        : Math.ceil(mass + 10 * Math.sqrt(mass) + 32);
  const estimatedEvents =
    (100 +
      roots *
        (5 +
          12 *
            Math.max(
              ...input.workload.operations.map((o) => o.retry.maxAttempts),
            ) *
            Math.max(
              ...input.routing
                .flatMap((r) => [
                  r.primaryEntryNodeId,
                  ...r.fallbackEntryNodeIds,
                ])
                .map(visits),
            ))) *
    scenario.runOptions.repetitions *
    (scenario.runOptions.mode === "paired" ? 2 : 1);
  if (estimatedEvents > FOUNDATION_LIMITS.maxEvents)
    throw new AppException(
      "VALIDATION_FAILED",
      "Region Lab expanded work exceeds admission limits",
      { reason: "REGION_ADMISSION_LIMIT" },
    );
  normalizeRegional(input);
  const numerical = {
    ...input,
    network: input.network.map(({ provenance: _p, ...n }) => n),
    runOptions: scenario.runOptions,
    engineVersion: REGIONAL_ENGINE_VERSION,
    budgets: FOUNDATION_LIMITS,
  };
  return {
    scenario: structuredClone(scenario) as Scenario,
    inputHash: hash(numerical),
    estimatedEvents,
  };
}
export function frozenSnapshot(raw: unknown) {
  const resolved = resolveScenario(raw);
  const schemaVersion: 1 | 2 = resolved.scenario.schemaVersion === 2 ? 2 : 1;
  const engineDigest = codeDigest(schemaVersion);
  const engineVersion =
    schemaVersion === 2 ? REGIONAL_ENGINE_V2_VERSION : REGIONAL_ENGINE_VERSION;
  return {
    ...resolved,
    inputHash: hash({ numerical: resolved.inputHash, engineDigest }),
    engineVersion,
    engineDigest,
    registryDigest: REGISTRY_DIGEST,
    budgets: { ...FOUNDATION_LIMITS },
  };
}
export type FrozenRegionSnapshot = ReturnType<typeof frozenSnapshot> & {
  metadata?: { name: string; description: string; sourceDesign: unknown };
};
export function cursor(
  owner: string,
  scope: string,
  row: { created_at: Date; id: string; cursor_at?: string },
) {
  return Buffer.from(
    JSON.stringify({
      owner,
      scope,
      at: row.cursor_at ?? row.created_at.toISOString(),
      id: row.id,
    }),
  ).toString("base64url");
}
export function parseCursor(value: unknown, owner: string, scope: string) {
  if (value === undefined) return null;
  try {
    if (typeof value !== "string" || value.length > 512) throw Error();
    const p = z
      .strictObject({
        owner: z.uuid(),
        scope: z.string(),
        at: z.iso.datetime(),
        id: z.uuid(),
      })
      .parse(JSON.parse(Buffer.from(value, "base64url").toString()));
    if (p.owner !== owner || p.scope !== scope) throw Error();
    return p;
  } catch {
    throw new AppException("VALIDATION_FAILED", "Invalid owner-scoped cursor");
  }
}

export type ExperimentSort = "created" | "updated" | "name" | "revision";
export type ExperimentSchemaFilter = "all" | "1" | "2";

export interface ExperimentListFilters {
  sort: ExperimentSort;
  q: string;
  schemaVersion: ExperimentSchemaFilter;
}

export type ParsedExperimentCursor =
  | {
      sort: "created" | "updated";
      at: string;
      id: string;
    }
  | {
      sort: "name";
      nameLower: string;
      name: string;
      id: string;
    }
  | {
      sort: "revision";
      revision: number;
      at: string;
      id: string;
    };

function queryDigest(q: string): string {
  return createHash("sha256").update(q).digest("hex").slice(0, 32);
}

export function experimentCursor(
  owner: string,
  filters: ExperimentListFilters,
  row: {
    id: string;
    cursor_at?: string;
    created_at: Date;
    updated_at?: Date;
    name?: string;
    name_lower?: string;
    revision?: number;
  },
): string {
  const base = {
    o: owner,
    sc: "experiments" as const,
    s: filters.sort,
    v: filters.schemaVersion,
    q: queryDigest(filters.q),
    id: row.id,
  };
  let payload: Record<string, unknown>;
  if (filters.sort === "name") {
    const name = String(row.name ?? "");
    payload = {
      ...base,
      nl: String(row.name_lower ?? name.toLowerCase()),
      n: name,
    };
  } else if (filters.sort === "revision") {
    payload = {
      ...base,
      r: Number(row.revision ?? 1),
      at: row.cursor_at ?? (row.updated_at ?? row.created_at).toISOString(),
    };
  } else if (filters.sort === "updated") {
    payload = {
      ...base,
      at: row.cursor_at ?? (row.updated_at ?? row.created_at).toISOString(),
    };
  } else {
    payload = {
      ...base,
      at: row.cursor_at ?? row.created_at.toISOString(),
    };
  }
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

export function parseExperimentCursor(
  value: unknown,
  owner: string,
  expected: ExperimentListFilters,
): ParsedExperimentCursor | null {
  if (value === undefined) return null;
  try {
    if (typeof value !== "string" || value.length > 1536) throw Error();
    const raw = JSON.parse(Buffer.from(value, "base64url").toString());
    const expectedQ = queryDigest(expected.q);
    const common = {
      o: z.uuid(),
      sc: z.literal("experiments"),
      v: z.enum(["all", "1", "2"]),
      q: z.string().regex(/^[0-9a-f]{32}$/),
      id: z.uuid(),
    };
    const p = z
      .discriminatedUnion("s", [
        z.strictObject({ ...common, s: z.literal("created"), at: z.iso.datetime() }),
        z.strictObject({ ...common, s: z.literal("updated"), at: z.iso.datetime() }),
        z.strictObject({
          ...common,
          s: z.literal("name"),
          nl: z.string().max(100),
          n: z.string().max(100),
        }),
        z.strictObject({
          ...common,
          s: z.literal("revision"),
          r: z.number().int().min(1),
          at: z.iso.datetime(),
        }),
      ])
      .parse(raw);
    if (
      p.o !== owner ||
      p.sc !== "experiments" ||
      p.s !== expected.sort ||
      p.v !== expected.schemaVersion ||
      p.q !== expectedQ
    ) {
      throw Error();
    }
    if (p.s === "name") {
      return { sort: "name", nameLower: p.nl, name: p.n, id: p.id };
    }
    if (p.s === "revision") {
      return { sort: "revision", revision: p.r, at: p.at, id: p.id };
    }
    return { sort: p.s, at: p.at, id: p.id };
  } catch {
    throw new AppException("VALIDATION_FAILED", "Invalid owner-scoped cursor");
  }
}
