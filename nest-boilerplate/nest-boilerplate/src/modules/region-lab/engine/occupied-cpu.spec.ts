import { createHash } from "node:crypto";
import { simulateRegionalOccupiedCpuR1 as run } from "@/modules/region-lab/engine/occupied-cpu-engine";
import { parseOccupiedCpuInput } from "@/modules/region-lab/engine/occupied-cpu-input";
import { regionalFixture } from "@/modules/region-lab/engine/regional.fixture";
import { component, edge } from "@/modules/region-lab/engine/component.fixture";
import { simulateRegional } from "@/modules/region-lab/engine/regional-engine";
import { regionalInputSchema } from "@/modules/region-lab/engine/regional-input";
import type { FoundationOptions } from "@/modules/region-lab/engine/engine";
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const demand = (v: number) => ({
  kind: "empirical",
  samplesMs: Array(200).fill(v),
});
function envelope(count = 10, slots = 1, childMs = 0, occupied = 10.2): any {
  const s = regionalFixture();
  s.nodes = s.nodes.filter((n) => !["app_eu", "users_eu"].includes(n.id));
  s.edges = [edge("app", "db")];
  s.workload.origins = s.workload.origins.slice(0, 1);
  s.routing = s.routing.slice(0, 1);
  s.routing[0].fallbackEntryNodeIds = [];
  s.workload.warmupMs = 0;
  s.workload.durationMs = 1000;
  s.workload.drainMs = 3000;
  s.workload.schedule = [
    { atMs: 0, multiplier: 1 },
    { atMs: 1000, multiplier: 1 },
  ];
  s.workload.operations.forEach((o) => {
    o.deadlineMs = 1000;
    o.requestBytes = 0;
    o.responseBytes = 0;
    o.retry.maxAttempts = 1;
  });
  s.network = s.network.filter(
    (n) => n.from === "us-east" && n.to === "us-east",
  );
  s.network[0].oneWayDelay = { kind: "constant", valueMs: 0 };
  const app: any = s.nodes.find((n) => n.id === "app");
  app.properties.serviceSlotsPerReplica = slots;
  app.properties.waitingCapacity = 1000;
  app.properties.serviceTime = { kind: "constant", valueMs: 10 };
  const db: any = s.nodes.find((n) => n.id === "db");
  db.properties.readServiceTime = {
    kind: "constant",
    valueMs: Math.max(0.01, childMs),
  };
  const body = {
    family: "single",
    resourceId: "app",
    sourceKind: "synthetic-engineering",
    sourceHash: hash("synthetic source"),
    rawOrderHash: hash(Array(200).fill(occupied)),
    demand: demand(occupied),
    releaseMode: "before_children",
  };
  const bindings = { app: { ...body, profileHash: hash(body) } };
  return {
    format: "stressforge-region-occupied-cpu-engineering-v1",
    evidenceKind: "synthetic-engineering",
    family: "single",
    input: s,
    arrivalPlan: Array.from({ length: count }, (_, id) => ({
      id,
      scheduledMs: id * 1e-6,
    })),
    bindings,
    clientChannels: { app: { observationDelay: demand(0.3) } },
    fitHash: hash(bindings),
  };
}
function latencies(p: any, options: FoundationOptions = {}) {
  const observations: number[] = [];
  const result = run(p, {
    ...options,
    onRootEvent: (e) => {
      if (e.kind === "outcome" && !e.error) observations.push(e.latencyMs!);
      options.onRootEvent?.(e);
    },
  });
  return { result, observations };
}
test("one occupied demand replaces processing; client-only complement counts once", () => {
  const { result, observations } = latencies(envelope(1));
  expect(observations[0]).toBeCloseTo(10.51, 8);
  expect(result.engineVersion).toBe("region-lab-calibration-occupied-cpu-r1");
  expect(result.evidenceKind).toBe("synthetic-engineering");
});
test("FIFO occupied overhead accumulates, two slots overlap without exceeding capacity", () => {
  for (const slots of [1, 2]) {
    const { result, observations } = latencies(envelope(10, slots));
    expect(observations.at(-1)).toBeCloseTo(
      Math.ceil(10 / slots) * 10.2 + 0.31 - (10 - slots) * 1e-6,
      7,
    );
    expect(result.nodes.find((n) => n.id === "app")!.peakBusySlots).toBe(slots);
    expect(result.diagnostics.remainingCalls).toBe(0);
  }
});
test("CPU slot releases before slow child; utilization excludes child and client delay", () => {
  const { result, observations } = latencies(envelope(2, 1, 100, 10));
  expect(observations[0]).toBeCloseTo(110.3, 7);
  expect(observations[1]).toBeCloseTo(120.3 - 1e-6, 7);
  expect(
    result.nodes.find((n) => n.id === "app")!.utilizationRatio,
  ).toBeCloseTo(0.02, 8);
  expect(result.diagnostics.remainingCalls).toBe(0);
});
test("immutable client deadline retains admitted occupancy until finish", () => {
  const p = envelope(2, 1, 0, 10);
  p.input.workload.operations[0].deadlineMs = 5;
  const { result, observations } = latencies(p);
  expect(observations).toHaveLength(0);
  expect(result.summary.failures.DEADLINE).toBe(2);
  expect(
    result.nodes.find((n) => n.id === "app")!.utilizationRatio,
  ).toBeCloseTo(0.02, 8);
  expect(result.calibrationWork!.pendingCalls).toBe(0);
  expect(result.diagnostics.remainingCalls).toBe(0);
});
test("outage abort and cancellation cannot double-release or publish late success", () => {
  const p = envelope(10);
  p.input.outage = {
    id: "outage",
    scope: "application_deployment",
    region: "us-east",
    affectedNodeIds: ["app"],
    startMs: 5,
    durationMs: 50,
    inFlightPolicy: "abort_at_failed_node",
  };
  const r = run(p);
  expect(r.summary.successfulRequests).toBe(0);
  expect(r.diagnostics.remainingCalls).toBe(0);
  const ac = new AbortController();
  ac.abort();
  expect(() => run(envelope(), { signal: ac.signal })).toThrow();
});
test("cache hits bypass CPU backend; misses occupy it", () => {
  for (const hitRatio of [0, 1]) {
    const p = envelope(2, 1, 0, 10);
    p.family = "cache";
    const app = p.input.nodes.find((n: any) => n.id === "app");
    app.id = "backend";
    const c: any = component("cache", "cache");
    c.properties.hitRatio = hitRatio;
    c.properties.hitTime = { kind: "constant", valueMs: 1 };
    c.properties.serviceTime = { kind: "constant", valueMs: 1 };
    const entry: any = component("app", "entry");
    entry.properties.serviceTime = { kind: "constant", valueMs: 0.01 };
    p.input.nodes.push(c, entry);
    p.input.workload.origins[0].entryNodeId = "entry";
    p.input.routing[0].primaryEntryNodeId = "entry";
    p.input.edges = [
      edge("entry", "cache"),
      edge("cache", "backend"),
      edge("backend", "db"),
    ];
    p.clientChannels = { entry: { observationDelay: demand(0.3) } };
    const body = { ...p.bindings.app, family: "cache", resourceId: "backend" };
    delete body.profileHash;
    p.bindings = { backend: { ...body, profileHash: hash(body) } };
    p.fitHash = hash(p.bindings);
    const r = run(p);
    expect(r.nodes.find((n) => n.id === "backend")!.offeredCalls).toBe(
      hitRatio ? 0 : 2,
    );
    if (hitRatio) expect(r.summary.latency.meanMs).toBeCloseTo(1.31, 8);
  }
});
test("background CPU releases before slow ACK while queue in-service lifetime remains separate", () => {
  const p = envelope(4, 1, 0, 10);
  p.family = "queue";
  const worker: any = component("worker", "worker");
  worker.properties.serviceSlotsPerReplica = 1;
  const q: any = component("queue", "queue");
  q.properties.ackTime = { kind: "constant", valueMs: 0.01 };
  q.properties.maxDeliveryAttempts = 1;
  const ack: any = component("external", "ack");
  ack.properties.serviceTime = { kind: "constant", valueMs: 100 };
  p.input.nodes.push(q, worker, ack);
  p.input.edges.push(
    { ...edge("app", "queue"), mode: "async" },
    edge("queue", "worker"),
    edge("worker", "ack"),
  );
  const body = { ...p.bindings.app, family: "queue", resourceId: "worker" };
  delete body.profileHash;
  p.bindings = { worker: { ...body, profileHash: hash(body) } };
  p.fitHash = hash(p.bindings);
  const r = run(p);
  expect(r.nodes.find((n) => n.id === "worker")!.utilizationRatio).toBeCloseTo(
    0.04,
    8,
  );
  expect(r.nodes.find((n) => n.id === "queue")!.queue!.completed).toBe(4);
  expect(r.diagnostics.remainingBackgroundWork).toBe(0);
});
test("private envelope, private properties and empirical profiles rejected by ordinary public entry", () => {
  const p = envelope();
  expect(() => simulateRegional(p)).toThrow();
  const graph = structuredClone(p.input);
  graph.nodes.find((n: any) => n.id === "app").properties.releaseMode =
    "before_children";
  expect(regionalInputSchema.safeParse(graph).success).toBe(false);
  expect(() => simulateRegional(parseOccupiedCpuInput(p).input)).toThrow();
});
test("missing coverage, profile/hash tampering and insufficient/invalid demands reject rather than fallback", () => {
  for (const mutate of [
    (p: any) => delete p.bindings.app,
    (p: any) => {
      p.bindings.app.sourceHash = "f".repeat(64);
    },
    (p: any) => {
      p.bindings.app.demand.samplesMs.pop();
    },
    (p: any) => {
      p.bindings.app.demand.samplesMs[0] = -1;
    },
    (p: any) => {
      p.evidenceKind = "measurement";
    },
    (p: any) => {
      p.arrivalPlan[0].id = 2;
    },
  ]) {
    const p = envelope();
    mutate(p);
    expect(() => run(p)).toThrow();
  }
});
test("private entry retains byte, event and profile budgets", () => {
  expect(() =>
    run({ ...envelope(), padding: "x".repeat(6 * 1024 * 1024) }),
  ).toThrow();
  expect(() => run(envelope(), { limits: { maxEvents: 1 } })).toThrow();
  const p = envelope();
  p.clientChannels.app.observationDelay.samplesMs = Array(10001).fill(0.3);
  expect(() => run(p)).toThrow();
});
test("unaffected nodes retain their existing blocking lifetime", () => {
  const p = envelope(2, 1, 100, 10);
  const app = p.input.nodes.find((n: any) => n.id === "app");
  const lb: any = component("lb", "entry");
  lb.properties.serviceSlotsPerReplica = 1;
  lb.properties.serviceTime = { kind: "constant", valueMs: 1 };
  p.input.nodes.push(lb);
  p.input.edges.push(edge("entry", "app"));
  p.input.workload.origins[0].entryNodeId = "entry";
  p.input.routing[0].primaryEntryNodeId = "entry";
  p.clientChannels = { entry: { observationDelay: demand(0.3) } };
  const { observations } = latencies(p);
  expect(observations[0]).toBeCloseTo(111.3, 7);
  expect(observations[1]).toBeCloseTo(222.3 - 1e-6, 7);
  expect(app.type).toBe("app");
});
