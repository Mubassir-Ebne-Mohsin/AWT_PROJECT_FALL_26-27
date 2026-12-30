import { createHash } from "node:crypto";
import {
  simulateRegionalOccupiedCpuReviewV2 as runV2,
  OCCUPIED_CPU_REVIEW_V2_VERSION,
} from "@/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-engine";
import { simulateRegionalOccupiedCpuR1 as runOriginal } from "@/modules/region-lab/engine/occupied-cpu-engine";
import { regionalFixture } from "@/modules/region-lab/engine/regional.fixture";
import {
  component,
  edge,
} from "@/modules/region-lab/engine/component.fixture";
import {
  FoundationError,
  type FoundationOptions,
} from "@/modules/region-lab/engine/engine";

const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");

const demand = (v: number) => ({
  kind: "empirical",
  samplesMs: Array(200).fill(v),
});

function makeBinding(
  family: "single" | "replicas" | "cache" | "queue" | "external" | "failover",
  resourceId: string,
  occupiedMs: number,
) {
  const body = {
    family,
    resourceId,
    sourceKind: "synthetic-engineering" as const,
    sourceHash: hash(`synthetic-source:${family}:${resourceId}`),
    rawOrderHash: hash(Array(200).fill(occupiedMs)),
    demand: demand(occupiedMs),
    releaseMode: "before_children" as const,
  };
  return { ...body, profileHash: hash(body) };
}

function baseSingleEnvelope(opts: {
  arrivals?: number[];
  slots?: number;
  occupiedMs?: number;
  childMs?: number;
  durationMs?: number;
  drainMs?: number;
  deadlineMs?: number;
  observationMs?: number;
} = {}): any {
  const {
    arrivals = [0, 1e-6],
    slots = 1,
    occupiedMs = 10,
    childMs = 0.01,
    durationMs = 1000,
    drainMs = 3000,
    deadlineMs = 1000,
    observationMs = 0.3,
  } = opts;
  const s = regionalFixture();
  s.nodes = s.nodes.filter((n) => !["app_eu", "users_eu"].includes(n.id));
  s.edges = [edge("app", "db")];
  s.workload.origins = s.workload.origins.slice(0, 1);
  s.routing = s.routing.slice(0, 1);
  s.routing[0].fallbackEntryNodeIds = [];
  s.workload.warmupMs = 0;
  s.workload.durationMs = durationMs;
  s.workload.drainMs = drainMs;
  s.workload.schedule = [
    { atMs: 0, multiplier: 1 },
    { atMs: durationMs, multiplier: 1 },
  ];
  for (const o of s.workload.operations) {
    o.deadlineMs = deadlineMs;
    o.requestBytes = 0;
    o.responseBytes = 0;
    o.retry.maxAttempts = 1;
  }
  s.network = s.network.filter(
    (n) => n.from === "us-east" && n.to === "us-east",
  );
  s.network[0].oneWayDelay = { kind: "constant", valueMs: 0 };
  const app: any = s.nodes.find((n) => n.id === "app");
  app.properties.serviceSlotsPerReplica = slots;
  app.properties.waitingCapacity = 1000;
  app.properties.serviceTime = { kind: "constant", valueMs: 1 };
  const db: any = s.nodes.find((n) => n.id === "db");
  db.properties.serviceSlotsPerReplica = 100;
  db.properties.waitingCapacity = 1000;
  db.properties.readServiceTime = {
    kind: "constant",
    valueMs: Math.max(0.01, childMs),
  };
  const bindings = { app: makeBinding("single", "app", occupiedMs) };
  return {
    format: "stressforge-region-occupied-cpu-engineering-v1",
    evidenceKind: "synthetic-engineering",
    family: "single",
    input: s,
    arrivalPlan: arrivals.map((scheduledMs, id) => ({ id, scheduledMs })),
    bindings,
    clientChannels: { app: { observationDelay: demand(observationMs) } },
    fitHash: hash(bindings),
  };
}

