import { dnsConfigSchema, dnsTopologyIssues } from "@/lib/region-lab/dns-contract";
import { z } from "zod";

/**
 * Mirrored client-side Region Lab scenario contract (UD-07).
 * Bounds match nest-boilerplate/src/modules/region-lab/engine/{regional-scenario,component-input,regional-input}.ts,
 * engine/v2/scenario-v2.ts, and region-policy.ts verbatim.
 * Stage 9 M3d enables versioned schemaVersion=2 connection pools, circuit breakers, retry budgets and modeled busy-slot autoscaling; M3e DNS remains explicitly disabled.
 */

export const REGIONS = ["us-east", "eu-west", "ap-south"] as const;
export type Region = (typeof REGIONS)[number];

export const V1_NODE_TYPES = [
  "client",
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
] as const;
export type V1NodeType = (typeof V1_NODE_TYPES)[number];

export const V2_EXTRA_NODE_TYPES = ["connection_pool"] as const;
export const ALL_NODE_TYPES = [...V1_NODE_TYPES, ...V2_EXTRA_NODE_TYPES] as const;
export type RegionLabNodeType = (typeof ALL_NODE_TYPES)[number];

export const V1_PROFILE_COMPONENTS = [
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
] as const;
export type V1ProfileComponent = (typeof V1_PROFILE_COMPONENTS)[number];

export const ALL_PROFILE_COMPONENTS = [
  ...V1_PROFILE_COMPONENTS,
  "connection_pool",
] as const;
export type RegionLabProfileComponent = (typeof ALL_PROFILE_COMPONENTS)[number];

export const SCALABLE_NODE_TYPES = new Set<RegionLabNodeType>([
  "cdn",
  "lb",
  "gateway",
  "app",
  "cache",
  "worker",
]);

export const LEAF_NODE_TYPES = new Set<RegionLabNodeType>([
  "db",
  "replica",
  "storage",
  "external",
]);

export const OUTAGE_ELIGIBLE_TYPES = new Set<RegionLabNodeType>([
  "app",
  "lb",
  "gateway",
  "cache",
  "worker",
]);

export const M3A_POOL_LIMITS = Object.freeze({
  maxPools: 4,
  maxConnections: 512,
  maxWaitingRequests: 5000,
  minAcquireTimeoutMs: 1,
  maxAcquireTimeoutMs: 60000,
  minIdleEvictionMs: 1000,
  maxIdleEvictionMs: 600000,
});

export const M3B_BREAKER_LIMITS = Object.freeze({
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

export const BREAKER_COUNTABLE_FAILURES = [
  "QUEUE_FULL",
  "RATE_LIMITED",
  "DEADLINE",
  "UNAVAILABLE",
  "POOL_TIMEOUT",
  "POOL_QUEUE_FULL",
] as const;
export type BreakerCountableFailure = (typeof BREAKER_COUNTABLE_FAILURES)[number];
const BREAKER_COUNTABLE_SET = new Set<string>(BREAKER_COUNTABLE_FAILURES);

export const DEFAULT_CIRCUIT_BREAKER = {
  label: "Circuit breaker",
  enabled: true,
  windowMs: 10000,
  minimumSamples: 20,
  failureRateThreshold: 0.5,
  countedFailures: [...BREAKER_COUNTABLE_FAILURES] as BreakerCountableFailure[],
  openDurationMs: 10000,
  halfOpenMaxProbes: 3,
  halfOpenSuccessesToClose: 2,
};

export const M3C_RETRY_LIMITS = Object.freeze({
  maxBudgets: 8,
  minMaxRetryRatio: 0,
  maxMaxRetryRatio: 1,
  minBurstAllowance: 0,
  maxBurstAllowance: 10000,
  minRetriesPerSecond: 0,
  maxRetriesPerSecond: 100,
});

export const RETRY_TOKEN_EPS = 1e-12;

export const RETRY_JITTER_STRATEGIES = ["none", "equal", "full"] as const;
export type RetryJitterStrategy = (typeof RETRY_JITTER_STRATEGIES)[number];

export const DEFAULT_RETRY_BUDGET = {
  label: "Shared retry budget",
  enabled: true,
  maxRetryRatio: 0.2,
  burstAllowance: 20,
  initialTokens: 20,
  minRetriesPerSecond: 1,
  jitterStrategy: "full" as RetryJitterStrategy,
};

export const M3_EXTENSION_PLACEHOLDERS: ReadonlyArray<{id:string;milestone:string;label:string;summary:string}> = [];

export const REGION_LAB_LIMITS = Object.freeze({
  minNodes: 2,
  maxNodes: 36,
  maxEdges: 120,
  maxProfiles: 36,
  maxRegions: 3,
  maxOperations: 8,
  maxReplicas: 200,
  maxBaselineRps: 20000,
  minDurationSeconds: 10,
  maxDurationSeconds: 3600,
  minWarmupSeconds: 0,
  maxWarmupSeconds: 120,
  minDrainSeconds: 1,
  maxDrainSeconds: 60,
  maxInputBytes: 90 * 1024,
  coordMin: -100000,
  coordMax: 100000,
  maxSchedulePoints: 32,
  maxOutageNodes: 12,
  maxRepetitions: 5,
});

const idSchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
  .refine((v) => !["constructor", "prototype", "__proto__"].includes(v), {
    message: "Reserved identifier is not permitted",
  });

const regionSchema = z.enum(REGIONS);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const num = (min: number, max: number) => z.number().finite().min(min).max(max);
export const M3D_LIMITS = Object.freeze({ maxControllers: 8, maxReplicas: 200, maxTimelineEntries: 32 });
export const AUTOSCALE_TARGETS = ["cdn", "lb", "gateway", "app", "cache", "worker"] as const;
export const DEFAULT_AUTOSCALE = { label: "Autoscaler", enabled: true, minReplicas: 1, maxReplicas: 10, targetUtilization: 0.7, toleranceBand: 0.05, evaluationIntervalMs: 5000, metricWindowMs: 10000, scaleUpStepMax: 2, scaleDownStepMax: 1, scaleUpStabilizationMs: 15000, scaleDownStabilizationMs: 60000, startupReadinessMs: { kind: "constant" as const, valueMs: 10000 }, drainGraceMs: 15000 };
const readiness = z.discriminatedUnion("kind", [
  z.strictObject({kind:z.literal("constant"), valueMs:z.number().finite().min(0).max(300000)}),
  z.strictObject({kind:z.literal("exponential"), meanMs:z.number().finite().min(0.001).max(300000)}),
  z.strictObject({kind:z.literal("lognormal"), meanMs:z.number().finite().min(0.001).max(300000), coefficientOfVariation:z.number().finite().min(0.01).max(3)}),
]);
const autoscaleFields = { id: idSchema, enabled:z.boolean(), targetNodeId:idSchema, minReplicas:int(1,200), maxReplicas:int(1,200), targetUtilization:z.number().finite().min(0.1).max(0.95), toleranceBand:z.number().finite().min(0).max(0.25), evaluationIntervalMs:int(1000,60000), metricWindowMs:int(1000,60000), scaleUpStepMax:int(1,50), scaleDownStepMax:int(1,50), scaleUpStabilizationMs:int(0,300000), scaleDownStabilizationMs:int(0,300000), startupReadinessMs:readiness, drainGraceMs:int(0,60000) };
export const autoscaleDraftSchema = z.strictObject({...autoscaleFields,label:z.string().trim().min(1).max(80)});
export const autoscaleInputSchema = z.strictObject(autoscaleFields);
export type AutoscaleDraft = z.infer<typeof autoscaleDraftSchema>;
export type AutoscaleInput = z.infer<typeof autoscaleInputSchema>;



export const distributionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("constant"), valueMs: num(0, 60000) }),
  z.strictObject({ kind: z.literal("exponential"), meanMs: num(0.001, 60000) }),
  z.strictObject({
    kind: z.literal("lognormal"),
    meanMs: num(0.001, 60000),
    coefficientOfVariation: num(0.01, 3),
  }),
]);
export type Distribution = z.infer<typeof distributionSchema>;

const baseGeometry = {
  id: idSchema,
  label: z.string().trim().min(1).max(80),
  x: num(REGION_LAB_LIMITS.coordMin, REGION_LAB_LIMITS.coordMax),
  y: num(REGION_LAB_LIMITS.coordMin, REGION_LAB_LIMITS.coordMax),
  region: regionSchema,
};

