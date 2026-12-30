import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DEFAULT_AUTOSCALE,
  DEFAULT_CIRCUIT_BREAKER,
  DEFAULT_CONNECTION_POOL_PROPERTIES,
  autoscaleInputSchema,
} from "@/modules/region-lab/engine/v2/scenario-v2";
import { defaultDns } from "@/modules/region-lab/engine/v2/dns-contract";
import { regionalFixture } from "@/modules/region-lab/engine/regional.fixture";
export function buildV1Scenario() {
  const s = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../docs/region-lab/examples.json"),
      "utf8",
    ),
  ).baseline;
  s.profiles.forEach((p: any) => (p.origin = "custom"));
  s.workload.arrival = "constant_rate";
  s.workload.baselineRps = 2;
  s.workload.warmupSeconds = 0;
  s.workload.durationSeconds = 10;
  s.workload.schedule = [
    { atSeconds: 0, multiplier: 1 },
    { atSeconds: 10, multiplier: 1 },
  ];
  s.runOptions = { mode: "baseline", seed: 101, repetitions: 1 };
  return s;
}

export function buildAllFiveV2Scenario(opts?: {
  dnsEnabled?: boolean;
  baselineRps?: number;
  seed?: number;
  mode?: "baseline" | "paired";
}) {
  const i = regionalFixture();
  i.workload.durationMs = 10000;
  i.workload.warmupMs = 0;
  i.workload.drainMs = 5000;
  i.workload.schedule = [
    { atMs: 0, multiplier: 1 },
    { atMs: 10000, multiplier: 1 },
  ];
  i.workload.baselineRps = opts?.baselineRps ?? 10;

  const app = i.nodes.find((n) => n.id === "app") as any;
  app.replicas = 1;
  app.properties.serviceSlotsPerReplica = 2;
  app.properties.serviceTime = { kind: "constant", valueMs: 30 };
  app.properties.waitingCapacity = 20;

  const profiles = i.nodes
    .filter((n) => n.type !== "client")
    .map((n: any) => ({
      id: "p_" + n.id,
      version: 1,
      label: n.id,
      origin: "custom",
      provenance: "M6 E2E V2 fixture; uncalibrated assumption",
      component: n.type,
      properties: n.properties,
    }));

  profiles.push({
    id: "p_pool",
    version: 1,
    label: "DB Connection Pool",
    origin: "custom",
    provenance: "M6 E2E V2 fixture; uncalibrated assumption",
    component: "connection_pool",
    properties: {
      ...DEFAULT_CONNECTION_POOL_PROPERTIES,
      maxConnections: 4,
      initialReadyConnections: 2,
      acquireTimeoutMs: 100,
    },
  });

  const nodes: any[] = i.nodes.map((n: any, idx: number) => ({
    id: n.id,
    type: n.type,
    region: n.region,
    label: n.id,
    x: idx * 200,
    y: 0,
    ...(n.type === "client"
      ? {}
      : {
          profileId: "p_" + n.id,
          profileVersion: 1,
          replicas: n.replicas,
          ...(n.primaryNodeId ? { primaryNodeId: n.primaryNodeId } : {}),
        }),
  }));

  nodes.push({
    id: "pool",
    type: "connection_pool",
    region: "us-east",
    label: "DB Pool",
    x: 500,
    y: 100,
    replicas: 1,
    profileId: "p_pool",
    profileVersion: 1,
    targetDbNodeId: "db",
  });

  const edges: any[] = i.edges.map(({ oneWayDelayMs: _delay, ...e }) => {
    void _delay;
    return { ...e };
  });
  const toDb = edges.filter((e) => e.to === "db");
  const templateEdge = { ...toDb[0] };
  toDb.forEach((e) => (e.to = "pool"));
  edges.push({
    ...templateEdge,
    id: "pool_db",
    from: "pool",
    to: "db",
  });

  const { label: _l, ...autoBase } = DEFAULT_AUTOSCALE;
  void _l;
  const autoscaleCfg = autoscaleInputSchema.parse({
    ...autoBase,
    id: "as_app",
    targetNodeId: "app",
    evaluationIntervalMs: 1000,
    metricWindowMs: 1000,
    scaleUpStabilizationMs: 0,
    scaleDownStabilizationMs: 0,
    maxReplicas: 4,
    targetUtilization: 0.5,
    startupReadinessMs: { kind: "constant", valueMs: 500 },
  });

  const dns = defaultDns(["us-east", "eu-west"]);
  dns.enabled = opts?.dnsEnabled ?? true;

  return {
    schemaVersion: 2,
    engineContract: "region-lab-event-v2-draft",
    regions: ["us-east", "eu-west"],
    profiles,
    graph: { nodes, edges },
    network: i.network,
    routing: i.routing,
    workload: {
      baselineRps: i.workload.baselineRps,
      arrival: i.workload.arrival,
      durationSeconds: 10,
      warmupSeconds: 0,
      drainSeconds: 5,
      schedule: [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ],
      regionalShares: i.workload.origins.map((o) => ({
        region: o.id,
        shareBps: o.shareBps,
      })),
      operations: i.workload.operations.map((o) => ({ ...o, label: o.id })),
    },
    outage: null,
    targets: { ...i.targets, perRegion: [] },
    runOptions: {
      seed: opts?.seed ?? 6101,
      mode: opts?.mode ?? "baseline",
      repetitions: 1,
    },
    extensions: {
      circuitBreakers: [
        {
          ...DEFAULT_CIRCUIT_BREAKER,
          id: "cb_pool",
          label: "Pool breaker",
          enabled: true,
          scope: {
            kind: "edge",
            edgeId: toDb[0].id,
            operationIds: ["browse"],
          },
          minimumSamples: 2,
          openDurationMs: 500,
          halfOpenMaxProbes: 1,
          halfOpenSuccessesToClose: 1,
        },
      ],
      retryBudgets: [
        {
          id: "rb_global",
          label: "Global retry budget",
          enabled: true,
          scope: { kind: "global" },
          maxRetryRatio: 0.2,
          burstAllowance: 20,
          initialTokens: 20,
          minRetriesPerSecond: 0,
          jitterStrategy: "full",
        },
      ],
      autoscaleControllers: [
        {
          ...autoscaleCfg,
          label: "Scale app",
          enabled: true,
        },
      ],
      dnsFailover: dns,
    },
  };
}