function collectV2(envelope: any, options: FoundationOptions = {}) {
  const outcomes: { rootId?: number; latencyMs: number; error: string | null }[] =
    [];
  const result = runV2(envelope, {
    ...options,
    onRootEvent: (e) => {
      if (e.kind === "outcome") {
        outcomes.push({
          rootId: e.rootId,
          latencyMs: e.latencyMs!,
          error: e.error ?? null,
        });
      }
      options.onRootEvent?.(e);
    },
  });
  return { result, outcomes };
}

test("drain cutoff accounts only currently owned slots for app and blocking db, reproducing original failure", () => {
  // Parser requires drainMs >= deadlineMs; foreground roots retain admitted work past deadlineMs.
  const releasedOnly = baseSingleEnvelope({
    arrivals: [0, 1e-6, 2e-6, 3e-6, 4e-6],
    slots: 1,
    occupiedMs: 10,
    childMs: 500,
    durationMs: 100,
    drainMs: 10,
    deadlineMs: 10,
  });

  // Original private engine double-counts released app calls awaiting slow db at stop.
  expect(() => runOriginal(releasedOnly)).toThrow(/Invalid utilization/);

  const res = runV2(releasedOnly);
  expect(res.engineVersion).toBe(OCCUPIED_CPU_REVIEW_V2_VERSION);
  expect(res.nodes.find((n) => n.id === "app")!.utilizationRatio).toBeCloseTo(
    0.5,
    8,
  );
  // Blocking db calls still own slots at stop: 90 + 80 + 70 + 60 + 50 = 350 ms across 100 slots over 100 ms.
  expect(res.nodes.find((n) => n.id === "db")!.utilizationRatio).toBeCloseTo(
    0.035,
    8,
  );
  expect(res.diagnostics.remainingCalls).toBe(10);
  expect(res.summary.failures.DEADLINE).toBe(5);
  expect(res.summary.successfulRequests).toBe(0);
  expect(res.calibrationWork!.pendingCalls).toBe(10);

  // Mix 5 released calls in children with 1 still-processing app call owning a slot at stop = 101.
  const mixed = baseSingleEnvelope({
    arrivals: [0, 1e-6, 2e-6, 3e-6, 4e-6, 95],
    slots: 1,
    occupiedMs: 10,
    childMs: 500,
    durationMs: 100,
    drainMs: 1,
    deadlineMs: 1,
  });
  expect(() => runOriginal(mixed)).toThrow(/Invalid utilization/);
  const mixedRes = runV2(mixed);
  // 5 completed CPU intervals (50 ms) + 1 in-flight owned interval clipped to [95, 100] (5 ms) = 55 ms / 100 ms.
  expect(
    mixedRes.nodes.find((n) => n.id === "app")!.utilizationRatio,
  ).toBeCloseTo(0.55, 8);
  expect(mixedRes.diagnostics.remainingCalls).toBe(11);
});