export const graphNodeSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...baseGeometry, type: z.literal("client") }),
  z.strictObject({
    ...baseGeometry,
    type: z.enum(["cdn", "lb", "gateway", "app", "worker", "cache"]),
    profileId: idSchema,
    profileVersion: int(1, 1000000),
    replicas: int(1, REGION_LAB_LIMITS.maxReplicas),
  }),
  z.strictObject({
    ...baseGeometry,
    type: z.enum(["db", "queue", "storage", "external"]),
    profileId: idSchema,
    profileVersion: int(1, 1000000),
    replicas: z.literal(1),
  }),
  z.strictObject({
    ...baseGeometry,
    type: z.literal("replica"),
    primaryNodeId: idSchema,
    profileId: idSchema,
    profileVersion: int(1, 1000000),
    replicas: z.literal(1),
  }),
]);
export const connectionPoolNodeSchema = z.strictObject({
  ...baseGeometry,
  type: z.literal("connection_pool"),
  targetDbNodeId: idSchema,
  profileId: idSchema,
  profileVersion: int(1, 1000000),
  replicas: z.literal(1),
});

export const graphNodeV2Schema = z.discriminatedUnion("type", [
  ...graphNodeSchema.options,
  connectionPoolNodeSchema,
]);
export type RegionLabNodeV1 = z.infer<typeof graphNodeSchema>;
export type RegionLabNode = z.infer<typeof graphNodeV2Schema>;

export const graphEdgeSchema = z.strictObject({
  id: idSchema,
  from: idSchema,
  to: idSchema,
  operationIds: z.array(idSchema).min(1).max(REGION_LAB_LIMITS.maxOperations),
  mode: z.enum(["sync", "async"]),
  dispatch: z.enum(["all", "weighted_one"]),
  weight: int(1, 10000),
});
export type RegionLabEdge = z.infer<typeof graphEdgeSchema>;

export const profileSchema = z.strictObject({
  id: idSchema,
  version: int(1, 1000000),
  label: z.string().trim().min(1).max(100),
  origin: z.enum(["custom", "reference", "measured"]),
  provenance: z.string().trim().min(1).max(500),
  component: z.enum(V1_PROFILE_COMPONENTS),
  properties: z.record(z.string(), z.unknown()),
});
export const profileV2Schema = z.strictObject({
  id: idSchema,
  version: int(1, 1000000),
  label: z.string().trim().min(1).max(100),
  origin: z.enum(["custom", "reference", "measured"]),
  provenance: z.string().trim().min(1).max(500),
  component: z.enum(ALL_PROFILE_COMPONENTS),
  properties: z.record(z.string(), z.unknown()),
});
export type RegionLabProfileV1 = z.infer<typeof profileSchema>;
export type RegionLabProfile = z.infer<typeof profileV2Schema>;

export const networkLinkSchema = z.strictObject({
  from: regionSchema,
  to: regionSchema,
  oneWayDelay: distributionSchema,
  bandwidthMbps: num(0.001, 1000000),
  provenance: z.string().trim().min(1).max(500),
});
export type RegionLabNetworkLink = z.infer<typeof networkLinkSchema>;

export const operationSchema = z.strictObject({
  id: idSchema,
  label: z.string().trim().min(1).max(80),
  kind: z.enum(["read", "write"]),
  shareBps: int(1, 10000),
  requestBytes: int(0, 16777216),
  responseBytes: int(0, 16777216),
  deadlineMs: int(1, 60000),
  idempotent: z.boolean(),
  retry: z.strictObject({
    maxAttempts: int(1, 3),
    baseBackoffMs: int(1, 60000),
    maxBackoffMs: int(1, 60000),
    jitterRatio: num(0, 1),
  }),
});
export type RegionLabOperation = z.infer<typeof operationSchema>;

export const routingSchema = z.strictObject({
  originRegion: regionSchema,
  operationId: idSchema,
  policy: z.enum(["explicit", "nearest_healthy"]),
  primaryEntryNodeId: idSchema,
  fallbackEntryNodeIds: z.array(idSchema).max(2),
  detectionMs: int(0, 60000),
  switchMs: int(0, 60000),
  failbackMs: int(0, 60000),
  returnOnRecovery: z.boolean(),
});
export type RegionLabRoute = z.infer<typeof routingSchema>;

export const outageSchema = z.strictObject({
  id: idSchema,
  scope: z.literal("application_deployment"),
  region: regionSchema,
  affectedNodeIds: z.array(idSchema).min(1).max(REGION_LAB_LIMITS.maxOutageNodes),
  startSeconds: int(0, 3600),
  durationSeconds: int(1, 3600),
  inFlightPolicy: z.literal("abort_at_failed_node"),
});
export type RegionLabOutage = z.infer<typeof outageSchema>;

export const regionLabV1ScenarioSchema = z.strictObject({
  schemaVersion: z.literal(1),
  engineContract: z.literal("region-lab-event-v1-draft"),
  regions: z.array(regionSchema).min(1).max(REGION_LAB_LIMITS.maxRegions),
  profiles: z.array(profileSchema).min(1).max(REGION_LAB_LIMITS.maxProfiles),
  graph: z.strictObject({
    nodes: z.array(graphNodeSchema).min(REGION_LAB_LIMITS.minNodes).max(REGION_LAB_LIMITS.maxNodes),
    edges: z.array(graphEdgeSchema).max(REGION_LAB_LIMITS.maxEdges),
  }),
  network: z.array(networkLinkSchema).min(1).max(9),
  routing: z.array(routingSchema).min(1).max(24),
  workload: z.strictObject({
    baselineRps: num(0, REGION_LAB_LIMITS.maxBaselineRps),
    arrival: z.enum(["constant_rate", "poisson"]),
    durationSeconds: int(REGION_LAB_LIMITS.minDurationSeconds, REGION_LAB_LIMITS.maxDurationSeconds),
    warmupSeconds: int(REGION_LAB_LIMITS.minWarmupSeconds, REGION_LAB_LIMITS.maxWarmupSeconds),
    drainSeconds: int(REGION_LAB_LIMITS.minDrainSeconds, REGION_LAB_LIMITS.maxDrainSeconds),
    regionalShares: z
      .array(z.strictObject({ region: regionSchema, shareBps: int(0, 10000) }))
      .min(1)
      .max(REGION_LAB_LIMITS.maxRegions),
    operations: z.array(operationSchema).min(1).max(REGION_LAB_LIMITS.maxOperations),
    schedule: z
      .array(z.strictObject({ atSeconds: int(0, 3600), multiplier: num(0, 10) }))
      .min(2)
      .max(REGION_LAB_LIMITS.maxSchedulePoints),
  }),
  outage: outageSchema.nullable(),
  targets: z.strictObject({
    p95Ms: num(1, 60000),
    errorBudgetRatio: num(0, 1),
    perRegion: z
      .array(
        z.strictObject({
          region: regionSchema,
          p95Ms: num(1, 60000),
          errorBudgetRatio: num(0, 1),
        }),
      )
      .max(3),
  }),
  runOptions: z.strictObject({
    mode: z.enum(["baseline", "outage", "paired"]),
    seed: int(0, 4294967295),
    repetitions: int(1, REGION_LAB_LIMITS.maxRepetitions),
  }),
});
const regionFrameSchema = z.strictObject({
  x: num(REGION_LAB_LIMITS.coordMin, REGION_LAB_LIMITS.coordMax),
  y: num(REGION_LAB_LIMITS.coordMin, REGION_LAB_LIMITS.coordMax),
  width: num(240, 20000),
  height: num(240, 20000),
});

export const editorLayoutV2Schema = z.strictObject({
  version: z.literal(1),
  regionFrames: z
    .strictObject({
      "us-east": regionFrameSchema.optional(),
      "eu-west": regionFrameSchema.optional(),
      "ap-south": regionFrameSchema.optional(),
    })
    .optional(),
  collapsedPanels: z
    .array(z.enum(["palette", "inspector"]))
    .max(2)
    .optional(),
});