/** Adversarial bodies accepted by the transport DTO, then rejected by their intended policy gate. */
export function buildM6AdversarialScenarios() {
  const huge = buildAllFiveV2Scenario();
  huge.profiles[0].properties.__oversize_padding = '';
  const paddingBytes = 90 * 1024 + 1024 - Buffer.byteLength(JSON.stringify(huge));
  if(paddingBytes < 1) throw Error('Unexpected oversized baseline fixture');
  huge.profiles[0].properties.__oversize_padding = 'x'.repeat(paddingBytes);

  const tampered = buildAllFiveV2Scenario();
  const appProfile = tampered.profiles.find(p=>p.component === 'app')!;
  const oldId = appProfile.id;
  appProfile.origin = 'reference';
  appProfile.id = 'sf_region_app';
  appProfile.properties.serviceTime = {kind:'constant',valueMs:999};
  for(const node of tampered.graph.nodes) {
    if('profileId' in node && node.profileId === oldId) node.profileId = appProfile.id;
  }

  const storm = buildAllFiveV2Scenario({baselineRps:20000}); // Valid raw RPS; expanded work still exceeds 2,000,000 events.
  storm.workload.durationSeconds = 300;
  storm.workload.schedule = [{atSeconds:0,multiplier:10},{atSeconds:300,multiplier:10}];

  const badPool = buildAllFiveV2Scenario();
  const pool = badPool.graph.nodes.find((node:any)=>node.type === 'connection_pool')!;
  (pool as any).targetDbNodeId = 'nonexistent_db';
  return {huge,tampered,storm,badPool};
}