test("queue worker slow-ACK cutoff preserves exact worker utilization across background deadlines and drain", () => {
  // Parser requires drainMs >= deadlineMs; detached queue jobs have retainAfterDeadline = false, so
  // jobs starting before end (100 ms) expire at start + deadlineMs (< stop = 150 ms) while a job starting
  // during drain (at ~100.02 ms) releases its worker slot and remains awaiting slow ACK at stop = 150 ms.
  const p = baseSingleEnvelope({
    arrivals: [0, 1e-6, 2e-6, 3e-6, 99.9],
    slots: 100,
    occupiedMs: 10,
    childMs: 0.01,
    durationMs: 100,
    drainMs: 50,
    deadlineMs: 50,
  });
  p.family = "queue";
  const app: any = p.input.nodes.find((n: any) => n.id === "app");
  app.properties.serviceTime = { kind: "constant", valueMs: 0.01 };
  const q: any = component("queue", "queue");
  q.properties.ackTime = { kind: "constant", valueMs: 0.01 };
  q.properties.maxDeliveryAttempts = 1;
  const worker: any = component("worker", "worker");
  worker.properties.serviceSlotsPerReplica = 1;
  const ack: any = component("external", "ack");
  ack.properties.serviceSlotsPerReplica = 100;
  ack.properties.serviceTime = { kind: "constant", valueMs: 500 };
  p.input.nodes.push(q, worker, ack);
  p.input.edges.push(
    { ...edge("app", "queue"), mode: "async" },
    edge("queue", "worker"),
    edge("worker", "ack"),
  );
  p.bindings = { worker: makeBinding("queue", "worker", 10) };
  p.fitHash = hash(p.bindings);

  // Add a 6th job starting at 95 ms that is still processing on worker at durationMs = 100 ms (clipped = 5 ms),
  // releasing at 105 ms and expiring at 145 ms < stop = 150 ms.
  p.arrivalPlan = [
    { id: 0, scheduledMs: 0 },
    { id: 1, scheduledMs: 1e-6 },
    { id: 2, scheduledMs: 2e-6 },
    { id: 3, scheduledMs: 3e-6 },
    { id: 4, scheduledMs: 95 },
    { id: 5, scheduledMs: 99.9 },
  ];

  const res = runV2(p);
  // Jobs 0..3 occupy [0.02, 40.02] (40 ms); job 4 occupies [95.02, 105.02] (clipped to [95.02, 100] = 4.98 ms);
  // job 5 starts at 105.02 (> end = 100, clipped = 0), releases at 115.02, and stays in children awaiting slow ACK at stop = 150.
  expect(
    res.nodes.find((n) => n.id === "worker")!.utilizationRatio,
  ).toBeCloseTo(44.98 / 100, 6);
  const queueNode = res.nodes.find((n) => n.id === "queue")!;
  expect(queueNode.queue!.accepted).toBe(6);
  expect(queueNode.queue!.deadLettered).toBe(5);
  expect(queueNode.queue!.inFlight).toBe(1);
  expect(queueNode.queue!.completed).toBe(0);
  expect(res.diagnostics.remainingBackgroundWork).toBe(1);
  expect(res.summary.successfulRequests).toBe(6);
});

test("outage after CPU release while calls await children does not double release", () => {
  const p = baseSingleEnvelope({
    arrivals: [0, 1e-6],
    slots: 1,
    occupiedMs: 10,
    childMs: 100,
    durationMs: 1000,
    drainMs: 3000,
    deadlineMs: 1000,
  });
  // Both calls release app at t=10 and t=20 and are awaiting slow db when outage hits app at t=25.
  p.input.outage = {
    id: "outage_after_release",
    scope: "application_deployment",
    region: "us-east",
    affectedNodeIds: ["app"],
    startMs: 25,
    durationMs: 50,
    inFlightPolicy: "abort_at_failed_node",
  };
  const { result, outcomes } = collectV2(p);
  const appNode = result.nodes.find((n) => n.id === "app")!;
  expect(appNode.utilizationRatio).toBeCloseTo(0.02, 8);
  expect(appNode.offeredCalls).toBe(2);
  expect(appNode.completedCalls).toBe(0);
  expect(appNode.failedCalls).toBe(2);
  expect(result.summary.successfulRequests).toBe(0);
  expect(result.summary.failures.UNAVAILABLE).toBe(2);
  expect(result.regional!.abortedCalls).toBe(2);
  expect(outcomes.every((o) => o.error === "UNAVAILABLE")).toBe(true);
  expect(result.diagnostics.remainingCalls).toBe(0);
});