export const circuitBreakerSchema = z
  .strictObject({
    id: idSchema,
    label: z.string().trim().min(1).max(80),
    enabled: z.boolean(),
    scope: z.strictObject({
      kind: z.literal("edge"),
      edgeId: idSchema,
      operationIds: z.array(idSchema).min(1).max(REGION_LAB_LIMITS.maxOperations),
    }),
    windowMs: int(M3B_BREAKER_LIMITS.minWindowMs, M3B_BREAKER_LIMITS.maxWindowMs),
    minimumSamples: int(M3B_BREAKER_LIMITS.minSamples, M3B_BREAKER_LIMITS.maxSamples),
    failureRateThreshold: num(
      M3B_BREAKER_LIMITS.minFailureRateThreshold,
      M3B_BREAKER_LIMITS.maxFailureRateThreshold,
    ),
    countedFailures: z.array(z.string()).min(1).max(6),
    openDurationMs: int(M3B_BREAKER_LIMITS.minOpenDurationMs, M3B_BREAKER_LIMITS.maxOpenDurationMs),
    halfOpenMaxProbes: int(
      M3B_BREAKER_LIMITS.minHalfOpenMaxProbes,
      M3B_BREAKER_LIMITS.maxHalfOpenMaxProbes,
    ),
    halfOpenSuccessesToClose: int(
      M3B_BREAKER_LIMITS.minHalfOpenMaxProbes,
      M3B_BREAKER_LIMITS.maxHalfOpenMaxProbes,
    ),
  })
  .superRefine((b, ctx) => {
    if (new Set(b.scope.operationIds).size !== b.scope.operationIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["scope", "operationIds"],
        message: "BREAKER_DUPLICATE_OPERATION: Circuit breaker scope.operationIds must be unique.",
      });
    }
    if (b.countedFailures.includes("CIRCUIT_OPEN")) {
      ctx.addIssue({
        code: "custom",
        path: ["countedFailures"],
        message: "BREAKER_SELF_COUNT_FORBIDDEN: CIRCUIT_OPEN cannot be included in countedFailures.",
      });
    }
    for (const reason of b.countedFailures) {
      if (reason !== "CIRCUIT_OPEN" && !BREAKER_COUNTABLE_SET.has(reason)) {
        ctx.addIssue({
          code: "custom",
          path: ["countedFailures"],
          message: `BREAKER_INVALID_FAILURE_REASON: Unsupported counted failure reason "${reason}".`,
        });
      }
    }
    if (new Set(b.countedFailures).size !== b.countedFailures.length) {
      ctx.addIssue({
        code: "custom",
        path: ["countedFailures"],
        message: "BREAKER_DUPLICATE_COUNTED_FAILURE: countedFailures must contain unique failure reasons.",
      });
    }
    if (b.halfOpenSuccessesToClose > b.halfOpenMaxProbes) {
      ctx.addIssue({
        code: "custom",
        path: ["halfOpenSuccessesToClose"],
        message: "BREAKER_PROBE_BOUNDS: halfOpenSuccessesToClose cannot exceed halfOpenMaxProbes.",
      });
    }
  });
export type RegionLabCircuitBreaker = z.infer<typeof circuitBreakerSchema>;

export const retryBudgetScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("global") }),
  z.strictObject({ kind: z.literal("region"), region: regionSchema }),
  z.strictObject({ kind: z.literal("operation"), operationId: idSchema }),
]);
export type RetryBudgetScope = z.infer<typeof retryBudgetScopeSchema>;

export function getRetryBudgetScopeKey(scope: RetryBudgetScope): string {
  if (scope.kind === "global") return "global";
  if (scope.kind === "region") return `region:${scope.region}`;
  return `operation:${scope.operationId}`;
}

export const retryBudgetSchema = z
  .strictObject({
    id: idSchema,
    label: z.string().trim().min(1).max(80),
    enabled: z.boolean(),
    scope: retryBudgetScopeSchema,
    maxRetryRatio: num(M3C_RETRY_LIMITS.minMaxRetryRatio, M3C_RETRY_LIMITS.maxMaxRetryRatio),
    burstAllowance: num(M3C_RETRY_LIMITS.minBurstAllowance, M3C_RETRY_LIMITS.maxBurstAllowance),
    initialTokens: num(M3C_RETRY_LIMITS.minBurstAllowance, M3C_RETRY_LIMITS.maxBurstAllowance),
    minRetriesPerSecond: num(
      M3C_RETRY_LIMITS.minRetriesPerSecond,
      M3C_RETRY_LIMITS.maxRetriesPerSecond,
    ),
    jitterStrategy: z.enum(RETRY_JITTER_STRATEGIES),
  })
  .superRefine((rb, ctx) => {
    if (rb.initialTokens > rb.burstAllowance) {
      ctx.addIssue({
        code: "custom",
        path: ["initialTokens"],
        message: "RETRY_INITIAL_EXCEEDS_BURST: initialTokens cannot exceed burstAllowance.",
      });
    }
  });
export type RegionLabRetryBudget = z.infer<typeof retryBudgetSchema>;

export const extensionsV2Schema = z.strictObject({
  circuitBreakers: z
    .array(circuitBreakerSchema)
    .max(
      M3B_BREAKER_LIMITS.maxBreakers,
      `BREAKER_MAX_COUNT_EXCEEDED: At most ${M3B_BREAKER_LIMITS.maxBreakers} circuit breakers are permitted per scenario.`,
    )
    .optional(),
  retryBudgets: z
    .array(retryBudgetSchema)
    .max(
      M3C_RETRY_LIMITS.maxBudgets,
      `RETRY_MAX_COUNT_EXCEEDED: At most ${M3C_RETRY_LIMITS.maxBudgets} retry budgets are permitted per scenario.`,
    )
    .optional(),
  autoscaleControllers: z.array(autoscaleDraftSchema).max(8).optional(),
  dnsFailover: dnsConfigSchema.nullable().optional(),
});

export const regionLabV2ScenarioSchema = z.strictObject({
  schemaVersion: z.literal(2),
  engineContract: z.literal("region-lab-event-v2-draft"),
  regions: regionLabV1ScenarioSchema.shape.regions,
  profiles: z.array(profileV2Schema).min(1).max(REGION_LAB_LIMITS.maxProfiles),
  graph: z.strictObject({
    nodes: z.array(graphNodeV2Schema).min(REGION_LAB_LIMITS.minNodes).max(REGION_LAB_LIMITS.maxNodes),
    edges: regionLabV1ScenarioSchema.shape.graph.shape.edges,
  }),
  network: regionLabV1ScenarioSchema.shape.network,
  routing: regionLabV1ScenarioSchema.shape.routing,
  workload: regionLabV1ScenarioSchema.shape.workload,
  outage: regionLabV1ScenarioSchema.shape.outage,
  targets: regionLabV1ScenarioSchema.shape.targets,
  runOptions: regionLabV1ScenarioSchema.shape.runOptions,
  editorLayout: editorLayoutV2Schema.optional(),
  extensions: extensionsV2Schema.optional(),
});

export const regionLabScenarioSchema = z.discriminatedUnion("schemaVersion", [
  regionLabV1ScenarioSchema,
  regionLabV2ScenarioSchema,
]);

export type RegionLabScenarioV1 = z.infer<typeof regionLabV1ScenarioSchema>;
export type RegionLabScenarioV2 = z.infer<typeof regionLabV2ScenarioSchema>;
export type RegionLabScenario = RegionLabScenarioV1 | RegionLabScenarioV2;

export interface ValidationIssue {
  code: string;
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  scenario?: RegionLabScenario;
  errors: ValidationIssue[];
}

const serviceProps = {
  serviceTime: distributionSchema,
  serviceSlotsPerReplica: int(1, 1024),
  waitingCapacity: int(0, 100000),
};
const rwProps = {
  readServiceTime: distributionSchema,
  writeServiceTime: distributionSchema,
  serviceSlotsPerReplica: int(1, 1024),
  waitingCapacity: int(0, 100000),
};
const quotaProps = {
  rateLimitRps: num(0.001, 1000000),
  rateLimitBurstRequests: int(1, 1000000),
};

export const connectionPoolPropertiesSchema = z
  .strictObject({
    maxConnections: int(1, M3A_POOL_LIMITS.maxConnections),
    initialReadyConnections: int(0, M3A_POOL_LIMITS.maxConnections),
    maxWaitingRequests: int(0, M3A_POOL_LIMITS.maxWaitingRequests),
    acquireTimeoutMs: int(M3A_POOL_LIMITS.minAcquireTimeoutMs, M3A_POOL_LIMITS.maxAcquireTimeoutMs),
    connectionSetupTime: distributionSchema,
    idleEvictionMs: int(M3A_POOL_LIMITS.minIdleEvictionMs, M3A_POOL_LIMITS.maxIdleEvictionMs).nullable(),
  })
  .refine((p) => p.initialReadyConnections <= p.maxConnections, {
    message: "POOL_INITIAL_EXCEEDS_MAX: initialReadyConnections cannot exceed maxConnections.",
    path: ["initialReadyConnections"],
  });
