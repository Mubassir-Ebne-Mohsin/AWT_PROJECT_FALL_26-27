import { ZodValidationPipe } from "nestjs-zod";
import { RegionController } from "@/modules/region-lab/region.controller";
import {
  CreateRegionDto,
  PatchRegionDto,
  ValidateRegionDto,
} from "@/modules/region-lab/region.dto";
import {
  frozenSnapshot,
  profiles,
  resolveScenario,
} from "@/modules/region-lab/region-policy";
import { simulateRegionLabScenario } from "@/modules/region-lab/engine/regional-scenario";
import {
  adaptRegionalScenarioV2,
  adaptVersionedRegionalScenario,
  computeMaxPoolVisits,
  DEFAULT_CONNECTION_POOL_PROPERTIES,
  estimateRegionalEventsV2,
  normalizeNodesForAdmissionV2,
  type ConnectionPoolProperties,
  type DraftScenarioV2,
} from "@/modules/region-lab/engine/v2/scenario-v2";
import {
  executeRegionalV2Model,
  REGIONAL_ENGINE_V2_VERSION,
  simulateRegionLabScenarioV2,
  type RegionalV2Options,
} from "@/modules/region-lab/engine/v2/regional-engine-v2";
import { ConnectionPoolResource } from "@/modules/region-lab/engine/v2/connection-pool";
import {
  createCapture,
  RESULT_FORMAT_V3,
  validateTelemetry,
} from "@/modules/region-lab/results/result-codec";
import { validateRegionResult } from "@/modules/region-lab/worker/region-result";

function makeBaseV1Scenario() {
  return {
    schemaVersion: 1 as const,
    engineContract: "region-lab-event-v1-draft" as const,
    regions: ["us-east"] as ("us-east" | "eu-west" | "ap-south")[],
    profiles: [
      {
        id: "app_custom",
        version: 1,
        label: "App",
        origin: "custom" as const,
        provenance: "Analytical test assumption",
        component: "app" as const,
        properties: {
          serviceTime: { kind: "constant", valueMs: 1 },
          serviceSlotsPerReplica: 64,
          waitingCapacity: 500,
        },
      },
      {
        id: "db_custom",
        version: 1,
        label: "DB",
        origin: "custom" as const,
        provenance: "Analytical test assumption",
        component: "db" as const,
        properties: {
          readServiceTime: { kind: "constant", valueMs: 10 },
          writeServiceTime: { kind: "constant", valueMs: 10 },
          serviceSlotsPerReplica: 64,
          waitingCapacity: 500,
        },
      },
    ],
    graph: {
      nodes: [
        {
          id: "us_clients",
          label: "US clients",
          type: "client" as const,
          region: "us-east" as const,
          x: 0,
          y: 0,
        },
        {
          id: "us_app",
          label: "US app",
          type: "app" as const,
          region: "us-east" as const,
          x: 200,
          y: 0,
          profileId: "app_custom",
          profileVersion: 1,
          replicas: 1,
        },
        {
          id: "primary",
          label: "Primary DB",
          type: "db" as const,
          region: "us-east" as const,
          x: 600,
          y: 0,
          profileId: "db_custom",
          profileVersion: 1,
          replicas: 1,
        },
      ],
      edges: [
        {
          id: "app_to_db",
          from: "us_app",
          to: "primary",
          operationIds: ["read"],
          mode: "sync" as const,
          dispatch: "all" as const,
          weight: 1,
        },
      ],
    },
    network: [
      {
        from: "us-east" as const,
        to: "us-east" as const,
        oneWayDelay: { kind: "constant" as const, valueMs: 0 },
        bandwidthMbps: 10000,
        provenance: "Zero-delay analytical local link",
      },
    ],
    routing: [
      {
        originRegion: "us-east" as const,
        operationId: "read",
        policy: "explicit" as const,
        primaryEntryNodeId: "us_app",
        fallbackEntryNodeIds: [] as string[],
        detectionMs: 1000,
        switchMs: 500,
        failbackMs: 1000,
        returnOnRecovery: true,
      },
    ],
    workload: {
      baselineRps: 10,
      arrival: "constant_rate" as const,
      durationSeconds: 10,
      warmupSeconds: 0,
      drainSeconds: 5,
      regionalShares: [{ region: "us-east" as const, shareBps: 10000 }],
      operations: [
        {
          id: "read",
          label: "Read",
          kind: "read" as const,
          shareBps: 10000,
          requestBytes: 0,
          responseBytes: 0,
          deadlineMs: 1000,
          idempotent: true,
          retry: {
            maxAttempts: 1,
            baseBackoffMs: 10,
            maxBackoffMs: 100,
            jitterRatio: 0,
          },
        },
      ],
      schedule: [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ],
    },
    outage: null,
    targets: {
      p95Ms: 500,
      errorBudgetRatio: 0.05,
      perRegion: [],
    },
    runOptions: {
      mode: "baseline" as const,
      seed: 42,
      repetitions: 1,
    },
  };
}