test("child queue-full and child unavailable after early release record exact outcomes and occupancy", () => {
  // Subcase A: child db rejects second request with QUEUE_FULL after app released slot early.
  const queueFull = baseSingleEnvelope({
    arrivals: [0, 1e-6],
    slots: 1,
    occupiedMs: 10,
    childMs: 100,
    durationMs: 1000,
    drainMs: 3000,
    deadlineMs: 1000,
    observationMs: 0.3,
  });
  const db: any = queueFull.input.nodes.find((n: any) => n.id === "db");
  db.properties.serviceSlotsPerReplica = 1;
  db.properties.waitingCapacity = 0;

  const qf = collectV2(queueFull);
  const qfApp = qf.result.nodes.find((n) => n.id === "app")!;
  const qfDb = qf.result.nodes.find((n) => n.id === "db")!;
  expect(qf.result.summary.successfulRequests).toBe(1);
  expect(qf.result.summary.failures.QUEUE_FULL).toBe(1);
  expect(qfApp.completedCalls).toBe(1);
  expect(qfApp.failedCalls).toBe(1);
  expect(qfApp.utilizationRatio).toBeCloseTo(0.02, 8);
  expect(qfDb.rejectedCalls).toBe(1);
  expect(qf.outcomes.find((o) => o.rootId === 0)!.latencyMs).toBeCloseTo(
    110.3,
    7,
  );
  expect(qf.outcomes.find((o) => o.rootId === 1)!.error).toBe("QUEUE_FULL");
  expect(qf.result.diagnostics.remainingCalls).toBe(0);

  // Subcase B: downstream deployment node fails with UNAVAILABLE after app released slot early.
  const childOutage = baseSingleEnvelope({
    arrivals: [0, 20],
    slots: 1,
    occupiedMs: 10,
    childMs: 0.01,
    durationMs: 1000,
    drainMs: 3000,
    deadlineMs: 1000,
    observationMs: 0.3,
  });
  const downstream: any = component("app", "downstream");
  downstream.properties.serviceSlotsPerReplica = 10;
  downstream.properties.serviceTime = { kind: "constant", valueMs: 1 };
  childOutage.input.nodes.push(downstream);
  childOutage.input.edges = [
    edge("app", "downstream"),
    edge("downstream", "db"),
  ];
  childOutage.input.outage = {
    id: "downstream_outage",
    scope: "application_deployment",
    region: "us-east",
    affectedNodeIds: ["downstream"],
    startMs: 25,
    durationMs: 100,
    inFlightPolicy: "abort_at_failed_node",
  };
  const co = collectV2(childOutage);
  const coApp = co.result.nodes.find((n) => n.id === "app")!;
  expect(co.result.summary.successfulRequests).toBe(1);
  expect(co.result.summary.failures.UNAVAILABLE).toBe(1);
  expect(coApp.completedCalls).toBe(1);
  expect(coApp.failedCalls).toBe(1);
  expect(coApp.utilizationRatio).toBeCloseTo(0.02, 8);
  expect(co.outcomes.find((o) => o.rootId === 0)!.latencyMs).toBeCloseTo(
    11.31,
    7,
  );
  expect(co.outcomes.find((o) => o.rootId === 1)!.error).toBe("UNAVAILABLE");
  expect(co.result.diagnostics.remainingCalls).toBe(0);
});

test("mid-simulation cancellation after live work exists throws CANCELLED", () => {
  const p = baseSingleEnvelope({
    arrivals: [0, 1e-6, 2e-6, 3e-6, 4e-6],
    slots: 1,
    occupiedMs: 10,
    childMs: 50,
    durationMs: 1000,
    drainMs: 3000,
    deadlineMs: 1000,
  });
  const ac = new AbortController();
  const seen: string[] = [];
  let caught: unknown;
  try {
    runV2(p, {
      signal: ac.signal,
      onRootEvent: (e) => {
        seen.push(`${e.kind}:${e.rootId}`);
        // Root 0 completes at t=60.3 while roots 1..4 are already in children/processing.
        if (e.kind === "outcome" && e.rootId === 0) ac.abort();
      },
    });
  } catch (err) {
    caught = err;
  }
  expect(seen).toContain("offered:0");
  expect(seen).toContain("offered:4");
  expect(seen).toContain("outcome:0");
  expect(caught).toBeInstanceOf(FoundationError);
  expect((caught as FoundationError).code).toBe("CANCELLED");
});