export type ConnectionPoolProperties = z.infer<typeof connectionPoolPropertiesSchema>;

export const COMPONENT_PROPERTY_SCHEMAS: Record<RegionLabProfileComponent, z.ZodTypeAny> = {
  cdn: z.strictObject({ ...serviceProps, hitRatio: num(0, 1), hitTime: distributionSchema }),
  lb: z.strictObject(serviceProps),
  gateway: z.strictObject({ ...serviceProps, ...quotaProps }),
  app: z.strictObject(serviceProps),
  worker: z.strictObject({ ...serviceProps, waitingCapacity: z.literal(0) }),
  cache: z.strictObject({ ...serviceProps, hitRatio: num(0, 1), hitTime: distributionSchema }),
  db: z.strictObject(rwProps),
  replica: z.strictObject({ ...serviceProps, replicationApplyTime: distributionSchema }),
  queue: z.strictObject({
    maxDepthJobs: int(1, 1000000),
    ackTime: distributionSchema,
    overflowPolicy: z.enum(["reject_new", "drop_oldest"]),
    maxDeliveryAttempts: int(1, 3),
    redeliveryDelayMs: int(1, 60000),
  }),
  storage: z.strictObject({ ...rwProps, aggregateBandwidthMbps: num(0.001, 1000000) }),
  external: z.strictObject({ ...serviceProps, ...quotaProps }),
  connection_pool: connectionPoolPropertiesSchema,
};

export function validateProfileProperties(
  component: RegionLabProfileComponent,
  properties: unknown,
): { ok: true; data: Record<string, unknown> } | { ok: false; message: string } {
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) {
    return { ok: false, message: `Profile properties for "${component}" must be an object.` };
  }
  const rec = properties as Record<string, unknown>;
  for (const key of ["serviceTime", "readServiceTime", "writeServiceTime"] as const) {
    const d = rec[key];
    if (
      d !== null &&
      typeof d === "object" &&
      "kind" in d &&
      (d as Record<string, unknown>).kind === "constant" &&
      "valueMs" in d &&
      typeof (d as Record<string, unknown>).valueMs === "number" &&
      ((d as Record<string, unknown>).valueMs as number) <= 0
    ) {
      return { ok: false, message: `Processing demand "${key}" must be strictly greater than 0 ms.` };
    }
  }
  const schema = COMPONENT_PROPERTY_SCHEMAS[component];
  const res = schema.safeParse(properties);
  if (!res.success) {
    const detail = res.error.issues
      .slice(0, 3)
      .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
      .join("; ");
    return { ok: false, message: `Unsupported or invalid "${component}" profile properties: ${detail}` };
  }
  return { ok: true, data: { ...(res.data as Record<string, unknown>) } };
}

export const DEFAULT_CONNECTION_POOL_PROPERTIES: ConnectionPoolProperties = {
  maxConnections: 16,
  initialReadyConnections: 4,
  maxWaitingRequests: 100,
  acquireTimeoutMs: 1000,
  connectionSetupTime: { kind: "constant", valueMs: 5 },
  idleEvictionMs: null,
};

