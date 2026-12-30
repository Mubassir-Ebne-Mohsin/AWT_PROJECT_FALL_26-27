import {
  DEFAULT_CONNECTION_POOL_PROPERTIES,
  DEFAULT_CIRCUIT_BREAKER,
} from "@/modules/region-lab/engine/v2/scenario-v2";
import { DnsFailover } from "@/modules/region-lab/engine/v2/dns-failover";
import { defaultDns } from "@/modules/region-lab/engine/v2/dns-contract";
import { RegionResults } from "@/modules/region-lab/results/region-results.service";
import { regionalFixture } from "@/modules/region-lab/engine/regional.fixture";
import {
  DEFAULT_AUTOSCALE,
  autoscaleInputSchema,
  adaptRegionalScenarioV2,
  estimateRegionalEventsV2,
} from "@/modules/region-lab/engine/v2/scenario-v2";
import {
  simulateRegionLabScenarioV2,
  simulateRegionalV2,
} from "@/modules/region-lab/engine/v2/regional-engine-v2";
import { frozenSnapshot } from "@/modules/region-lab/region-policy";
import { validateRegionResult } from "@/modules/region-lab/worker/region-result";
import {
  createCapture,
  RESULT_FORMAT_V3,
} from "@/modules/region-lab/results/result-codec";
function config(patch: Record<string, unknown> = {}) {
  const { label, ...base } = DEFAULT_AUTOSCALE;
  void label;
  return autoscaleInputSchema.parse({
    ...base,
    id: "as_app",
    targetNodeId: "app",
    evaluationIntervalMs: 1000,
    metricWindowMs: 1000,
    scaleUpStabilizationMs: 0,
    scaleDownStabilizationMs: 0,
    startupReadinessMs: { kind: "constant", valueMs: 1000 },
    ...patch,
  });
}
function scenario(enabled = true): any {
  const i = regionalFixture();
  i.workload.durationMs = 10000;
  i.workload.warmupMs = 0;
  i.workload.drainMs = 5000;
  i.workload.schedule = [
    { atMs: 0, multiplier: 1 },
    { atMs: 10000, multiplier: 1 },
  ];
  i.workload.baselineRps = 20;
  const app = i.nodes.find((n) => n.id === "app") as any;
  app.replicas = 1;
  app.properties.serviceSlotsPerReplica = 1;
  app.properties.serviceTime = { kind: "constant", valueMs: 150 };
  app.properties.waitingCapacity = 20;
  return {
    schemaVersion: 2,
    engineContract: "region-lab-event-v2-draft",
    regions: ["us-east", "eu-west"],
    profiles: i.nodes
      .filter((n) => n.type !== "client")
      .map((n: any) => ({
        id: "p_" + n.id,
        version: 1,
        label: n.id,
        origin: "custom",
        provenance: "Analytical M3d test; not measured",
        component: n.type,
        properties: n.properties,
      })),
    graph: {
      nodes: i.nodes.map((n: any, j: number) => ({
        id: n.id,
        type: n.type,
        region: n.region,
        label: n.id,
        x: j * 200,
        y: 0,
        ...(n.type === "client"
          ? {}
          : {
              profileId: "p_" + n.id,
              profileVersion: 1,
              replicas: n.replicas,
              ...(n.primaryNodeId ? { primaryNodeId: n.primaryNodeId } : {}),
            }),
      })),
      edges: i.edges.map(({ oneWayDelayMs: _delay, ...e }) => {
        void _delay;
        return e;
      }),
    },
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
    runOptions: { seed: i.seed, mode: "baseline", repetitions: 1 },
    extensions: {
      autoscaleControllers: [
        {
          ...config({ enabled, maxReplicas: 4, targetUtilization: 0.5 }),
          label: "App autoscaler",
        },
      ],
    },
  };
}
function wire(s: any) {
  const capture = createCapture(s.workload.durationSeconds * 1000, RESULT_FORMAT_V3);
  let simulated!: ReturnType<typeof simulateRegionLabScenarioV2>;
  expect(() => { simulated = simulateRegionLabScenarioV2(s, { onSamples: capture.onSamples, onRootEvent: capture.onRootEvent }); }).not.toThrow();
  return { ...simulated, wireVersion: RESULT_FORMAT_V3, telemetry: { executions: capture.executions } };
}
function dnsScenario(): any {
  const s = scenario(false);
  delete s.extensions.autoscaleControllers;
  const d = defaultDns(s.regions);
  d.enabled = true;
  d.authoritativeHealthCheckMs = 500;
  d.unhealthyThreshold = 1;
  d.healthyThreshold = 1;
  d.answerTtlMs = 1000;
  d.cohorts.forEach((c) => {
    c.initialCacheState = "cold";
    c.initialRemainingTtlMs = 0;
  });
  s.extensions.dnsFailover = d;
  return s;
}
function harness(s: any = dnsScenario()) {
  let now = 0,
    tracked = 0;
  const events: { at: number; priority: number; run: () => void }[] = [],
    down = new Set<string>();
  const input = adaptRegionalScenarioV2(s).input;
  const dns = new DnsFailover(
    input.dnsFailover!,
    input,
    () => now,
    (at, priority, run) => events.push({ at, priority, run }),
    (id) => !down.has(id),
    () => "app_eu",
    (delta) => {
      tracked += delta;
      expect(tracked).toBeGreaterThanOrEqual(0);
    },
  );
  const advance = (at: number) => {
    while (events.some((e) => e.at <= at)) {
      events.sort((a, b) => a.at - b.at || a.priority - b.priority);
      const e = events.shift()!;
      now = e.at;
      e.run();
    }
    now = at;
  };
  return {
    dns,
    input,
    down,
    advance,
    events,
    now: () => now,
    tracked: () => tracked,
    schedule: (at: number, priority: number, run: () => void) =>
      events.push({ at, priority, run }),
  };
}
describe("M3e DNS-aware routing", () => {
  it("strictly validates complete cohorts, inactive regions, shares, IDs and disabled configuration", () => {
    expect(() => adaptRegionalScenarioV2(dnsScenario())).not.toThrow();
    for (const mutate of [
      (s: any) => (s.extensions.dnsFailover.cohorts[0].region = "ap-south"),
      (s: any) => (s.extensions.dnsFailover.cohorts[0].shareBps = 9999),
      (s: any) =>
        (s.extensions.dnsFailover.cohorts[0].initialRemainingTtlMs = 1),
      (s: any) => {
        s.extensions.dnsFailover.cohorts[0].ttlClampMinMs = 300000;
        s.extensions.dnsFailover.cohorts[0].ttlClampMaxMs = 1000;
      },
      (s: any) => (s.extensions.dnsFailover.cohorts[0].id = "app"),
      (s: any) => (s.extensions.dnsFailover.dnsAvailable = false),
      (s: any) => {
        const d = s.extensions.dnsFailover;
        d.cohorts = d.cohorts
          .filter((c: any) => c.region !== "us-east")
          .concat(
            Array.from({ length: 7 }, (_, i) => ({
              ...d.cohorts[0],
              id: "extra" + i,
              region: "us-east",
              shareBps: i === 6 ? 1426 : 1429,
            })),
          );
      },
    ]) {
      const s = dnsScenario();
      s.extensions.dnsFailover.enabled = false;
      mutate(s);
      expect(() => adaptRegionalScenarioV2(s)).toThrow();
    }
  });
  it("coalesces misses, charges lookup only on misses and treats TTL equality as expiry", () => {
    const h = harness(),
      delivered: number[] = [];
    h.dns.resolve("us-east", "browse", "r1", 1000, true, () =>
      delivered.push(h.now()),
    );
    h.dns.resolve("us-east", "browse", "r2", 1000, true, () =>
      delivered.push(h.now()),
    );
    expect(h.tracked()).toBe(2);
    expect(
      h.events.filter((e) => e.at === 15 && e.priority === 2),
    ).toHaveLength(1);
    h.advance(15);
    expect(delivered).toEqual([15, 15]);
    expect(h.tracked()).toBe(0);
    h.advance(1014);
    h.dns.resolve("us-east", "browse", "r3", 2000, true, () =>
      delivered.push(h.now()),
    );
    expect(delivered.at(-1)).toBe(1014);
    h.advance(1015);
    h.dns.resolve("us-east", "browse", "r4", 2000, true, () =>
      delivered.push(h.now()),
    );
    expect(delivered.at(-1)).toBe(1014);
    h.advance(1030);
    expect(delivered.at(-1)).toBe(1030);
    const r = h.dns.result();
    expect(r.cacheHits).toBe(1);
    expect(r.cacheMisses).toBe(3);
    expect(r.coalescedWaiters).toBe(1);
    expect(r.perCohort[0].avgLookupMs).toBe(15);
  });
  it("keeps deadlines original, cancels each waiter once and warms cache after a timed-out leader", () => {
    const h = harness();
    let delivered = 0;
    const cancel = h.dns.resolve(
      "us-east",
      "browse",
      "deadline",
      15,
      true,
      () => delivered++,
    )!;
    expect(typeof cancel).toBe("function");
    h.schedule(15, 0, () => {
      cancel(true);
      cancel(true);
    });
    h.advance(15);
    expect(delivered).toBe(0);
    expect(h.tracked()).toBe(0);
    expect(h.dns.result().lookupDeadlineExpiries).toBe(1);
    h.dns.resolve("us-east", "browse", "next", 100, true, () => delivered++);
    expect(delivered).toBe(1);
    expect(h.dns.result().cacheHits).toBe(1);
  });
  it("serves stale warm answers until TTL refresh, independent of application detection clocks", () => {
    const s = dnsScenario();
    const d = s.extensions.dnsFailover;
    d.answerTtlMs = 3000;
    d.cohorts.forEach((c: any) => {
      c.initialCacheState = "warm";
      c.initialRemainingTtlMs = 3000;
    });
    s.routing.forEach((r: any) => {
      r.detectionMs = 60000;
      r.switchMs = 60000;
      r.failbackMs = 60000;
    });
    const h = harness(s),
      entries: (string | null)[] = [];
    h.schedule(1000, 0, () => h.down.add("app"));
    h.advance(1500);
    h.dns.resolve("us-east", "browse", "stale", 4000, true, (e) =>
      entries.push(e),
    );
    expect(entries).toEqual(["app"]);
    expect(h.dns.result().requestsSentToStaleAnswer).toBe(1);
    h.advance(3000);
    h.dns.resolve("us-east", "browse", "refresh", 4000, true, (e) =>
      entries.push(e),
    );
    h.advance(3015);
    expect(entries).toEqual(["app", "app_eu"]);
    expect(h.dns.result().authoritativeAnswerChanges).toBeGreaterThan(0);
  });
  it("keeps disabled DNS numerically/event-identical and rejects corrupted DNS worker telemetry", () => {
    const s = dnsScenario(),
      raw = wire(s);
    expect(() => validateRegionResult(frozenSnapshot(s), raw)).not.toThrow();
    const disabled = structuredClone(s);
    disabled.extensions.dnsFailover.enabled = false;
    const without = structuredClone(s);
    delete without.extensions.dnsFailover;
    const a = wire(disabled).repetitions[0].baseline!,
      b = wire(without).repetitions[0].baseline!;
    expect(a.summary).toEqual(b.summary);
    expect(a.nodes).toEqual(b.nodes);
    expect(a.regional).toEqual(b.regional);
    expect(a.diagnostics.processedEvents).toBe(b.diagnostics.processedEvents);
    for (const mutate of [
      (d: any) => d.cacheHits++,
      (d: any) => d.totalResolutions++,
      (d: any) => (d.coalescedWaiters = 2000000),
      (d: any) => (d.perCohort[0].staleRequests = 2000000),
      (d: any) => (d.authoritativeAnswerChanges = 2000000),
      (d: any) => d.timeline.push([0, 99, 99, 7]),
      (d: any) => (d.perCohort[0].cohortId = "missing"),
    ]) {
      const bad = structuredClone(raw);
      mutate(bad.repetitions[0].baseline!.extensions.dnsFailover);
      expect(() => validateRegionResult(frozenSnapshot(s), bad)).toThrow();
    }
  });
  it("supports paired outages, root deadline expiry, deterministic numerical identity and drain-aware event admission", () => {
    const s = dnsScenario();
    s.runOptions.mode = "paired";
    s.outage = {
      id: "down",
      scope: "application_deployment",
      region: "us-east",
      affectedNodeIds: ["app"],
      startSeconds: 2,
      durationSeconds: 3,
      inFlightPolicy: "abort_at_failed_node",
    };
    s.routing.forEach((r: any) => {
      r.detectionMs = 60000;
      r.switchMs = 60000;
      r.failbackMs = 60000;
    });
    const raw = wire(s);
    expect(() => validateRegionResult(frozenSnapshot(s), raw)).not.toThrow();
    expect(
      raw.repetitions[0].outage!.extensions.dnsFailover!
        .authoritativeAnswerChanges,
    ).toBeGreaterThan(0);
    const reorder = structuredClone(s);
    reorder.extensions.dnsFailover.cohorts.reverse();
    expect(frozenSnapshot(s).inputHash).toBe(frozenSnapshot(reorder).inputHash);
    const short = dnsScenario();
    short.workload.operations.forEach((op: any) => (op.deadlineMs = 10));
    const r = wire(short);
    expect(() => validateRegionResult(frozenSnapshot(short), r)).not.toThrow();
    expect(
      r.repetitions[0].baseline!.extensions.dnsFailover!.lookupDeadlineExpiries,
    ).toBeGreaterThan(0);
    const input = adaptRegionalScenarioV2(s).input,
      estimate = estimateRegionalEventsV2(input, s.runOptions);
    expect(estimate.dnsEventsPerSide).toBeGreaterThan(0);
    expect(() =>
      simulateRegionalV2(input, {
        limits: { maxEvents: estimate.estimatedEvents / 2 - 101 },
      }),
    ).toThrow(/budget/i);
  });
  it("M4 composition regression: all five extensions conserve valid output across warmup, outage, retries and DNS fallback", () => {
    for (const seed of [42, 99])
      for (const warmup of [0, 2])
        for (const fallback of [false, true])
          for (const startup of [0, 1000]) {
            const s = dnsScenario();
            s.workload.baselineRps = 40;
            s.workload.warmupSeconds = warmup;
            s.runOptions = { seed, mode: "paired", repetitions: 1 };
            s.outage = {
              id: "down",
              scope: "application_deployment",
              region: "us-east",
              affectedNodeIds: ["app"],
              startSeconds: 2,
              durationSeconds: 3,
              inFlightPolicy: "abort_at_failed_node",
            };
            s.workload.operations.forEach((op: any) => {
              op.idempotent = true;
              op.retry.maxAttempts = 3;
            });
            s.profiles.push({
              id: "p_pool",
              version: 1,
              label: "Pool",
              origin: "custom",
              provenance: "Synthetic composition fixture; not measured",
              component: "connection_pool",
              properties: {
                ...DEFAULT_CONNECTION_POOL_PROPERTIES,
                maxConnections: 1,
                initialReadyConnections: 0,
                acquireTimeoutMs: 25,
              },
            });
            s.graph.nodes.push({
              id: "pool",
              type: "connection_pool",
              region: "us-east",
              label: "Pool",
              x: 500,
              y: 100,
              replicas: 1,
              profileId: "p_pool",
              profileVersion: 1,
              targetDbNodeId: "db",
            });
            const targets = s.graph.edges.filter((e: any) => e.to === "db");
            const original = { ...targets[0] };
            targets.forEach((e: any) => (e.to = "pool"));
            s.graph.edges.push({
              ...original,
              id: "pool_db",
              from: "pool",
              to: "db",
            });
            const db = s.profiles.find((p: any) => p.component === "db");
            db.properties.readServiceTime = { kind: "constant", valueMs: 200 };
            db.properties.serviceSlotsPerReplica = 1;
            s.extensions.circuitBreakers = [
              {
                ...DEFAULT_CIRCUIT_BREAKER,
                id: "cb_pool",
                scope: {
                  kind: "edge",
                  edgeId: targets[0].id,
                  operationIds: ["browse"],
                },
                minimumSamples: 2,
                openDurationMs: 500,
                halfOpenMaxProbes: 1,
                halfOpenSuccessesToClose: 1,
              },
            ];
            s.extensions.retryBudgets = [
              {
                id: "rb_all",
                label: "Global retries",
                enabled: true,
                scope: { kind: "global" },
                maxRetryRatio: 0.2,
                burstAllowance: 20,
                initialTokens: 20,
                minRetriesPerSecond: 0,
                jitterStrategy: "full",
              },
            ];
            s.extensions.autoscaleControllers = [
              {
                ...config({
                  maxReplicas: 4,
                  targetUtilization: 0.5,
                  startupReadinessMs: { kind: "constant", valueMs: startup },
                }),
                label: "Scale app",
              },
            ];
            s.extensions.dnsFailover.cohorts.forEach(
              (c: any) => (c.respectsApplicationFallback = fallback),
            );
            const raw = wire(s);
            expect(() =>
              validateRegionResult(frozenSnapshot(s), raw),
            ).not.toThrow();
            for (const side of [
              raw.repetitions[0].baseline!,
              raw.repetitions[0].outage!,
            ]) {
              expect(side.extensions.connectionPools).toHaveLength(1);
              expect(side.extensions.circuitBreakers).toHaveLength(1);
              expect(side.extensions.retryBudgets).toHaveLength(1);
              expect(side.extensions.autoscaleControllers).toHaveLength(1);
              expect(side.extensions.dnsFailover!.totalResolutions).toBe(
                side.summary.attempts,
              );
              expect(side.summary.unresolvedRequests).toBe(0);
            }
          }
  });
  it("inspects recorded DNS cohorts, distinguishes policy changes and generates PDF", async () => {
    const s = dnsScenario(),
      off = structuredClone(s);
    off.extensions.dnsFailover.enabled = false;
    const ids = [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ];
    const rows = [off, s].map((s, i) => {
      const snap = frozenSnapshot(s);
      return {
        id: ids[i],
        experiment_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        experiment_revision: 1,
        current_revision: 1,
        status: "completed",
        snapshot: {
          ...snap,
          metadata: { name: "DNS model", description: "", sourceDesign: null },
        },
        result: wire(s),
        input_hash: snap.inputHash,
        engine_version: snap.engineVersion,
        created_at: new Date("2026-12-09T00:00:00Z"),
        started_at: new Date("2026-12-09T00:00:00Z"),
        finished_at: new Date("2026-12-09T00:00:01Z"),
        failure: null,
      };
    });
    const svc = new RegionResults(
      {
        query: async (_sql: string, p: unknown[]) =>
          rows.filter((r) => r.id === p[0]),
      } as any,
      {
        getRun: async () => undefined,
        query: (schema: any, raw: any) => schema.parse(raw),
      } as any,
    );
    const inspected = await svc.inspect("owner", ids[1], { view: "dns" });
    expect(inspected.items).toHaveLength(2);
    const compared = await svc.compare("owner", ids[0], {
      otherId: ids[1],
      left: "baseline",
      right: "baseline",
    });
    expect(compared.comparable).toBe(false);
    expect(compared.reasons).toEqual(["extensions"]);
    const pdf = await svc.report("owner", ids[1]);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