test("deadline expiring during client observation delay records timeout and retains physical/return diagnostics", () => {
  // Server completes at 10.8 + 0.05 = 10.85 < deadlineMs(11), but client return finishes at 10.85 + 0.5 = 11.35 > 11.
  const p = baseSingleEnvelope({
    arrivals: [0],
    slots: 1,
    occupiedMs: 10.8,
    childMs: 0.05,
    durationMs: 1000,
    drainMs: 3000,
    deadlineMs: 11,
    observationMs: 0.5,
  });
  const { result, outcomes } = collectV2(p);
  expect(result.summary.successfulRequests).toBe(0);
  expect(result.summary.failures.DEADLINE).toBe(1);
  expect(result.summary.latency.count).toBe(0);
  expect(result.summary.latency.meanMs).toBeNull();
  expect(outcomes).toHaveLength(1);
  expect(outcomes[0].error).toBe("DEADLINE");
  expect(outcomes[0].latencyMs).toBeCloseTo(11, 8);
  const appNode = result.nodes.find((n) => n.id === "app")!;
  expect(appNode.completedCalls).toBe(1);
  expect(appNode.utilizationRatio).toBeCloseTo(0.0108, 8);
  expect(result.calibrationWork!.retainedTimeouts).toBe(1);
  expect(result.calibrationWork!.pendingCalls).toBe(0);
  expect(result.calibrationWork!.pendingContexts).toBe(0);
  expect(result.calibrationObservation!.scheduledReturns).toBe(1);
  expect(result.calibrationObservation!.completedReturns).toBe(1);
  expect(result.calibrationObservation!.pendingReturns).toBe(0);
  expect(result.diagnostics.remainingCalls).toBe(0);
});

test("replicas release both occupied bindings before slow downstream work with exact per-node occupancy", () => {
  const p = baseSingleEnvelope({
    arrivals: Array.from({ length: 20 }, (_, i) => i * 1e-6),
    slots: 1,
    occupiedMs: 10.2,
    childMs: 100,
    durationMs: 1000,
    drainMs: 3000,
    deadlineMs: 1000,
    observationMs: 0.3,
  });
  p.family = "replicas";
  p.input.nodes = p.input.nodes.filter((n: any) => n.id !== "app");
  const controller: any = component("app", "controller");
  controller.properties.serviceSlotsPerReplica = 1024;
  controller.properties.serviceTime = { kind: "constant", valueMs: 0.01 };
  const app1: any = component("app", "app-1");
  app1.profileId = "app_1_profile";
  app1.properties.serviceSlotsPerReplica = 1;
  app1.properties.waitingCapacity = 1000;
  const app2: any = component("app", "app-2");
  app2.profileId = "app_2_profile";
  app2.properties.serviceSlotsPerReplica = 1;
  app2.properties.waitingCapacity = 1000;
  p.input.nodes.push(controller, app1, app2);
  p.input.workload.origins[0].entryNodeId = "controller";
  p.input.routing[0].primaryEntryNodeId = "controller";
  p.input.edges = [
    { ...edge("controller", "app-1"), dispatch: "weighted_one", weight: 5000 },
    { ...edge("controller", "app-2"), dispatch: "weighted_one", weight: 5000 },
    edge("app-1", "db"),
    edge("app-2", "db"),
  ];
  p.bindings = {
    "app-1": makeBinding("replicas", "app-1", 10.2),
    "app-2": makeBinding("replicas", "app-2", 12.4),
  };
  p.clientChannels = { controller: { observationDelay: demand(0.3) } };
  p.fitHash = hash(p.bindings);

  const { result, outcomes } = collectV2(p);
  const n1 = result.nodes.find((n) => n.id === "app-1")!;
  const n2 = result.nodes.find((n) => n.id === "app-2")!;
  expect(n1.completedCalls).toBeGreaterThan(0);
  expect(n2.completedCalls).toBeGreaterThan(0);
  expect(n1.completedCalls + n2.completedCalls).toBe(20);
  expect(n1.peakBusySlots).toBe(1);
  expect(n2.peakBusySlots).toBe(1);
  expect(n1.utilizationRatio).toBeCloseTo((n1.completedCalls * 10.2) / 1000, 8);
  expect(n2.utilizationRatio).toBeCloseTo((n2.completedCalls * 12.4) / 1000, 8);
  const maxLatency = Math.max(...outcomes.map((o) => o.latencyMs));
  const expectedUpperBound =
    Math.max(n1.completedCalls * 10.2, n2.completedCalls * 12.4) + 100 + 0.31;
  expect(maxLatency).toBeCloseTo(expectedUpperBound, 4);
  expect(result.summary.successfulRequests).toBe(20);
  expect(result.diagnostics.remainingCalls).toBe(0);
});