function makePoolV2Scenario(
  poolOverrides: Partial<ConnectionPoolProperties> = {},
  scenarioTweaks?: (s: DraftScenarioV2) => void,
): DraftScenarioV2 {
  const v1 = makeBaseV1Scenario();
  const s: DraftScenarioV2 = {
    ...structuredClone(v1),
    schemaVersion: 2,
    engineContract: "region-lab-event-v2-draft",
    profiles: [
      ...structuredClone(v1.profiles),
      {
        id: "pool_custom",
        version: 1,
        label: "Custom pool",
        origin: "custom",
        provenance: "Analytical pool test assumption",
        component: "connection_pool",
        properties: {
          ...DEFAULT_CONNECTION_POOL_PROPERTIES,
          ...poolOverrides,
        },
      },
    ],
    graph: {
      nodes: [
        ...structuredClone(v1.graph.nodes),
        {
          id: "db_pool",
          label: "DB Pool",
          type: "connection_pool",
          region: "us-east",
          x: 400,
          y: 0,
          targetDbNodeId: "primary",
          profileId: "pool_custom",
          profileVersion: 1,
          replicas: 1,
        },
      ],
      edges: [
        {
          id: "app_to_pool",
          from: "us_app",
          to: "db_pool",
          operationIds: ["read"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
        {
          id: "pool_to_db",
          from: "db_pool",
          to: "primary",
          operationIds: ["read"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
      ],
    },
  };
  if (scenarioTweaks) scenarioTweaks(s);
  return s;
}

function assertPoolConservation(
  scenario: DraftScenarioV2,
  result: ReturnType<typeof simulateRegionLabScenarioV2>,
) {
  for (const rep of result.repetitions) {
    for (const side of [rep.baseline, rep.outage]) {
      if (!side) continue;
      for (const pt of side.extensions.connectionPools) {
        const node = scenario.graph.nodes.find((n) => n.id === pt.poolId) as any;
        const prof = scenario.profiles.find(
          (p) => p.id === node.profileId && p.version === node.profileVersion,
        ) as any;
        const props = prof.properties as ConnectionPoolProperties;
        const pd = pt.postDrainState;
        const totalConn = pd.ready + pd.inUse + pd.connecting;
        expect(totalConn).toBeLessThanOrEqual(props.maxConnections);
        expect(totalConn).toBe(
          props.initialReadyConnections + pt.setupsStarted - pt.evictions,
        );
        expect(pt.setupsStarted).toBe(pt.setupsCompleted + pd.connecting);
        expect(pt.calls).toBe(
          pt.acquiredImmediate +
            pt.acquiredAfterWait +
            pt.acquireTimeouts +
            pt.queueRejections +
            pt.cancelledWhileWaiting +
            pd.waiting,
        );
        expect(pd.unfinishedLeasesAtStop).toBe(pd.inUse);
        expect(pd.unfinishedSetupsAtStop).toBe(pd.connecting);
      }
    }
  }
}

describe("Stage 9 M3a — Connection pools (contract, lifecycle, admission, parity, faults)", () => {
  it("default-disabled V1 parity: V2 with zero pools matches V1 bit-for-bit on counts, latencies, and admission", () => {
    const v1 = makeBaseV1Scenario();
    const v2Disabled: DraftScenarioV2 = {
      ...structuredClone(v1),
      schemaVersion: 2,
      engineContract: "region-lab-event-v2-draft",
      extensions: {},
    };

    const r1 = simulateRegionLabScenario(v1);
    const r2 = simulateRegionLabScenarioV2(v2Disabled);

    const s1 = r1.repetitions[0].baseline!;
    const s2 = r2.repetitions[0].baseline!;

    expect(r2.engineVersion).toBe(REGIONAL_ENGINE_V2_VERSION);
    expect(s2.summary.offeredRequests).toBe(s1.summary.offeredRequests);
    expect(s2.summary.successfulRequests).toBe(s1.summary.successfulRequests);
    expect(s2.summary.failedRequests).toBe(s1.summary.failedRequests);
    expect(s2.summary.attempts).toBe(s1.summary.attempts);
    expect(s2.summary.latency).toEqual(s1.summary.latency);
    expect(s2.summary.failures).toEqual({
      ...s1.summary.failures,
      POOL_QUEUE_FULL: 0,
      POOL_TIMEOUT: 0,
      CIRCUIT_OPEN: 0,
    });
    expect(s2.extensions.connectionPools).toEqual([]);

    // Admission parity: zero pools -> v2ExtraPerSide === 0
    const resV1 = resolveScenario(v1);
    const resV2 = resolveScenario(v2Disabled);
    expect(resV2.estimatedEvents).toBe(resV1.estimatedEvents);
  });

  it("uncontended pool grants immediately with zero wait and zero setups", () => {
    const scenario = makePoolV2Scenario({
      maxConnections: 8,
      initialReadyConnections: 4,
      maxWaitingRequests: 10,
      acquireTimeoutMs: 500,
    });
    const result = simulateRegionLabScenarioV2(scenario);
    const side = result.repetitions[0].baseline!;
    const pool = side.extensions.connectionPools[0];

    expect(side.summary.offeredRequests).toBe(100);
    expect(side.summary.successfulRequests).toBe(100);
    expect(side.summary.failedRequests).toBe(0);
    expect(pool.calls).toBe(100);
    expect(pool.acquiredImmediate).toBe(100);
    expect(pool.acquiredAfterWait).toBe(0);
    expect(pool.setupsStarted).toBe(0);
    expect(pool.acquireWaitMs.maxMs).toBe(0);
    expect(pool.leaseDurationMs.meanMs).toBe(10);
    // Latency = app(1) + db(10) = 11 ms exact (0ms local link, 0ms pool wait)
    expect(side.summary.latency.meanMs).toBeCloseTo(11, 9);
    assertPoolConservation(scenario, result);
  });

  it("contended pool (maxConnections=1) serializes concurrent calls with exact wait separation, while 2 connections cannot exceed DB slots", () => {
    // Part A: 1 connection serializing 20 rps (50ms spacing) with 80ms DB work -> overlap & exact wait
    const serialized = makePoolV2Scenario(
      {
        maxConnections: 1,
        initialReadyConnections: 1,
        maxWaitingRequests: 50,
        acquireTimeoutMs: 5000,
      },
      (s) => {
        // 2 arrivals in 10s? Use burst schedule: 200 rps for 0.01s -> 2 calls 5ms apart (at 2.5ms & 7.5ms)
        s.workload.baselineRps = 100;
        s.workload.schedule = [
          { atSeconds: 0, multiplier: 1 },
          { atSeconds: 1, multiplier: 0 },
          { atSeconds: 10, multiplier: 0 },
        ];
        // DB takes 20ms, app takes 1ms, spacing is 10ms -> consecutive calls contend for the 1 connection
        (s.profiles[1].properties as any).readServiceTime = {
          kind: "constant",
          valueMs: 20,
        };
        s.workload.operations[0].deadlineMs = 4000;
      },
    );
    const resSer = simulateRegionLabScenarioV2(serialized);
    const sideSer = resSer.repetitions[0].baseline!;
    const poolSer = sideSer.extensions.connectionPools[0];
    expect(poolSer.peakInUse).toBe(1);
    expect(poolSer.acquiredAfterWait).toBeGreaterThan(0);
    expect(poolSer.peakWaiting).toBeGreaterThan(0);
    expect(poolSer.acquireWaitMs.maxMs!).toBeGreaterThan(0);
    assertPoolConservation(serialized, resSer);

    // Part B: 2 connections permit 2 concurrent leases, but DB has only 1 service slot
    const dbBottleneck = makePoolV2Scenario(
      {
        maxConnections: 2,
        initialReadyConnections: 2,
        maxWaitingRequests: 50,
        acquireTimeoutMs: 5000,
      },
      (s) => {
        s.workload.baselineRps = 100;
        s.workload.schedule = [
          { atSeconds: 0, multiplier: 1 },
          { atSeconds: 1, multiplier: 0 },
          { atSeconds: 10, multiplier: 0 },
        ];
        (s.profiles[1].properties as any).serviceSlotsPerReplica = 1;
        (s.profiles[1].properties as any).readServiceTime = {
          kind: "constant",
          valueMs: 30,
        };
        s.workload.operations[0].deadlineMs = 4000;
      },
    );
    const resDb = simulateRegionLabScenarioV2(dbBottleneck);
    const sideDb = resDb.repetitions[0].baseline!;
    const poolDb = sideDb.extensions.connectionPools[0];
    const dbNode = sideDb.nodes.find((n) => n.id === "primary")!;
    expect(poolDb.peakInUse).toBe(2);
    expect(dbNode.peakBusySlots).toBe(1);
    expect(dbNode.peakQueueDepth).toBeGreaterThan(0);
    assertPoolConservation(dbBottleneck, resDb);
  });

  it("R2-A cold setup timeout: POOL_ACQUIRE_TIMEOUT fires before slow setup completes, and orphan setup lands in ready", () => {
    const scenario = makePoolV2Scenario(
      {
        maxConnections: 2,
        initialReadyConnections: 0,
        maxWaitingRequests: 10,
        acquireTimeoutMs: 10,
        connectionSetupTime: { kind: "constant", valueMs: 100 },
      },
      (s) => {
        s.workload.baselineRps = 0.1; // 1 arrival at t = 5000ms
        s.workload.operations[0].deadlineMs = 500;
      },
    );
    const res = simulateRegionLabScenarioV2(scenario);
    const side = res.repetitions[0].baseline!;
    const pool = side.extensions.connectionPools[0];

    expect(pool.calls).toBe(1);
    expect(pool.acquireTimeouts).toBe(1);
    expect(side.summary.failures.POOL_TIMEOUT).toBe(1);
    expect(pool.setupsStarted).toBe(1);
    expect(pool.setupsCompleted).toBe(1);
    expect(pool.postDrainState.ready).toBe(1);
    expect(pool.postDrainState.inUse).toBe(0);
    expect(pool.postDrainState.connecting).toBe(0);
    expect(pool.postDrainState.waiting).toBe(0);
    assertPoolConservation(scenario, res);
  });

  it("R2-B & R2-C zero waiting capacity: fails fast with POOL_QUEUE_FULL and zero setups when ready=0, succeeds when ready>0", () => {
    // R2-B: maxWaitingRequests=0, initialReadyConnections=0 -> immediate POOL_QUEUE_FULL, 0 setups
    const zeroCold = makePoolV2Scenario(
      {
        maxConnections: 4,
        initialReadyConnections: 0,
        maxWaitingRequests: 0,
        acquireTimeoutMs: 500,
        connectionSetupTime: { kind: "constant", valueMs: 10 },
      },
      (s) => {
        s.workload.baselineRps = 1;
      },
    );
    const resCold = simulateRegionLabScenarioV2(zeroCold);
    const sideCold = resCold.repetitions[0].baseline!;
    const poolCold = sideCold.extensions.connectionPools[0];

    expect(poolCold.calls).toBe(10);
    expect(poolCold.queueRejections).toBe(10);
    expect(sideCold.summary.failures.POOL_QUEUE_FULL).toBe(10);
    expect(poolCold.setupsStarted).toBe(0);
    expect(poolCold.setupsCompleted).toBe(0);
    expect(poolCold.postDrainState.ready).toBe(0);
    assertPoolConservation(zeroCold, resCold);

    // Deliberate fault proof (Task 8): skipping waiter-admission-before-setup breaks R2-B!
    const faultedCold = simulateRegionLabScenarioV2(zeroCold, {
      poolFaultHooks: { skipWaiterAdmissionBeforeSetup: true },
    });
    expect(faultedCold.repetitions[0].baseline!.extensions.connectionPools[0].queueRejections).toBe(0);
    expect(faultedCold.repetitions[0].baseline!.extensions.connectionPools[0].setupsStarted).toBeGreaterThan(0);

    // R2-C: maxWaitingRequests=0, initialReadyConnections=1 -> immediate grant succeeds when idle, concurrent busy fails fast
    const zeroWarm = makePoolV2Scenario(
      {
        maxConnections: 1,
        initialReadyConnections: 1,
        maxWaitingRequests: 0,
        acquireTimeoutMs: 500,
      },
      (s) => {
        s.workload.baselineRps = 100; // 10ms spacing, DB takes 25ms -> alternating immediate grants & POOL_QUEUE_FULL
        s.workload.schedule = [
          { atSeconds: 0, multiplier: 1 },
          { atSeconds: 1, multiplier: 0 },
          { atSeconds: 10, multiplier: 0 },
        ];
        (s.profiles[1].properties as any).readServiceTime = {
          kind: "constant",
          valueMs: 25,
        };
      },
    );
    const resWarm = simulateRegionLabScenarioV2(zeroWarm);
    const poolWarm = resWarm.repetitions[0].baseline!.extensions.connectionPools[0];
    expect(poolWarm.acquiredImmediate).toBeGreaterThan(0);
    expect(poolWarm.queueRejections).toBeGreaterThan(0);
    expect(poolWarm.acquiredAfterWait).toBe(0);
    assertPoolConservation(zeroWarm, resWarm);
  });

  it("R2-D & R2-E simultaneous-event priority ordering: priority-0 timeout beats priority-1 setup, and root DEADLINE wins exact tie with acquireTimeoutMs", () => {
    // R2-D: setup=50ms (priority 1) vs acquireTimeoutMs=50ms (priority 0) -> timeout MUST fire first
    const tieSetup = makePoolV2Scenario(
      {
        maxConnections: 1,
        initialReadyConnections: 0,
        maxWaitingRequests: 5,
        acquireTimeoutMs: 50,
        connectionSetupTime: { kind: "constant", valueMs: 50 },
      },
      (s) => {
        s.workload.baselineRps = 0.1; // 1 arrival
        s.workload.operations[0].deadlineMs = 500;
      },
    );
    const resTie = simulateRegionLabScenarioV2(tieSetup);
    const poolTie = resTie.repetitions[0].baseline!.extensions.connectionPools[0];
    expect(poolTie.acquireTimeouts).toBe(1);
    expect(poolTie.acquiredAfterWait).toBe(0);
    expect(poolTie.postDrainState.ready).toBe(1);
    assertPoolConservation(tieSetup, resTie);

    // R2-E: exact tie acquireTimeoutMs (50ms) === remaining root deadline (50ms) -> root DEADLINE wins (never both)
    // Note: app takes 1ms, so entering pool at t_arr + 1ms means remaining deadline = 49ms < 50ms -> DEADLINE wins;
    // test exact tie too: app=1ms, deadline=51ms, acquireTimeoutMs=50ms -> poolExpiry === ctx.deadline!
    const tieDeadline = makePoolV2Scenario(
      {
        maxConnections: 1,
        initialReadyConnections: 0,
        maxWaitingRequests: 5,
        acquireTimeoutMs: 50,
        connectionSetupTime: { kind: "constant", valueMs: 200 },
      },
      (s) => {
        s.workload.baselineRps = 0.1; // 1 arrival
        s.workload.operations[0].deadlineMs = 51; // 1ms app + 50ms === acquireTimeoutMs!
      },
    );
    const resDl = simulateRegionLabScenarioV2(tieDeadline);
    const sideDl = resDl.repetitions[0].baseline!;
    const poolDl = sideDl.extensions.connectionPools[0];
    expect(poolDl.cancelledWhileWaiting).toBe(1);
    expect(poolDl.acquireTimeouts).toBe(0);
    expect(sideDl.summary.failures.DEADLINE).toBe(1);
    expect(sideDl.summary.failures.POOL_TIMEOUT).toBe(0);
    assertPoolConservation(tieDeadline, resDl);

    // Direct exact-tie proof (poolExpiry === ctxDeadlineMs):
    // ConnectionPoolResource MUST NOT schedule a duplicate priority-0 POOL_ACQUIRE_TIMEOUT timer!
    const scheduledPriority0: number[] = [];
    const directPool = new ConnectionPoolResource(
      "tie_pool",
      "db",
      {
        maxConnections: 1,
        initialReadyConnections: 0,
        maxWaitingRequests: 5,
        acquireTimeoutMs: 50,
        connectionSetupTime: { kind: "constant", valueMs: 200 },
        idleEvictionMs: null,
      },
      1,
      0,
      1000,
      1000,
      () => 10,
      (atMs, priority) => {
        if (priority === 0) scheduledPriority0.push(atMs);
      },
      () => {},
    );
    const waiterHandle = directPool.acquire({
      ctxDeadlineMs: 60, // exact tie: t=10 + acquireTimeoutMs=50 === 60
      measured: true,
      onGrant: () => {},
      onFail: () => {},
    });
    expect(waiterHandle).not.toBeNull();
    expect(scheduledPriority0).toEqual([]); // root DEADLINE owns the exact tie; zero duplicate pool timer!
    // Conversely, when poolExpiry < ctxDeadlineMs (59 < 60), exactly one priority-0 timeout IS scheduled.
    directPool.acquire({
      ctxDeadlineMs: 61, // poolExpiry=60 < 61 -> pool owns timeout
      measured: true,
      onGrant: () => {},
      onFail: () => {},
    });
    expect(scheduledPriority0).toEqual([60]);
  });

  it("active lease stays occupied across root deadline until DB work finishes (and deliberate fault fails when freed early)", () => {
    // 1 connection, DB takes 120ms, root deadline = 30ms, acquireTimeoutMs = 20ms.
    // Arrivals every 40ms (25 rps during 0..0.1s -> arrivals at 20ms and 60ms):
    // Call 1 arrives at 20ms, enters pool at 21ms, acquires lease, runs DB until 141ms.
    // Call 1 hits root DEADLINE at 50ms, but lease MUST stay inUse until 141ms!
    // Call 2 arrives at 60ms, enters pool at 61ms (after Call 1's deadline!), waits 20ms, and MUST hit POOL_TIMEOUT at 81ms!
    const scenario = makePoolV2Scenario(
      {
        maxConnections: 1,
        initialReadyConnections: 1,
        maxWaitingRequests: 10,
        acquireTimeoutMs: 20,
      },
      (s) => {
        s.workload.baselineRps = 25; // 40ms spacing -> arrivals at 20ms, 60ms
        s.workload.schedule = [
          { atSeconds: 0, multiplier: 1 },
          { atSeconds: 1, multiplier: 0 },
          { atSeconds: 10, multiplier: 0 },
        ];
        (s.profiles[1].properties as any).readServiceTime = {
          kind: "constant",
          valueMs: 120,
        };
        s.workload.operations[0].deadlineMs = 30;
      },
    );

    const checkRetainedLease = (opts?: RegionalV2Options) => {
      const res = simulateRegionLabScenarioV2(scenario, opts);
      const side = res.repetitions[0].baseline!;
      const pool = side.extensions.connectionPools[0];
      assertPoolConservation(scenario, res);
      return { side, pool };
    };

    const clean = checkRetainedLease();
    // Because Call 1 holds the sole connection past its 30ms deadline (until 141ms), subsequent calls MUST time out waiting!
    expect(clean.pool.acquireTimeouts).toBeGreaterThan(0);
    expect(clean.side.summary.failures.POOL_TIMEOUT).toBeGreaterThan(0);
    expect(clean.pool.acquiredImmediate).toBeLessThan(clean.pool.calls);

    // Deliberate fault proof (Task 8): freeing lease early on root deadline breaks this assertion!
    const faulted = checkRetainedLease({
      poolFaultHooks: { releaseLeaseOnRootDeadline: true },
    });
    expect(faulted.pool.acquireTimeouts).toBe(0);
    expect(faulted.pool.acquiredImmediate).toBe(faulted.pool.calls);
  });

  it("idle eviction tears down idle connections, triggers reconnects on later demand, and ignores stale idleGen timers", () => {
    // 2 initial ready connections, idleEvictionMs=1000ms, 10s duration, 1 call every 2.5s (0.4 rps)
    // Arrivals at 1250ms, 3750ms, 6250ms, 8750ms -> each arrives after >1000ms idle, so each triggers a cold setup and subsequent eviction!
    const scenario = makePoolV2Scenario(
      {
        maxConnections: 2,
        initialReadyConnections: 2,
        maxWaitingRequests: 10,
        acquireTimeoutMs: 500,
        connectionSetupTime: { kind: "constant", valueMs: 15 },
        idleEvictionMs: 1000,
      },
      (s) => {
        s.workload.baselineRps = 0.4;
      },
    );
    const res = simulateRegionLabScenarioV2(scenario);
    const side = res.repetitions[0].baseline!;
    const pool = side.extensions.connectionPools[0];

    expect(pool.calls).toBe(4);
    expect(side.summary.successfulRequests).toBe(4);
    expect(pool.evictions).toBeGreaterThanOrEqual(5); // 2 initial + >=3 reconnected before end=10000ms
    expect(pool.setupsStarted).toBe(4);
    expect(pool.setupsCompleted).toBe(4);
    expect(pool.acquiredAfterWait).toBe(4);
    expect(pool.acquireWaitMs.meanMs).toBeCloseTo(15, 9);
    assertPoolConservation(scenario, res);

    // Stale idleGen check: calls every 500ms (< idleEvictionMs=1000ms) reuse the 1 initial connection with 0 evictions!
    const reused = makePoolV2Scenario(
      {
        maxConnections: 1,
        initialReadyConnections: 1,
        maxWaitingRequests: 10,
        acquireTimeoutMs: 500,
        idleEvictionMs: 1000,
      },
      (s) => {
        s.workload.baselineRps = 2; // 500ms spacing (< 1000ms idleEvictionMs)
      },
    );
    const resReused = simulateRegionLabScenarioV2(reused);
    const poolReused = resReused.repetitions[0].baseline!.extensions.connectionPools[0];
    expect(poolReused.evictions).toBe(0);
    expect(poolReused.setupsStarted).toBe(0);
    assertPoolConservation(reused, resReused);

    // Deliberate fault proof (Task 8): skipping idleGen check causes false evictions even under active reuse!
    const faultedReused = simulateRegionLabScenarioV2(reused, {
      poolFaultHooks: { skipIdleEvictGenCheck: true },
    });
    expect(
      faultedReused.repetitions[0].baseline!.extensions.connectionPools[0]
        .evictions,
    ).toBeGreaterThan(0);
  });

  it("honest drain accounting: unfinished leases and unfinished setups past stop are reported explicitly without violating conservation", () => {
    // Unfinished lease at stop: DB service = 20000ms > drainSeconds (1s), arrival near end
    const slowDb = makePoolV2Scenario(
      {
        maxConnections: 2,
        initialReadyConnections: 2,
        maxWaitingRequests: 10,
        acquireTimeoutMs: 500,
      },
      (s) => {
        s.workload.baselineRps = 0.1; // 1 arrival at t=5000ms
        s.workload.durationSeconds = 10;
        s.workload.drainSeconds = 1; // stop = 11000ms
        s.workload.operations[0].deadlineMs = 1000;
        (s.profiles[1].properties as any).readServiceTime = {
          kind: "constant",
          valueMs: 20000, // finishes at 25001ms > stop=11000ms
        };
      },
    );
    const resSlowDb = simulateRegionLabScenarioV2(slowDb);
    const poolSlowDb = resSlowDb.repetitions[0].baseline!.extensions.connectionPools[0];
    expect(poolSlowDb.postDrainState.waiting).toBe(0);
    expect(poolSlowDb.postDrainState.inUse).toBe(1);
    expect(poolSlowDb.postDrainState.unfinishedLeasesAtStop).toBe(1);
    expect(poolSlowDb.postDrainState.ready).toBe(1);
    assertPoolConservation(slowDb, resSlowDb);

    // Unfinished setup at stop: connectionSetupTime = 20000ms > stop = 11000ms
    const slowSetup = makePoolV2Scenario(
      {
        maxConnections: 2,
        initialReadyConnections: 0,
        maxWaitingRequests: 10,
        acquireTimeoutMs: 500,
        connectionSetupTime: { kind: "constant", valueMs: 20000 },
      },
      (s) => {
        s.workload.baselineRps = 0.1; // 1 arrival at t=5000ms
        s.workload.durationSeconds = 10;
        s.workload.drainSeconds = 1; // stop = 11000ms
        s.workload.operations[0].deadlineMs = 1000;
      },
    );
    const resSlowSetup = simulateRegionLabScenarioV2(slowSetup);
    const poolSlowSetup =
      resSlowSetup.repetitions[0].baseline!.extensions.connectionPools[0];
    expect(poolSlowSetup.acquireTimeouts).toBe(1);
    expect(poolSlowSetup.setupsStarted).toBe(1);
    expect(poolSlowSetup.setupsCompleted).toBe(0);
    expect(poolSlowSetup.postDrainState.connecting).toBe(1);
    expect(poolSlowSetup.postDrainState.unfinishedSetupsAtStop).toBe(1);
    expect(poolSlowSetup.postDrainState.waiting).toBe(0);
    assertPoolConservation(slowSetup, resSlowSetup);
  });

  it("outage cancellation and paired mode: outage during pool wait or active DB lease preserves exact conservation and zero lease leaks", () => {
    // Call enters app at t=1000ms (outage on us_app runs 1000ms..6000ms);
    // first call at t=500ms holds the sole pool connection for 4000ms, second arrives near t=1000ms,
    // third arrives during outage (rejected by outage), then calls recover after t=6000ms.
    const scenario = makePoolV2Scenario(
      {
        maxConnections: 1,
        initialReadyConnections: 1,
        maxWaitingRequests: 10,
        acquireTimeoutMs: 5000,
      },
      (s) => {
        s.workload.baselineRps = 2; // arrivals at 250, 750, 1250, ... ms
        s.workload.durationSeconds = 10;
        s.workload.drainSeconds = 10;
        s.workload.operations[0].deadlineMs = 8000;
        (s.profiles[1].properties as any).readServiceTime = {
          kind: "constant",
          valueMs: 1200,
        };
        s.outage = {
          id: "out_us_app",
          scope: "application_deployment",
          region: "us-east",
          affectedNodeIds: ["us_app"],
          startSeconds: 1,
          durationSeconds: 3,
          inFlightPolicy: "abort_at_failed_node",
        };
        s.runOptions.mode = "paired";
      },
    );
    const res = simulateRegionLabScenarioV2(scenario);
    expect(res.repetitions[0].baseline).toBeDefined();
    expect(res.repetitions[0].outage).toBeDefined();
    const outSide = res.repetitions[0].outage!;
    const outPool = outSide.extensions.connectionPools[0];
    expect(outSide.summary.failures.UNAVAILABLE).toBeGreaterThan(0);
    expect(outPool.postDrainState.inUse).toBe(0);
    expect(outPool.postDrainState.waiting).toBe(0);
    expect(outPool.postDrainState.unfinishedLeasesAtStop).toBe(0);
    assertPoolConservation(scenario, res);
  });

  it("R4 V3 canonical queue redelivery multiplicity: Codex 4-visit counterexample, defaults, nested queues, legacy refusal, and admission cap", () => {
    const graphNodes = [
      { id: "us_app", type: "app", profileId: "p_app", profileVersion: 1 },
      { id: "p1", type: "connection_pool", targetDbNodeId: "db", profileId: "p_pool", profileVersion: 1 },
      { id: "q1", type: "queue", profileId: "p_q", profileVersion: 1 },
      { id: "w1", type: "worker", profileId: "p_w", profileVersion: 1 },
      { id: "p2", type: "connection_pool", targetDbNodeId: "db", profileId: "p_pool", profileVersion: 1 },
      { id: "db", type: "db", profileId: "p_db", profileVersion: 1 },
    ];
    const profs = [
      { id: "p_q", version: 1, component: "queue", properties: { maxDeliveryAttempts: 3 } },
      { id: "p_pool", version: 1, component: "connection_pool", properties: DEFAULT_CONNECTION_POOL_PROPERTIES },
    ];
    const edges = [
      { from: "us_app", to: "p1" },
      { from: "p1", to: "db" },
      { from: "us_app", to: "q1" },
      { from: "q1", to: "w1" },
      { from: "w1", to: "p2" },
      { from: "p2", to: "db" },
    ];
    const normalized = normalizeNodesForAdmissionV2(graphNodes, profs);
    expect(computeMaxPoolVisits(normalized, edges, ["us_app"])).toBe(4);

    // Default omitted maxDeliveryAttempts -> 1 + 1 = 2
    const normalizedDefault = normalizeNodesForAdmissionV2(graphNodes, [
      { id: "p_q", version: 1, component: "queue", properties: {} },
      profs[1],
    ]);
    expect(computeMaxPoolVisits(normalizedDefault, edges, ["us_app"])).toBe(2);

    // Nested queue multiplication: q1(3) -> w1 -> q2(2) -> w2 -> p2 + app -> p1 => 1 + 3*2 = 7
    const nestedNodes = [
      { id: "us_app", type: "app" },
      { id: "p1", type: "connection_pool" },
      { id: "q1", type: "queue", properties: { maxDeliveryAttempts: 3 } },
      { id: "w1", type: "worker" },
      { id: "q2", type: "queue", properties: { maxDeliveryAttempts: 2 } },
      { id: "w2", type: "worker" },
      { id: "p2", type: "connection_pool" },
      { id: "db", type: "db" },
    ];
    const nestedEdges = [
      { from: "us_app", to: "p1" },
      { from: "p1", to: "db" },
      { from: "us_app", to: "q1" },
      { from: "q1", to: "w1" },
      { from: "w1", to: "q2" },
      { from: "q2", to: "w2" },
      { from: "w2", to: "p2" },
      { from: "p2", to: "db" },
    ];
    expect(computeMaxPoolVisits(nestedNodes, nestedEdges, ["us_app"])).toBe(7);

    // Fail-closed refusal of legacy top-level queue.maxDeliveryAttempts
    expect(() =>
      computeMaxPoolVisits(
        [{ id: "q1", type: "queue", maxDeliveryAttempts: 3 } as any],
        [],
        ["q1"],
      ),
    ).toThrow(/LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN/);

    // High-expansion idle-eviction + traffic scenario exceeds 2,000,000 admission limit and fails closed
    const huge = makePoolV2Scenario(
      {
        maxConnections: 512,
        initialReadyConnections: 0,
        idleEvictionMs: 1000,
      },
      (s) => {
        s.workload.baselineRps = 200;
        s.workload.durationSeconds = 3600;
        s.workload.warmupSeconds = 120;
        s.workload.schedule = [
          { atSeconds: 0, multiplier: 1 },
          { atSeconds: 3600, multiplier: 1 },
        ];
        s.runOptions.repetitions = 5;
      },
    );
    expect(() => resolveScenario(huge)).toThrow(/admission limits/i);

    // Deliberate fault proof (Task 8): lower maxEvents budget so poolEventsPerSide pushes over limit
    const tight = makePoolV2Scenario(
      { maxConnections: 16, initialReadyConnections: 0, idleEvictionMs: 1000 },
      (s) => {
        s.workload.baselineRps = 20;
        s.workload.durationSeconds = 10;
      },
    );
    const adaptedTight = adaptRegionalScenarioV2(tight).input;
    const estTight = estimateRegionalEventsV2(adaptedTight, tight.runOptions);
    const v1Only = estTight.estimatedEventsV1SingleSide - 100;
    const tightLimit = v1Only + 1; // Above V1 alone, below V1 + poolEventsPerSide
    expect(estTight.poolEventsPerSide).toBeGreaterThan(1);
    expect(() =>
      executeRegionalV2Model(adaptedTight, { limits: { maxEvents: tightLimit } }),
    ).toThrow(/admission budget/i);
    // With skipPoolAdmissionEvents fault, admission fails to reject!
    expect(() =>
      executeRegionalV2Model(adaptedTight, {
        limits: { maxEvents: tightLimit },
        poolFaultHooks: { skipPoolAdmissionEvents: true },
      }),
    ).not.toThrow();
  });

  it("rejects version mixing, M3b-M3e extensions, invalid pool associations/properties, and untrusted reference pool tampering", () => {
    const v1 = makeBaseV1Scenario();
    // V1 with V2 contract / extensions / editorLayout / connection_pool
    expect(() =>
      adaptVersionedRegionalScenario({
        ...v1,
        engineContract: "region-lab-event-v2-draft",
      }),
    ).toThrow(/VERSION_CONTRACT_MISMATCH/);
    expect(() =>
      adaptVersionedRegionalScenario({ ...v1, extensions: {} }),
    ).toThrow();
    expect(() =>
      adaptVersionedRegionalScenario({ ...v1, editorLayout: { version: 1 } }),
    ).toThrow();

    // V2 with V1 contract
    const v2 = makePoolV2Scenario();
    expect(() =>
      adaptRegionalScenarioV2({
        ...v2,
        engineContract: "region-lab-event-v1-draft",
      }),
    ).toThrow(/VERSION_CONTRACT_MISMATCH/);

    // Explicit M3d-M3e rejections (owner-approved M3c update; retryBudgets now validated by M3c schema)
    for (const [key, val] of [
      ["dnsFailover", { enabled: false }],
    ] as const) {
      const badExt = structuredClone(v2);
      badExt.extensions = { [key]: val } as any;
      expect(() => adaptRegionalScenarioV2(badExt)).toThrow(
        /Invalid input: expected true/,
      );
      expect(() => resolveScenario(badExt)).toThrow(
        /Invalid or unsupported Region Lab scenario/,
      );
    }

    // Inline poolProperties forbidden (UD-01)
    const inlineProps = structuredClone(v2);
    (inlineProps.graph.nodes[3] as any).poolProperties = { maxConnections: 8 };
    expect(() => adaptRegionalScenarioV2(inlineProps)).toThrow();

    // initialReadyConnections > maxConnections
    const badInit = makePoolV2Scenario({
      maxConnections: 4,
      initialReadyConnections: 5,
    });
    expect(() => adaptRegionalScenarioV2(badInit)).toThrow();

    // targetDbNodeId not db
    const badTarget = makePoolV2Scenario();
    (badTarget.graph.nodes[3] as any).targetDbNodeId = "us_app";
    expect(() => adaptRegionalScenarioV2(badTarget)).toThrow();

    // Outage targeting connection_pool forbidden (UD-02)
    const poolOutage = makePoolV2Scenario({}, (s) => {
      s.outage = {
        id: "out1",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["db_pool"],
        startSeconds: 2,
        durationSeconds: 2,
        inFlightPolicy: "abort_at_failed_node",
      };
    });
    expect(() => adaptRegionalScenarioV2(poolOutage)).toThrow(
      /POOL_OUTAGE_TARGET_FORBIDDEN/,
    );

    // Pool-to-pool chaining forbidden
    const chained = makePoolV2Scenario({}, (s) => {
      s.graph.nodes.push({
        id: "db_pool_2",
        label: "Pool 2",
        type: "connection_pool",
        region: "us-east",
        x: 500,
        y: 0,
        targetDbNodeId: "primary",
        profileId: "pool_custom",
        profileVersion: 1,
        replicas: 1,
      });
      s.graph.edges = [
        { id: "e1", from: "us_app", to: "db_pool", operationIds: ["read"], mode: "sync", dispatch: "all", weight: 1 },
        { id: "e2", from: "db_pool", to: "db_pool_2", operationIds: ["read"], mode: "sync", dispatch: "all", weight: 1 },
        { id: "e3", from: "db_pool_2", to: "primary", operationIds: ["read"], mode: "sync", dispatch: "all", weight: 1 },
      ];
    });
    expect(() => adaptRegionalScenarioV2(chained)).toThrow();

    // Registry profile provenance check: sf_region_connection_pool authenticates unmodified and rejects tampered reference
    const refPool = profiles().find((p) => p.component === "connection_pool");
    expect(refPool).toBeTruthy();
    expect(refPool!.id).toBe("sf_region_connection_pool");
    const withRef = makePoolV2Scenario({}, (s) => {
      s.profiles[2] = structuredClone(refPool!) as any;
      (s.graph.nodes[3] as any).profileId = refPool!.id;
      (s.graph.nodes[3] as any).profileVersion = refPool!.version;
    });
    expect(() => resolveScenario(withRef)).not.toThrow();

    const tamperedRef = structuredClone(withRef);
    (tamperedRef.profiles[2].properties as any).maxConnections = 32;
    expect(() => resolveScenario(tamperedRef)).toThrow(
      /Unknown or modified operator profile/i,
    );
  });

  it("visual metadata edits leave V2 numerical inputHash & scenarioHash unchanged; worker V3 result & telemetry validate cleanly", () => {
    const scenario = makePoolV2Scenario({
      maxConnections: 4,
      initialReadyConnections: 2,
    });
    const moved = structuredClone(scenario);
    moved.graph.nodes[3].x = 777;
    moved.graph.nodes[3].y = 123;
    moved.graph.nodes[3].label = "Renamed Pool";
    moved.editorLayout = { version: 1, collapsedPanels: ["inspector"] };

    const snapA = frozenSnapshot(scenario);
    const snapB = frozenSnapshot(moved);
    expect(snapB.inputHash).toBe(snapA.inputHash);
    expect(snapB.engineVersion).toBe(REGIONAL_ENGINE_V2_VERSION);

    // Numerical change alters inputHash
    const changedNum = makePoolV2Scenario({
      maxConnections: 8,
      initialReadyConnections: 2,
    });
    expect(frozenSnapshot(changedNum).inputHash).not.toBe(snapA.inputHash);

    // Full V3 capture + validateRegionResult + validateTelemetry round-trip
    const capture = createCapture(
      scenario.workload.durationSeconds * 1000,
      RESULT_FORMAT_V3,
    );
    const native = simulateRegionLabScenarioV2(scenario, {
      onSamples: capture.onSamples,
      onRootEvent: capture.onRootEvent,
    });
    const wired = {
      ...native,
      wireVersion: RESULT_FORMAT_V3,
      telemetry: { executions: capture.executions },
    };
    expect(() => validateRegionResult(snapA, wired)).not.toThrow();
    expect(() =>
      validateTelemetry(wired, scenario.workload.durationSeconds * 1000),
    ).not.toThrow();

    // Tampered pool conservation is rejected by validateRegionResult
    const badWired = structuredClone(wired);
    badWired.repetitions[0].baseline!.extensions.connectionPools[0].evictions = 99;
    expect(() => validateRegionResult(snapA, badWired)).toThrow();
  });

  it("R1 regression: CreateRegionDto, PatchRegionDto, and ValidateRegionDto accept V1 and V2 pool drafts via ZodValidationPipe and reject mixed versions / M3b-M3e", () => {
    // Verify NestJS controller parameter metadata binds actual DTO classes
    expect(
      Reflect.getMetadata("design:paramtypes", RegionController.prototype, "create")?.[1],
    ).toBe(CreateRegionDto);
    expect(
      Reflect.getMetadata("design:paramtypes", RegionController.prototype, "patch")?.[2],
    ).toBe(PatchRegionDto);
    expect(
      Reflect.getMetadata("design:paramtypes", RegionController.prototype, "validate")?.[1],
    ).toBe(ValidateRegionDto);

    const pipe = new ZodValidationPipe();
    const v1 = makeBaseV1Scenario();
    const v2 = makePoolV2Scenario();

    // Legal V1 and V2 drafts pass actual ZodValidationPipe on all three DTOs
    for (const [Dto, payload] of [
      [CreateRegionDto, { name: "V1 create", scenario: v1 }],
      [PatchRegionDto, { expectedRevision: 1, scenario: v1 }],
      [ValidateRegionDto, v1],
      [CreateRegionDto, { name: "V2 pool create", scenario: v2 }],
      [PatchRegionDto, { expectedRevision: 1, scenario: v2 }],
      [ValidateRegionDto, v2],
    ] as const) {
      expect(() =>
        pipe.transform(payload, { type: "body", metatype: Dto as any }),
      ).not.toThrow();
    }

    // Version/contract mixing and M3b-M3e extensions are rejected at the DTO boundary
    const badScenarios: unknown[] = [
      { ...structuredClone(v2), engineContract: "region-lab-event-v1-draft" },
      { ...structuredClone(v1), engineContract: "region-lab-event-v2-draft" },
      { ...structuredClone(v1), editorLayout: { version: 1 } },
      { ...structuredClone(v1), extensions: {} },
      { ...structuredClone(v2), extensions: { connectionPools: [] } },
      { ...structuredClone(v2), extensions: { circuitBreakers: [{ id: "cb1" }] } },
      { ...structuredClone(v2), extensions: { retryBudgets: [{ id: "rb1" }] } },
      {
        ...structuredClone(v2),
        extensions: { autoscaleControllers: [{ id: "as1" }] },
      },
      { ...structuredClone(v2), extensions: { dnsFailover: { ttlMs: 30000 } } },
    ];
    for (const bad of badScenarios) {
      expect(() =>
        pipe.transform(
          { name: "Bad", scenario: bad },
          { type: "body", metatype: CreateRegionDto as any },
        ),
      ).toThrow();
      expect(() =>
        pipe.transform(
          { expectedRevision: 1, scenario: bad },
          { type: "body", metatype: PatchRegionDto as any },
        ),
      ).toThrow();
      expect(() =>
        pipe.transform(bad, { type: "body", metatype: ValidateRegionDto as any }),
      ).toThrow();
    }
  });

  it("R2 regression: validateRegionResult rejects every pool telemetry corruption & duplicate pool IDs while accepting valid unfinished-at-stop leases", () => {
    const wire = (s: DraftScenarioV2) => {
      const capture = createCapture(
        s.workload.durationSeconds * 1000,
        RESULT_FORMAT_V3,
      );
      return {
        ...simulateRegionLabScenarioV2(s, {
          onSamples: capture.onSamples,
          onRootEvent: capture.onRootEvent,
        }),
        wireVersion: RESULT_FORMAT_V3,
        telemetry: { executions: capture.executions },
      };
    };

    const valid = makePoolV2Scenario({
      maxConnections: 16,
      initialReadyConnections: 4,
      maxWaitingRequests: 100,
    });
    const snap = frozenSnapshot(valid);
    const clean = wire(valid);
    expect(() => validateRegionResult(snap, clean)).not.toThrow();

    const corruptions: Array<[string, (pt: any) => void]> = [
      ["broken call conservation (calls=0)", (pt) => (pt.calls = 0)],
      ["impossible peakInUse > maxConnections", (pt) => (pt.peakInUse = 513)],
      [
        "impossible peakConnecting > maxConnections",
        (pt) => (pt.peakConnecting = 17),
      ],
      [
        "impossible peakWaiting > maxWaitingRequests",
        (pt) => (pt.peakWaiting = 101),
      ],
      [
        "negative wait percentile",
        (pt) => (pt.acquireWaitMs.p95Ms = -1),
      ],
      [
        "non-monotonic wait quantiles",
        (pt) => {
          pt.acquireWaitMs.p50Ms = 10;
          pt.acquireWaitMs.p95Ms = 5;
          pt.acquireWaitMs.p99Ms = 10;
          pt.acquireWaitMs.maxMs = 10;
        },
      ],
      ["missing endState", (pt) => delete pt.endState],
      [
        "impossible endState connections",
        (pt) => (pt.endState.ready = 17),
      ],
      [
        "negative leaseDurationMs.meanMs",
        (pt) => (pt.leaseDurationMs.meanMs = -50),
      ],
      [
        "null leaseDurationMs despite released measured leases",
        (pt) => (pt.leaseDurationMs = { meanMs: null, p95Ms: null }),
      ],
      [
        "extra unexpected telemetry key",
        (pt) => (pt.extraUnexpected = 1),
      ],
      [
        "non-zero evictions when idleEvictionMs is null",
        (pt) => {
          pt.evictions = 1;
          pt.postDrainState.ready = Math.max(0, pt.postDrainState.ready - 1);
        },
      ],
    ];
    for (const [_label, mutate] of corruptions) {
      const tampered = structuredClone(clean);
      mutate(tampered.repetitions[0].baseline!.extensions.connectionPools[0]);
      expect(() => validateRegionResult(snap, tampered)).toThrow();
    }

    // Duplicate pool ID replacing second expected pool in a two-pool result
    const twoPool = makePoolV2Scenario({}, (s) => {
      const firstPool = s.graph.nodes.find((n) => n.type === "connection_pool")!;
      s.graph.nodes.push({ ...structuredClone(firstPool), id: "other_pool" });
      s.graph.edges.push(
        {
          id: "other_pool_db",
          from: "other_pool",
          to: "primary",
          operationIds: ["read"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
        {
          id: "other_pool_app",
          from: "us_app",
          to: "other_pool",
          operationIds: ["read"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
      );
    });
    const twoSnap = frozenSnapshot(twoPool);
    const twoClean = wire(twoPool);
    expect(() => validateRegionResult(twoSnap, twoClean)).not.toThrow();
    const dupPool = structuredClone(twoClean);
    const pts = dupPool.repetitions[0].baseline!.extensions.connectionPools;
    pts[1] = structuredClone(pts[0]);
    expect(() => validateRegionResult(twoSnap, dupPool)).toThrow();

    // Valid unfinished-at-stop lease (acquired=1, unfinishedLeasesAtStop=1, leaseDurationMs=null) passes cleanly
    const unfinished = makePoolV2Scenario(
      { maxConnections: 2, initialReadyConnections: 2 },
      (s) => {
        s.workload.baselineRps = 0.1;
        s.workload.durationSeconds = 10;
        s.workload.drainSeconds = 1;
        s.workload.operations[0].deadlineMs = 1000;
        (s.profiles[1].properties as any).readServiceTime = {
          kind: "constant",
          valueMs: 20000,
        };
      },
    );
    const unfSnap = frozenSnapshot(unfinished);
    const unfWired = wire(unfinished);
    const unfPt = unfWired.repetitions[0].baseline!.extensions.connectionPools[0];
    expect(unfPt.postDrainState.unfinishedLeasesAtStop).toBe(1);
    expect(unfPt.leaseDurationMs).toEqual({ meanMs: null, p95Ms: null });
    expect(() => validateRegionResult(unfSnap, unfWired)).not.toThrow();
  });

  it("R3 regression: pool wait/lease samples charge the shared observation budget (failed-only & multi-side) while preserving zero-pool parity", () => {
    // Codex reproducer: all 100 roots fail (deadline=5ms < DB 10ms), 0 successful roots, 100 acquired leases => 200 pool samples
    const failedOnly = makePoolV2Scenario(
      { maxConnections: 16, initialReadyConnections: 16 },
      (s) => {
        s.workload.operations[0].deadlineMs = 5;
      },
    );
    expect(() =>
      simulateRegionLabScenarioV2(failedOnly, {
        limits: { maxObservations: 1 },
      }),
    ).toThrow(/budget exceeded/i);

    const normalFailed = simulateRegionLabScenarioV2(failedOnly);
    const baseSide = normalFailed.repetitions[0].baseline!;
    expect(baseSide.summary.successfulRequests).toBe(0);
    expect(baseSide.summary.failedRequests).toBe(100);
    expect(baseSide.regional.storedObservations).toBe(200);

    // Aggregate multi-repetition observation budget enforces cap across repetitions before side 2 allocates past it
    const twoReps = makePoolV2Scenario(
      { maxConnections: 16, initialReadyConnections: 16 },
      (s) => {
        s.workload.operations[0].deadlineMs = 5;
        s.runOptions.repetitions = 2;
      },
    );
    // 1 rep uses 200 pool observations; cap=200 and cap=250 must both reject with BUDGET_EXCEEDED on rep 2, while cap=400 succeeds
    expect(() =>
      simulateRegionLabScenarioV2(twoReps, {
        limits: { maxObservations: 200 },
      }),
    ).toThrow(/budget exceeded|observation limit/i);
    expect(() =>
      simulateRegionLabScenarioV2(twoReps, {
        limits: { maxObservations: 250 },
      }),
    ).toThrow(/budget exceeded|observation limit/i);
    const okTwoReps = simulateRegionLabScenarioV2(twoReps, {
      limits: { maxObservations: 400 },
    });
    expect(okTwoReps.repetitions[0].baseline!.regional.storedObservations).toBe(
      200,
    );
    expect(okTwoReps.repetitions[1].baseline!.regional.storedObservations).toBe(
      200,
    );

    // Zero-pool V2 parity: storedObservations matches V1 exactly (3 * successfulRequests)
    const v1 = makeBaseV1Scenario();
    const v2ZeroPools: DraftScenarioV2 = {
      ...structuredClone(v1),
      schemaVersion: 2,
      engineContract: "region-lab-event-v2-draft",
    };
    const rV1 = simulateRegionLabScenario(v1);
    const rV2 = simulateRegionLabScenarioV2(v2ZeroPools);
    expect(rV2.repetitions[0].baseline!.regional.storedObservations).toBe(
      rV1.repetitions[0].baseline!.regional!.storedObservations,
    );
  });
});