export const DEFAULT_COMPONENT_PROPERTIES: Record<RegionLabProfileComponent, Record<string, unknown>> = {
  cdn: {
    serviceTime: { kind: "constant", valueMs: 10 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
    hitRatio: 0.8,
    hitTime: { kind: "constant", valueMs: 2 },
  },
  lb: {
    serviceTime: { kind: "constant", valueMs: 1 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
  },
  gateway: {
    serviceTime: { kind: "constant", valueMs: 10 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
    rateLimitRps: 1000,
    rateLimitBurstRequests: 1000,
  },
  app: {
    serviceTime: { kind: "constant", valueMs: 10 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
  },
  worker: {
    serviceTime: { kind: "constant", valueMs: 10 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 0,
  },
  cache: {
    serviceTime: { kind: "constant", valueMs: 10 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
    hitRatio: 0.8,
    hitTime: { kind: "constant", valueMs: 1 },
  },
  db: {
    readServiceTime: { kind: "constant", valueMs: 3 },
    writeServiceTime: { kind: "constant", valueMs: 7 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
  },
  replica: {
    serviceTime: { kind: "constant", valueMs: 10 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
    replicationApplyTime: { kind: "constant", valueMs: 4 },
  },
  queue: {
    maxDepthJobs: 100,
    ackTime: { kind: "constant", valueMs: 2 },
    overflowPolicy: "reject_new",
    maxDeliveryAttempts: 3,
    redeliveryDelayMs: 100,
  },
  storage: {
    readServiceTime: { kind: "constant", valueMs: 3 },
    writeServiceTime: { kind: "constant", valueMs: 7 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
    aggregateBandwidthMbps: 100,
  },
  external: {
    serviceTime: { kind: "constant", valueMs: 10 },
    serviceSlotsPerReplica: 4,
    waitingCapacity: 100,
    rateLimitRps: 100,
    rateLimitBurstRequests: 100,
  },
  connection_pool: { ...DEFAULT_CONNECTION_POOL_PROPERTIES },
};

export function hasGraphCycle(
  nodes: readonly { id: string }[],
  edges: readonly { from: string; to: string }[],
): boolean {
  const adj = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) adj.get(e.from)?.push(e.to);
  const color = new Map<string, number>();
  const dfs = (u: string): boolean => {
    color.set(u, 1);
    for (const v of adj.get(u) ?? []) {
      const c = color.get(v) ?? 0;
      if (c === 1) return true;
      if (c === 0 && dfs(v)) return true;
    }
    color.set(u, 2);
    return false;
  };
  for (const n of nodes) {
    if ((color.get(n.id) ?? 0) === 0 && dfs(n.id)) return true;
  }
  return false;
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).length;
  return text.length;
}

export function validateRegionLabScenario(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      errors: [{ code: "INVALID_OBJECT", path: "", message: "Scenario must be a JSON object." }],
    };
  }
  const obj = raw as Record<string, unknown>;
  const ver = obj.schemaVersion;

  if (ver === 1) {
    if ("extensions" in obj) {
      return {
        ok: false,
        errors: [
          {
            code: "V1_EXTENSIONS_FORBIDDEN",
            path: "extensions",
            message: "V1 scenarios cannot declare extensions.",
          },
        ],
      };
    }
    if ("editorLayout" in obj) {
      return {
        ok: false,
        errors: [
          {
            code: "V1_EDITOR_LAYOUT_FORBIDDEN",
            path: "editorLayout",
            message: "V1 scenarios do not accept editorLayout.",
          },
        ],
      };
    }
    if (obj.engineContract !== "region-lab-event-v1-draft") {
      return {
        ok: false,
        errors: [
          {
            code: "VERSION_CONTRACT_MISMATCH",
            path: "engineContract",
            message: 'schemaVersion 1 requires engineContract "region-lab-event-v1-draft".',
          },
        ],
      };
    }
    const rawGraph = obj.graph as Record<string, unknown> | undefined;
    const rawNodes = Array.isArray(rawGraph?.nodes) ? rawGraph.nodes : [];
    if (rawNodes.some((n) => n && typeof n === "object" && (n as Record<string, unknown>).type === "connection_pool")) {
      return {
        ok: false,
        errors: [
          {
            code: "V1_POOL_NODE_FORBIDDEN",
            path: "graph.nodes",
            message: "connection_pool nodes require schemaVersion 2.",
          },
        ],
      };
    }
    const rawProfiles = Array.isArray(obj.profiles) ? obj.profiles : [];
    if (
      rawProfiles.some(
        (p) => p && typeof p === "object" && (p as Record<string, unknown>).component === "connection_pool",
      )
    ) {
      return {
        ok: false,
        errors: [
          {
            code: "V1_POOL_NODE_FORBIDDEN",
            path: "profiles",
            message: "connection_pool profiles require schemaVersion 2.",
          },
        ],
      };
    }
  } else if (ver === 2) {
    if (obj.engineContract !== "region-lab-event-v2-draft") {
      return {
        ok: false,
        errors: [
          {
            code: "VERSION_CONTRACT_MISMATCH",
            path: "engineContract",
            message: 'schemaVersion 2 requires engineContract "region-lab-event-v2-draft".',
          },
        ],
      };
    }
    if (obj.extensions !== undefined) {
      if (!obj.extensions || typeof obj.extensions !== "object" || Array.isArray(obj.extensions)) {
        return {
          ok: false,
          errors: [{ code: "SCHEMA_ERROR", path: "extensions", message: "extensions must be an object." }],
        };
      }
      const ext = obj.extensions as Record<string, unknown>;
      const allowedExtKeys = new Set(["circuitBreakers", "retryBudgets", "autoscaleControllers", "dnsFailover"]);
      const unknownKey = Object.keys(ext).find((k) => !allowedExtKeys.has(k));
      if (unknownKey) {
        return {
          ok: false,
          errors: [
            {
              code: "UNKNOWN_PROPERTY_REJECTED",
              path: `extensions.${unknownKey}`,
              message: `Unknown extensions key "${unknownKey}" is rejected (connection pools are canonical graph nodes).`,
            },
          ],
        };
      }

    }
  } else {
    return {
      ok: false,
      errors: [
        {
          code: "VERSION_CONTRACT_MISMATCH",
          path: "schemaVersion",
          message: "Supported schemaVersion values are 1 and 2.",
        },
      ],
    };
  }

  const serialized = JSON.stringify(raw);
  if (utf8ByteLength(serialized) > REGION_LAB_LIMITS.maxInputBytes) {
    return {
      ok: false,
      errors: [
        {
          code: "INPUT_TOO_LARGE",
          path: "",
          message: `Scenario exceeds the ${REGION_LAB_LIMITS.maxInputBytes} byte (90 KiB) admission cap.`,
        },
      ],
    };
  }

  const parsed =
    ver === 1 ? regionLabV1ScenarioSchema.safeParse(raw) : regionLabV2ScenarioSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => {
        const prefixMatch = issue.message.match(/^((?:BREAKER|RETRY)_[A-Z0-9_]+):/);
        return {
          code: prefixMatch
            ? prefixMatch[1]
            : issue.code === "unrecognized_keys"
              ? "UNKNOWN_PROPERTY_REJECTED"
              : "SCHEMA_ERROR",
          path: issue.path.join("."),
          message: issue.message,
        };
      }),
    };
  }

  const s: RegionLabScenario = parsed.data;
  const errors: ValidationIssue[] = [];
  const push = (code: string, path: string, message: string) => errors.push({ code, path, message });

  if (new Set(s.regions).size !== s.regions.length) {
    push("DUPLICATE_REGION", "regions", "Regions must be unique.");
  }
  const activeRegions = new Set<Region>(s.regions);

  const globalIds = new Set<string>();
  const claim = (id: string, path: string) => {
    if (globalIds.has(id)) push("DUPLICATE_GLOBAL_ID", path, `Duplicate identifier "${id}".`);
    globalIds.add(id);
  };

  const nodes = new Map<string, RegionLabNode>();
  const profiles = new Map<string, RegionLabProfile>();
  // Validate every declared profile (including unused profiles) against server component schemas
  for (let i = 0; i < s.profiles.length; i++) {
    const p = s.profiles[i];
    const key = `${p.id}@${p.version}`;
    if (profiles.has(key)) push("DUPLICATE_PROFILE", `profiles.${i}`, `Duplicate profile "${key}".`);
    profiles.set(key, p);
    const propCheck = validateProfileProperties(p.component, p.properties);
    if (!propCheck.ok) {
      push("UNSUPPORTED_CAPABILITY", `profiles.${i}.properties`, propCheck.message);
    }
  }

  let dbCount = 0;
  let poolCount = 0;
  const usedRegions = new Set<Region>();
  const clientsByRegion = new Map<Region, number>();
  for (let i = 0; i < s.graph.nodes.length; i++) {
    const n = s.graph.nodes[i];
    claim(n.id, `graph.nodes.${i}.id`);
    nodes.set(n.id, n);
    usedRegions.add(n.region);
    if (!activeRegions.has(n.region)) {
      push("NODE_REGION_INACTIVE", `graph.nodes.${i}.region`, `Node "${n.id}" references inactive region "${n.region}".`);
    }
    if (n.type === "db") dbCount++;
    if (n.type === "connection_pool") poolCount++;
    if (n.type === "client") clientsByRegion.set(n.region, (clientsByRegion.get(n.region) ?? 0) + 1);
    if (n.type !== "client") {
      const prof = profiles.get(`${n.profileId}@${n.profileVersion}`);
      if (!prof) {
        push("NODE_PROFILE_MISSING", `graph.nodes.${i}.profileId`, `Profile "${n.profileId}@${n.profileVersion}" not found.`);
      } else if (prof.component !== n.type) {
        push("NODE_PROFILE_COMPONENT_MISMATCH", `graph.nodes.${i}.profileId`, `Profile "${prof.id}" is for "${prof.component}", not "${n.type}".`);
      }
    }
  }
  if (poolCount > M3A_POOL_LIMITS.maxPools) {
    push(
      "POOL_MAX_COUNT_EXCEEDED",
      "graph.nodes",
      `At most ${M3A_POOL_LIMITS.maxPools} connection_pool nodes are permitted per scenario.`,
    );
  }
  if (usedRegions.size !== s.regions.length || s.regions.some((r) => !usedRegions.has(r))) {
    push("REGION_USAGE_MISMATCH", "regions", "Declared regions and regions used by nodes must agree.");
  }
  if (dbCount !== 1) push("PRIMARY_DB_REQUIRED", "graph.nodes", "Exactly one primary db node is required.");
  for (const r of s.regions) {
    if ((clientsByRegion.get(r) ?? 0) !== 1) {
      push("REGION_CLIENT_REQUIRED", "graph.nodes", `Region "${r}" must have exactly one client node.`);
    }
  }
  if (s.graph.nodes.filter((n) => n.type === "client").length !== s.workload.regionalShares.length) {
    push("REGION_CLIENT_REQUIRED", "graph.nodes", "Exactly one client per regional share is required.");
  }
  for (let i = 0; i < s.graph.nodes.length; i++) {
    const n = s.graph.nodes[i];
    if (n.type === "replica" && nodes.get(n.primaryNodeId)?.type !== "db") {
      push("REPLICA_PRIMARY_INVALID", `graph.nodes.${i}.primaryNodeId`, `Replica "${n.id}" must reference the primary db.`);
    }
    if (n.type === "connection_pool" && nodes.get(n.targetDbNodeId)?.type !== "db") {
      push(
        "POOL_TARGET_MUST_BE_DB",
        `graph.nodes.${i}.targetDbNodeId`,
        `Connection pool "${n.id}" targetDbNodeId must reference the primary db.`,
      );
    }
  }

  const opIdList = s.workload.operations.map((o) => o.id);
  if (new Set(opIdList).size !== opIdList.length) {
    push("DUPLICATE_OPERATION_ID", "workload.operations", "Operation IDs must be unique.");
  }
  const opIds = new Set(opIdList);
  const opKind = new Map(s.workload.operations.map((o) => [o.id, o.kind]));
  const edgePairs = new Set<string>();
  for (let i = 0; i < s.graph.edges.length; i++) {
    const e = s.graph.edges[i];
    claim(e.id, `graph.edges.${i}.id`);
    const from = nodes.get(e.from);
    const to = nodes.get(e.to);
    if (!from || !to) {
      push("EDGE_UNKNOWN_NODE", `graph.edges.${i}`, `Edge "${e.id}" references an unknown node.`);
      continue;
    }
    if (from.type === "client" || to.type === "client") {
      push("CLIENT_EDGE_FORBIDDEN", `graph.edges.${i}`, "Client nodes use routing[], never graph.edges[].");
    }
    if (e.from === e.to) push("SELF_EDGE_FORBIDDEN", `graph.edges.${i}`, "Self-edges are not permitted.");
    if (LEAF_NODE_TYPES.has(from.type)) {
      push("LEAF_OUTGOING_EDGE_FORBIDDEN", `graph.edges.${i}`, `Leaf node "${from.id}" (${from.type}) cannot have outgoing edges.`);
    }
    const pair = `${e.from}>${e.to}`;
    if (edgePairs.has(pair)) push("DUPLICATE_EDGE", `graph.edges.${i}`, `Duplicate edge "${e.from} -> ${e.to}".`);
    edgePairs.add(pair);
    if (new Set(e.operationIds).size !== e.operationIds.length) {
      push("EDGE_DUPLICATE_OPERATION", `graph.edges.${i}.operationIds`, `Edge "${e.id}" lists duplicate operations.`);
    }
    if (e.mode === "async" && to.type !== "queue") {
      push("ASYNC_TARGET_MUST_BE_QUEUE", `graph.edges.${i}.mode`, "Async edges may only target a queue node.");
    }
    if (e.mode !== "async" && to.type === "queue") {
      push("QUEUE_INCOMING_MUST_BE_ASYNC", `graph.edges.${i}.mode`, "Edges targeting a queue must use async mode.");
    }
    if (from.type === "queue" && (to.type !== "worker" || e.mode !== "sync" || e.dispatch !== "all")) {
      push("QUEUE_OUTGOING_INVALID", `graph.edges.${i}`, "Queue outgoing edges must be sync/all to a worker.");
    }
    if (to.type === "worker" && from.type !== "queue") {
      push("WORKER_INCOMING_MUST_BE_QUEUE", `graph.edges.${i}`, "Workers may only consume from a queue.");
    }
    if (to.type === "connection_pool" && e.mode !== "sync") {
      push("POOL_INCOMING_SYNC_ONLY", `graph.edges.${i}.mode`, `Incoming edge to connection pool "${to.id}" must be sync.`);
    }
    if (from.type === "connection_pool" && to.type === "connection_pool") {
      push("POOL_CHAINING_FORBIDDEN", `graph.edges.${i}`, "Chaining connection_pool to connection_pool is forbidden.");
    }
    if (e.dispatch === "all" && e.weight !== 1) {
      push("FANOUT_WEIGHT_MUST_BE_1", `graph.edges.${i}.weight`, 'Fanout edges with dispatch "all" must have weight 1.');
    }
    for (const oid of e.operationIds) {
      if (!opIds.has(oid)) push("EDGE_UNKNOWN_OPERATION", `graph.edges.${i}.operationIds`, `Unknown operation "${oid}".`);
      if (to.type === "replica" && opKind.get(oid) === "write") {
        push("REPLICA_WRITE_FORBIDDEN", `graph.edges.${i}.operationIds`, `Replica "${to.id}" cannot serve write operation "${oid}".`);
      }
    }
  }

  // Worker, queue, and per-operation dispatch invariants (mirrors component-input.ts:243-276)
  for (const n of s.graph.nodes) {
    if (n.type === "worker" && s.graph.edges.filter((e) => e.to === n.id).length !== 1) {
      push("WORKER_QUEUE_COUNT_INVALID", "graph.edges", `Worker "${n.id}" must consume from exactly one queue.`);
    }
    if (n.type === "queue") {
      const consumers = s.graph.edges.filter((e) => e.from === n.id);
      if (consumers.length !== 1) {
        push("QUEUE_CONSUMER_COUNT_INVALID", "graph.edges", `Queue "${n.id}" must have exactly one worker consumer edge.`);
      } else {
        const queuedOps = s.graph.edges.filter((e) => e.to === n.id).flatMap((e) => e.operationIds);
        const missing = queuedOps.find((op) => !consumers[0].operationIds.includes(op));
        if (missing) {
          push("QUEUE_CONSUMER_OPERATION_MISSING", "graph.edges", `Queue "${n.id}" consumer must include queued operation "${missing}".`);
        }
      }
    }
    if (n.type === "connection_pool") {
      const outEdges = s.graph.edges.filter((e) => e.from === n.id);
      if (
        outEdges.length !== 1 ||
        outEdges[0].to !== n.targetDbNodeId ||
        outEdges[0].mode !== "sync" ||
        outEdges[0].dispatch !== "all" ||
        outEdges[0].weight !== 1
      ) {
        push(
          "POOL_SINGLE_DB_EDGE_REQUIRED",
          "graph.edges",
          `Connection pool "${n.id}" must have exactly one sync/all (weight 1) outgoing edge to its targetDbNodeId "${n.targetDbNodeId}".`,
        );
      } else {
        const incomingOps = s.graph.edges.filter((e) => e.to === n.id).flatMap((e) => e.operationIds);
        const missingOp = incomingOps.find((op) => !outEdges[0].operationIds.includes(op));
        if (missingOp) {
          push(
            "POOL_EDGE_OPS_INCOMPLETE",
            "graph.edges",
            `Connection pool "${n.id}" outgoing DB edge must cover incoming operation "${missingOp}".`,
          );
        }
      }
    }
    for (const op of opIdList) {
      const out = s.graph.edges.filter((e) => e.from === n.id && e.operationIds.includes(op));
      if (out.length > 0) {
        const sameDispatch = out.every((e) => e.dispatch === out[0].dispatch);
        const weightSumOk = out[0].dispatch !== "weighted_one" || out.reduce((sum, e) => sum + e.weight, 0) === 10000;
        if (!sameDispatch || !weightSumOk) {
          push(
            "DISPATCH_INCONSISTENT",
            "graph.edges",
            `Outgoing edges from "${n.id}" for operation "${op}" must use consistent dispatch (weighted_one weights must sum to 10,000).`,
          );
        }
      }
    }
  }

  if (hasGraphCycle(s.graph.nodes, s.graph.edges)) {
    push("GRAPH_CYCLE_DETECTED", "graph.edges", "Architecture graph must be acyclic.");
  }

  // Regional shares, operation shares, retry rules, and schedule span
  const shareRegions = s.workload.regionalShares.map((r) => r.region);
  if (
    new Set(shareRegions).size !== shareRegions.length ||
    shareRegions.length !== s.regions.length ||
    shareRegions.some((r) => !activeRegions.has(r))
  ) {
    push("REGIONAL_SHARES_MISMATCH", "workload.regionalShares", "One unique regional share per active region is required.");
  }
  if (s.workload.regionalShares.reduce((sum, r) => sum + r.shareBps, 0) !== 10000) {
    push("REGIONAL_SHARES_INVALID", "workload.regionalShares", "Regional traffic shares must sum to 10,000 bps.");
  }
  if (s.workload.operations.reduce((sum, o) => sum + o.shareBps, 0) !== 10000) {
    push("OPERATION_SHARES_INVALID", "workload.operations", "Operation shares must sum to 10,000 bps.");
  }
  const drainMs = s.workload.drainSeconds * 1000;
  for (let i = 0; i < s.workload.operations.length; i++) {
    const o = s.workload.operations[i];
    if (o.deadlineMs > drainMs) {
      push("DEADLINE_EXCEEDS_DRAIN", `workload.operations.${i}.deadlineMs`, `Operation "${o.id}" deadline (${o.deadlineMs} ms) exceeds drain window (${drainMs} ms).`);
    }
    if (o.retry.maxAttempts > 1 && !o.idempotent) {
      push("NON_IDEMPOTENT_RETRY", `workload.operations.${i}.retry`, `Operation "${o.id}" must be idempotent when maxAttempts > 1.`);
    }
    if (o.retry.baseBackoffMs > o.retry.maxBackoffMs) {
      push("RETRY_BACKOFF_INVALID", `workload.operations.${i}.retry`, `Operation "${o.id}" baseBackoffMs cannot exceed maxBackoffMs.`);
    }
  }
  const sched = s.workload.schedule;
  if (
    sched[0].atSeconds !== 0 ||
    sched[sched.length - 1].atSeconds !== s.workload.durationSeconds ||
    sched.some((k, idx) => idx > 0 && k.atSeconds <= sched[idx - 1].atSeconds)
  ) {
    push("SCHEDULE_INVALID", "workload.schedule", "Workload schedule must be strictly increasing from 0 to durationSeconds.");
  }

  // Network matrix uniqueness, active membership, and completeness
  const netPairList = s.network.map((l) => `${l.from}>${l.to}`);
  if (new Set(netPairList).size !== netPairList.length) {
    push("NETWORK_PAIR_DUPLICATE", "network", "Duplicate directed network links are forbidden.");
  }
  if (s.network.some((l) => !activeRegions.has(l.from) || !activeRegions.has(l.to))) {
    push("NETWORK_PAIR_INACTIVE", "network", "Network links may only reference active regions.");
  }
  const netPairs = new Set(netPairList);
  for (const a of s.regions) {
    for (const b of s.regions) {
      if (!netPairs.has(`${a}>${b}`)) {
        push("NETWORK_PAIR_MISSING", "network", `Missing directed network link ${a} -> ${b}.`);
      }
    }
  }

  // Routing uniqueness, completeness, and candidate eligibility (mirrors regional-input.ts:98-132)
  const routeKeyList = s.routing.map((r) => `${r.originRegion}>${r.operationId}`);
  if (new Set(routeKeyList).size !== routeKeyList.length) {
    push("DUPLICATE_ROUTE", "routing", "Routes must be unique per (originRegion, operationId).");
  }
  const routeKeySet = new Set(routeKeyList);
  for (const region of s.regions) {
    for (const opId of opIdList) {
      if (!routeKeySet.has(`${region}>${opId}`)) {
        push("MISSING_ROUTE", "routing", `Missing route for region "${region}" and operation "${opId}".`);
      }
    }
  }
  const ENTRY_TYPES = new Set<RegionLabNodeType>(["app", "lb", "gateway"]);
  for (let i = 0; i < s.routing.length; i++) {
    const r = s.routing[i];
    if (!activeRegions.has(r.originRegion) || !opIds.has(r.operationId)) {
      push("ROUTE_UNKNOWN_TARGET", `routing.${i}`, `Route references unknown origin "${r.originRegion}" or operation "${r.operationId}".`);
    }
    const candidates = [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds];
    if (new Set(candidates).size !== candidates.length) {
      push("DUPLICATE_ROUTE_CANDIDATE", `routing.${i}`, `Route "${r.originRegion}/${r.operationId}" repeats a candidate entry node.`);
    }
    const prim = nodes.get(r.primaryEntryNodeId);
    if (!prim || !ENTRY_TYPES.has(prim.type)) {
      push("ROUTING_ENTRY_INVALID", `routing.${i}.primaryEntryNodeId`, `Route primary "${r.primaryEntryNodeId}" must be an app, lb, or gateway.`);
    }
    for (const fb of r.fallbackEntryNodeIds) {
      const fNode = nodes.get(fb);
      if (!fNode || !ENTRY_TYPES.has(fNode.type)) {
        push("ROUTING_FALLBACK_INVALID", `routing.${i}.fallbackEntryNodeIds`, `Route fallback "${fb}" must be an app, lb, or gateway.`);
      }
    }
  }

  // Reachability and synchronous data-path checks (mirrors component-input.ts:291-325)
  const reached = new Set<string>();
  const walk = (nid: string) => {
    if (reached.has(nid)) return;
    reached.add(nid);
    for (const e of s.graph.edges) {
      if (e.from === nid) walk(e.to);
    }
  };
  for (const n of s.graph.nodes) {
    if (n.type === "client" && activeRegions.has(n.region)) reached.add(n.id);
  }
  for (const r of s.routing) {
    for (const candidate of [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds]) {
      if (nodes.has(candidate)) walk(candidate);
    }
  }
  for (const n of s.graph.nodes) {
    if (n.type === "replica" && reached.has(n.primaryNodeId)) reached.add(n.id);
  }
  for (let i = 0; i < s.graph.nodes.length; i++) {
    const n = s.graph.nodes[i];
    if (!reached.has(n.id)) {
      push(
        "UNREACHABLE_COMPONENT",
        `graph.nodes.${i}`,
        `Component "${n.label}" (${n.id}) is unreachable from any route entry; connect it before saving or running.`,
      );
    }
  }

  const hasSyncDataPath = (at: string, op: string, seen = new Set<string>()): boolean => {
    if (seen.has(at)) return false;
    seen.add(at);
    const n = nodes.get(at);
    if (n?.type === "db" || n?.type === "replica") return true;
    return s.graph.edges
      .filter((e) => e.from === at && e.mode === "sync" && e.operationIds.includes(op))
      .some((e) => hasSyncDataPath(e.to, op, new Set(seen)));
  };
  for (let i = 0; i < s.routing.length; i++) {
    const r = s.routing[i];
    for (const candidate of [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds]) {
      if (nodes.has(candidate) && !hasSyncDataPath(candidate, r.operationId)) {
        push(
          "MISSING_SYNC_DATA_PATH",
          `routing.${i}`,
          `Entry "${candidate}" for operation "${r.operationId}" needs a synchronous path to a db or replica.`,
        );
      }
    }
  }

  // Regional targets uniqueness & active check
  const targetRegions = s.targets.perRegion.map((t) => t.region);
  if (new Set(targetRegions).size !== targetRegions.length || targetRegions.some((r) => !activeRegions.has(r))) {
    push("REGIONAL_TARGET_INVALID", "targets.perRegion", "Regional targets must be unique and reference active regions.");
  }

  // Outage checks
  if (s.outage) {
    claim(s.outage.id, "outage.id");
    if (!activeRegions.has(s.outage.region)) {
      push("OUTAGE_REGION_INACTIVE", "outage.region", `Outage region "${s.outage.region}" is not active.`);
    }
    if (s.outage.startSeconds + s.outage.durationSeconds > s.workload.durationSeconds) {
      push("OUTAGE_WINDOW_EXCEEDED", "outage", "Outage startSeconds + durationSeconds must fit within durationSeconds.");
    }
    if (new Set(s.outage.affectedNodeIds).size !== s.outage.affectedNodeIds.length) {
      push("OUTAGE_DUPLICATE_NODE", "outage.affectedNodeIds", "Outage affectedNodeIds cannot contain duplicates.");
    }
    for (const nid of s.outage.affectedNodeIds) {
      const target = nodes.get(nid);
      if (!target) {
        push("OUTAGE_UNKNOWN_NODE", "outage.affectedNodeIds", `Outage references unknown node "${nid}".`);
      } else if (target.type === "connection_pool") {
        push(
          "POOL_OUTAGE_TARGET_FORBIDDEN",
          "outage.affectedNodeIds",
          `Connection pool "${nid}" cannot be targeted by an application_deployment outage.`,
        );
      } else if (!OUTAGE_ELIGIBLE_TYPES.has(target.type)) {
        push("OUTAGE_TARGET_INELIGIBLE", "outage.affectedNodeIds", `Node "${nid}" (${target.type}) is not outage-eligible.`);
      } else if (target.region !== s.outage.region) {
        push("OUTAGE_NODE_REGION_MISMATCH", "outage.affectedNodeIds", `Outage node "${nid}" is in ${target.region}, not ${s.outage.region}.`);
      }
    }
  } else if (s.runOptions.mode !== "baseline") {
    push("OUTAGE_REQUIRED_FOR_MODE", "runOptions.mode", `Run mode "${s.runOptions.mode}" requires an enabled outage plan.`);
  }

  // V2 Circuit breaker topology & scope validation (enforced on ALL declared breakers, even enabled: false)
  if (s.schemaVersion === 2 && s.extensions?.circuitBreakers) {
    const breakers = s.extensions.circuitBreakers;
    if (breakers.length > M3B_BREAKER_LIMITS.maxBreakers) {
      push(
        "BREAKER_MAX_COUNT_EXCEEDED",
        "extensions.circuitBreakers",
        `At most ${M3B_BREAKER_LIMITS.maxBreakers} circuit breakers are permitted per scenario.`,
      );
    }
    const edgeMap = new Map(s.graph.edges.map((e) => [e.id, e]));
    const coveredEdgeOps = new Set<string>();
    for (let i = 0; i < breakers.length; i++) {
      const b = breakers[i];
      claim(b.id, `extensions.circuitBreakers.${i}.id`);
      const edge = edgeMap.get(b.scope.edgeId);
      if (!edge) {
        push(
          "BREAKER_UNKNOWN_EDGE",
          `extensions.circuitBreakers.${i}.scope.edgeId`,
          `Circuit breaker "${b.id}" references unknown edge "${b.scope.edgeId}".`,
        );
        continue;
      }
      if (edge.mode !== "sync") {
        push(
          "BREAKER_ASYNC_EDGE_FORBIDDEN",
          `extensions.circuitBreakers.${i}.scope.edgeId`,
          `Circuit breaker "${b.id}" cannot attach to async edge "${edge.id}".`,
        );
      }
      const fromNode = nodes.get(edge.from);
      const toNode = nodes.get(edge.to);
      if (fromNode?.type === "queue" && toNode?.type === "worker") {
        push(
          "BREAKER_QUEUE_WORKER_FORBIDDEN",
          `extensions.circuitBreakers.${i}.scope.edgeId`,
          `Circuit breaker "${b.id}" cannot attach to queue->worker edge "${edge.id}".`,
        );
      }
      for (const opId of b.scope.operationIds) {
        if (!edge.operationIds.includes(opId)) {
          push(
            "BREAKER_UNKNOWN_OPERATION",
            `extensions.circuitBreakers.${i}.scope.operationIds`,
            `Circuit breaker "${b.id}" operation "${opId}" is not carried by edge "${edge.id}".`,
          );
        }
        const scopeKey = `${edge.id}>${opId}`;
        if (coveredEdgeOps.has(scopeKey)) {
          push(
            "BREAKER_OVERLAPPING_SCOPE",
            `extensions.circuitBreakers.${i}.scope.operationIds`,
            `Multiple circuit breakers cover edge "${edge.id}" and operation "${opId}".`,
          );
        }
        coveredEdgeOps.add(scopeKey);
      }
    }
  }

  // V2 Shared retry budget validation (enforced on ALL declared budgets, even enabled: false)
  if (s.schemaVersion === 2 && s.extensions?.retryBudgets) {
    const budgets = s.extensions.retryBudgets;
    if (budgets.length > M3C_RETRY_LIMITS.maxBudgets) {
      push(
        "RETRY_MAX_COUNT_EXCEEDED",
        "extensions.retryBudgets",
        `At most ${M3C_RETRY_LIMITS.maxBudgets} retry budgets are permitted per scenario.`,
      );
    }
    const seenScopes = new Set<string>();
    for (let i = 0; i < budgets.length; i++) {
      const rb = budgets[i];
      claim(rb.id, `extensions.retryBudgets.${i}.id`);
      if (rb.initialTokens > rb.burstAllowance) {
        push(
          "RETRY_INITIAL_EXCEEDS_BURST",
          `extensions.retryBudgets.${i}.initialTokens`,
          `Retry budget "${rb.id}" initialTokens cannot exceed burstAllowance.`,
        );
      }
      const scopeKey = getRetryBudgetScopeKey(rb.scope);
      if (seenScopes.has(scopeKey)) {
        push(
          "RETRY_DUPLICATE_SCOPE",
          `extensions.retryBudgets.${i}.scope`,
          `Multiple retry budgets target the same scope "${scopeKey}".`,
        );
      }
      seenScopes.add(scopeKey);
      if (rb.scope.kind === "region" && !activeRegions.has(rb.scope.region)) {
        push(
          "RETRY_INACTIVE_REGION",
          `extensions.retryBudgets.${i}.scope.region`,
          `Retry budget "${rb.id}" references inactive region "${rb.scope.region}".`,
        );
      }
      if (rb.scope.kind === "operation" && !opIds.has(rb.scope.operationId)) {
        push(
          "RETRY_UNKNOWN_OPERATION",
          `extensions.retryBudgets.${i}.scope.operationId`,
          `Retry budget "${rb.id}" references unknown operation "${rb.scope.operationId}".`,
        );
      }
    }
  }

  if(s.schemaVersion === 2 && s.extensions?.dnsFailover){const d=s.extensions.dnsFailover;for(const c of d.cohorts)claim(c.id,"extensions.dnsFailover.cohorts");for(const issue of dnsTopologyIssues(d,s.regions))push(issue,"extensions.dnsFailover",issue);}
  if(s.schemaVersion === 2) { const targets=new Set<string>(); for(const a of s.extensions?.autoscaleControllers ?? []) { claim(a.id,"extensions.autoscaleControllers");const n=s.graph.nodes.find(n=>n.id===a.targetNodeId);if(!n || !(AUTOSCALE_TARGETS as readonly string[]).includes(n.type)) push("AUTOSCALE_TARGET_NOT_SCALABLE","extensions.autoscaleControllers","Choose a scalable deployment.");if(targets.has(a.targetNodeId))push("AUTOSCALE_DUPLICATE_TARGET","extensions.autoscaleControllers","Only one controller per deployment.");targets.add(a.targetNodeId);if(!n || n.type === "client" || a.minReplicas > a.maxReplicas || n.replicas < a.minReplicas || n.replicas > a.maxReplicas)push("AUTOSCALE_REPLICA_BOUNDS","extensions.autoscaleControllers","Replica bounds must contain the initial deployment.");} }
  return errors.length === 0 ? { ok: true, scenario: s, errors: [] } : { ok: false, errors };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(rec)
        .sort()
        .map((k) => [k, canonicalize(rec[k])]),
    );
  }
  return value;
}