test("external quota rejects excess requests without occupying external slots; admitted requests use occupied demand", () => {
  const p = baseSingleEnvelope({
    arrivals: [0, 1e-6, 2e-6, 3e-6, 4e-6],
    slots: 1024,
    occupiedMs: 10.4,
    childMs: 0.01,
    durationMs: 1000,
    drainMs: 3000,
    deadlineMs: 1000,
    observationMs: 0.3,
  });
  p.family = "external";
  const app: any = p.input.nodes.find((n: any) => n.id === "app");
  app.properties.serviceTime = { kind: "constant", valueMs: 0.01 };
  const quota: any = component("gateway", "quota");
  quota.properties.serviceSlotsPerReplica = 1024;
  quota.properties.serviceTime = { kind: "constant", valueMs: 0.01 };
  quota.properties.rateLimitRps = 1;
  quota.properties.rateLimitBurstRequests = 2;
  const ext: any = component("external", "external");
  ext.properties.serviceSlotsPerReplica = 1;
  ext.properties.waitingCapacity = 1000;
  ext.properties.serviceTime = { kind: "constant", valueMs: 1 };
  ext.properties.rateLimitRps = 1000000;
  ext.properties.rateLimitBurstRequests = 1000000;
  p.input.nodes.push(quota, ext);
  p.input.edges = [
    edge("app", "db"),
    edge("app", "quota"),
    edge("quota", "external"),
  ];
  p.bindings = { external: makeBinding("external", "external", 10.4) };
  p.fitHash = hash(p.bindings);

  const { result, outcomes } = collectV2(p);
  const quotaNode = result.nodes.find((n) => n.id === "quota")!;
  const extNode = result.nodes.find((n) => n.id === "external")!;
  expect(result.summary.successfulRequests).toBe(2);
  expect(result.summary.failures.RATE_LIMITED).toBe(3);
  expect(quotaNode.rateLimitedCalls).toBe(3);
  expect(extNode.offeredCalls).toBe(2);
  expect(extNode.completedCalls).toBe(2);
  expect(extNode.utilizationRatio).toBeCloseTo((2 * 10.4) / 1000, 8);
  // First admitted root: app(0.01) + max(db(0.01), quota(0.01) + external(10.4)) + obs(0.3) = 10.72.
  expect(outcomes.find((o) => o.rootId === 0)!.latencyMs).toBeCloseTo(10.72, 7);
  // Second admitted root waits behind first on external's 1 slot: 10.72 + 10.4 - 1e-6 = 21.119999.
  expect(outcomes.find((o) => o.rootId === 1)!.latencyMs).toBeCloseTo(
    21.12 - 1e-6,
    6,
  );
  expect(result.diagnostics.remainingCalls).toBe(0);
});

test("failover binds primary and fallback with outage reroute and separate proxy/observation delays without double counting", () => {
  const s = regionalFixture();
  s.workload.warmupMs = 0;
  s.workload.durationMs = 1000;
  s.workload.drainMs = 3000;
  s.workload.schedule = [
    { atMs: 0, multiplier: 1 },
    { atMs: 1000, multiplier: 1 },
  ];
  for (const o of s.workload.operations) {
    o.deadlineMs = 1000;
    o.requestBytes = 0;
    o.responseBytes = 0;
    o.retry.maxAttempts = 1;
  }
  const primary: any = component("app", "primary");
  primary.region = "eu-west";
  primary.properties.serviceSlotsPerReplica = 1;
  primary.properties.waitingCapacity = 1000;
  const fallback: any = component("app", "fallback");
  fallback.region = "eu-west";
  fallback.properties.serviceSlotsPerReplica = 1;
  fallback.properties.waitingCapacity = 1000;
  const db: any = s.nodes.find((n) => n.id === "db");
  db.region = "eu-west";
  db.properties.serviceSlotsPerReplica = 100;
  db.properties.readServiceTime = { kind: "constant", valueMs: 0.01 };
  s.nodes = [
    { id: "users", type: "client", region: "us-east" },
    { id: "users_eu", type: "client", region: "eu-west" },
    primary,
    fallback,
    db,
  ];
  s.edges = [edge("primary", "db"), edge("fallback", "db")];
  s.workload.origins = [
    {
      id: "us-east",
      shareBps: 10000,
      clientNodeId: "users",
      entryNodeId: "primary",
    },
    {
      id: "eu-west",
      shareBps: 0,
      clientNodeId: "users_eu",
      entryNodeId: "primary",
    },
  ];
  for (const link of s.network) {
    link.oneWayDelay = { kind: "constant", valueMs: 0 };
    link.bandwidthMbps = 1000000;
  }
  s.routing = (["us-east", "eu-west"] as const).map((originRegion) => ({
    originRegion,
    operationId: "browse",
    policy: "explicit" as const,
    primaryEntryNodeId: "primary",
    fallbackEntryNodeIds: ["fallback"],
    detectionMs: 10,
    switchMs: 10,
    failbackMs: 10,
    returnOnRecovery: true,
  }));
  // Primary down [50, 150]; switch completes at 70; failback completes at 170.
  s.outage = {
    id: "primary_failover_outage",
    scope: "application_deployment",
    region: "eu-west",
    affectedNodeIds: ["primary"],
    startMs: 50,
    durationMs: 100,
    inFlightPolicy: "abort_at_failed_node",
  };
  const bindings = {
    primary: makeBinding("failover", "primary", 10.2),
    fallback: makeBinding("failover", "fallback", 14.6),
  };
  const p = {
    format: "stressforge-region-occupied-cpu-engineering-v1",
    evidenceKind: "synthetic-engineering",
    family: "failover",
    input: s,
    arrivalPlan: [
      { id: 0, scheduledMs: 0 }, // healthy primary
      { id: 1, scheduledMs: 55 }, // undetected outage on primary
      { id: 2, scheduledMs: 80 }, // rerouted to fallback
      { id: 3, scheduledMs: 200 }, // recovered primary
    ],
    bindings,
    clientChannels: {
      primary: {
        observationDelay: demand(0.3),
        proxyRequestDelay: demand(2),
        proxyResponseDelay: demand(3),
      },
      fallback: {
        observationDelay: demand(0.4),
        proxyRequestDelay: demand(5),
        proxyResponseDelay: demand(6),
      },
    },
    fitHash: hash(bindings),
  };

  const { result, outcomes } = collectV2(p);
  expect(result.summary.successfulRequests).toBe(3);
  expect(result.summary.failures.UNAVAILABLE).toBe(1);
  // Primary: proxyReq(2) + occupied(10.2) + db(0.01) + proxyResp(3) + obs(0.3) = 15.51.
  expect(outcomes.find((o) => o.rootId === 0)!.latencyMs).toBeCloseTo(15.51, 7);
  expect(outcomes.find((o) => o.rootId === 1)!.error).toBe("UNAVAILABLE");
  // Fallback: proxyReq(5) + occupied(14.6) + db(0.01) + proxyResp(6) + obs(0.4) = 26.01.
  expect(outcomes.find((o) => o.rootId === 2)!.latencyMs).toBeCloseTo(26.01, 7);
  expect(outcomes.find((o) => o.rootId === 3)!.latencyMs).toBeCloseTo(15.51, 7);
  expect(
    result.nodes.find((n) => n.id === "primary")!.utilizationRatio,
  ).toBeCloseTo((2 * 10.2) / 1000, 8);
  expect(
    result.nodes.find((n) => n.id === "fallback")!.utilizationRatio,
  ).toBeCloseTo((1 * 14.6) / 1000, 8);
  expect(result.regional!.reroutedRoots).toBe(1);
  expect(result.diagnostics.remainingCalls).toBe(0);
});

test("candidate preserves private input refusal and synthetic-only provenance rules", () => {
  const badEvidence = baseSingleEnvelope();
  badEvidence.evidenceKind = "physical-http-measurement-v1";
  expect(() => runV2(badEvidence)).toThrow();

  const badFitHash = baseSingleEnvelope();
  badFitHash.fitHash = "0".repeat(64);
  expect(() => runV2(badFitHash)).toThrow();

  const res = runV2(baseSingleEnvelope({ arrivals: [0], occupiedMs: 10.2 }));
  expect(res.engineVersion).toBe(OCCUPIED_CPU_REVIEW_V2_VERSION);
  expect(res.evidenceKind).toBe("synthetic-engineering");
});