/** Deterministic key-sorted JSON serialization resilient to PostgreSQL jsonb key reordering. */
export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

/**
 * Strips strictly visual fields (labels, x/y coordinates, network provenance, V2 editorLayout)
 * per M2 contract §2.4 & M3a contract so layout-only edits produce identical numerical fingerprints.
 */
export function stripVisualMetadata(scenario: RegionLabScenario): unknown {
  const base: Record<string, unknown> = {
    schemaVersion: scenario.schemaVersion,
    engineContract: scenario.engineContract,
    regions: scenario.regions,
    profiles: scenario.profiles.map((p) => ({
      id: p.id,
      version: p.version,
      origin: p.origin,
      provenance: p.provenance,
      component: p.component,
      properties: p.properties,
    })),
    graph: {
      nodes: scenario.graph.nodes.map((n) => {
        const copy: Record<string, unknown> = { ...n };
        delete copy.label;
        delete copy.x;
        delete copy.y;
        return copy;
      }),
      edges: scenario.graph.edges,
    },
    network: scenario.network.map((l) => ({
      from: l.from,
      to: l.to,
      oneWayDelay: l.oneWayDelay,
      bandwidthMbps: l.bandwidthMbps,
    })),
    routing: scenario.routing,
    workload: {
      ...scenario.workload,
      operations: scenario.workload.operations.map((op) => {
        const copy: Record<string, unknown> = { ...op };
        delete copy.label;
        return copy;
      }),
    },
    outage: scenario.outage,
    targets: scenario.targets,
    runOptions: scenario.runOptions,
  };
  if (scenario.schemaVersion === 2 && scenario.extensions) {
    const hasNonEmptyExt =
      (scenario.extensions.circuitBreakers?.length ?? 0) > 0 ||
      (scenario.extensions.retryBudgets?.length ?? 0) > 0 ||
      (scenario.extensions.autoscaleControllers?.length ?? 0) > 0 ||
      (scenario.extensions.dnsFailover !== undefined && scenario.extensions.dnsFailover !== null);
    if (hasNonEmptyExt) {
      const extCopy: Record<string, unknown> = { ...scenario.extensions };
      if (scenario.extensions.circuitBreakers) {
        extCopy.circuitBreakers = [...scenario.extensions.circuitBreakers]
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .map((b) => {
            const copy: Record<string, unknown> = {
              ...b,
              scope: {
                ...b.scope,
                operationIds: [...b.scope.operationIds].sort(),
              },
              countedFailures: [...b.countedFailures].sort(),
            };
            delete copy.label;
            return copy;
          });
      }
      if(scenario.extensions.dnsFailover)extCopy.dnsFailover={...scenario.extensions.dnsFailover,cohorts:[...scenario.extensions.dnsFailover.cohorts].sort((a,b)=>a.id<b.id?-1:1)};
      if (scenario.extensions.autoscaleControllers) {extCopy.autoscaleControllers=[...scenario.extensions.autoscaleControllers].sort((a,b)=>a.id<b.id?-1:1).map(({label: _label,...a})=>{void _label;return a;});}
      if (scenario.extensions.retryBudgets) {
        extCopy.retryBudgets = [...scenario.extensions.retryBudgets]
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .map((rb) => {
            const copy: Record<string, unknown> = { ...rb };
            delete copy.label;
            return copy;
          });
      }
      base.extensions = extCopy;
    }
  }
  return canonicalize(base);
}

export interface PoolCrossRegionHopInfo {
  hasCrossRegionHop: boolean;
  callerRegions: Region[];
  dbRegion: Region | null;
}

/** Non-blocking UD-06 informational badge helper for connection_pool cross-region hops. */
export function getPoolCrossRegionHopInfo(
  scenario: RegionLabScenario,
  poolNodeId: string,
): PoolCrossRegionHopInfo {
  const nodes = new Map(scenario.graph.nodes.map((n) => [n.id, n]));
  const pool = nodes.get(poolNodeId);
  if (!pool || pool.type !== "connection_pool") {
    return { hasCrossRegionHop: false, callerRegions: [], dbRegion: null };
  }
  const db = nodes.get(pool.targetDbNodeId);
  const dbRegion = db?.region ?? null;
  const callerRegions = Array.from(
    new Set(
      scenario.graph.edges
        .filter((e) => e.to === pool.id)
        .map((e) => nodes.get(e.from)?.region)
        .filter((r): r is Region => Boolean(r && r !== pool.region)),
    ),
  );
  const hasCrossRegionHop = callerRegions.length > 0 || (dbRegion !== null && dbRegion !== pool.region);
  return { hasCrossRegionHop, callerRegions, dbRegion };
}

/** Deterministic dual 32-bit FNV-1a hex fingerprint for synchronous client-side numerical-identity checks. */
export function computeNumericalFingerprint(scenario: RegionLabScenario): string {
  const payload = JSON.stringify(stripVisualMetadata(scenario));
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}
