import { ZodValidationPipe } from "nestjs-zod";
import { RegionController } from "@/modules/region-lab/region.controller";
import {
  CreateRegionDto,
  PatchRegionDto,
  ValidateRegionDto,
} from "@/modules/region-lab/region.dto";
import {
  codeDigest,
  frozenSnapshot,
  resolveScenario,
} from "@/modules/region-lab/region-policy";
import {
  CircuitBreakerResource,
  BREAKER_STATE_CLOSED,
  BREAKER_STATE_HALF_OPEN,
  BREAKER_STATE_OPEN,
} from "@/modules/region-lab/engine/v2/circuit-breaker";
import {
  REGIONAL_ENGINE_V2_VERSION,
  simulateRegionalExperimentV2,
  simulateRegionalV2,
  simulateRegionLabScenarioV2,
} from "@/modules/region-lab/engine/v2/regional-engine-v2";
import {
  adaptRegionalScenarioV2,
  BREAKER_COUNTABLE_FAILURES,
  DEFAULT_CIRCUIT_BREAKER,
  DEFAULT_CONNECTION_POOL_PROPERTIES,
  estimateRegionalEventsV2,
  type CircuitBreakerDraft,
  type DraftScenarioV2,
} from "@/modules/region-lab/engine/v2/scenario-v2";
import {
  createCapture,
  RESULT_FORMAT_V3,
  validateTelemetry,
} from "@/modules/region-lab/results/result-codec";
import { RegionResults } from "@/modules/region-lab/results/region-results.service";
import { validateRegionResult } from "@/modules/region-lab/worker/region-result";

function makeBreakerDraft(
  overrides: Partial<CircuitBreakerDraft> = {},
): CircuitBreakerDraft {
  return {
    id: "cb_app_to_ext",
    label: "App to external breaker",
    enabled: true,
    scope: {
      kind: "edge",
      edgeId: "app_to_ext",
      operationIds: ["read"],
    },
    windowMs: DEFAULT_CIRCUIT_BREAKER.windowMs,
    minimumSamples: DEFAULT_CIRCUIT_BREAKER.minimumSamples,
    failureRateThreshold: DEFAULT_CIRCUIT_BREAKER.failureRateThreshold,
    countedFailures: [...BREAKER_COUNTABLE_FAILURES],
    openDurationMs: DEFAULT_CIRCUIT_BREAKER.openDurationMs,
    halfOpenMaxProbes: DEFAULT_CIRCUIT_BREAKER.halfOpenMaxProbes,
    halfOpenSuccessesToClose: DEFAULT_CIRCUIT_BREAKER.halfOpenSuccessesToClose,
    ...overrides,
  };
}

function makeBreakerV2Scenario(
  mutate?: (s: DraftScenarioV2) => void,
): DraftScenarioV2 {
  const s: DraftScenarioV2 = {
    schemaVersion: 2,
    engineContract: "region-lab-event-v2-draft",
    regions: ["us-east"],
    profiles: [
      {
        id: "app_p",
        version: 1,
        label: "App",
        origin: "custom",
        provenance: "M3b test app",
        component: "app",
        properties: {
          serviceTime: { kind: "constant", valueMs: 1 },
          serviceSlotsPerReplica: 64,
          waitingCapacity: 500,
        },
      },
      {
        id: "cache_p",
        version: 1,
        label: "Downstream svc",
        origin: "custom",
        provenance: "M3b test downstream",
        component: "cache",
        properties: {
          serviceTime: { kind: "constant", valueMs: 1 },
          serviceSlotsPerReplica: 64,
          waitingCapacity: 500,
          hitRatio: 0,
          hitTime: { kind: "constant", valueMs: 1 },
        },
      },
      {
        id: "db_p",
        version: 1,
        label: "DB",
        origin: "custom",
        provenance: "M3b test db",
        component: "db",
        properties: {
          readServiceTime: { kind: "constant", valueMs: 1 },
          writeServiceTime: { kind: "constant", valueMs: 1 },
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
          type: "client",
          region: "us-east",
          x: 0,
          y: 0,
        },
        {
          id: "us_app",
          label: "US app",
          type: "app",
          region: "us-east",
          x: 200,
          y: 0,
          profileId: "app_p",
          profileVersion: 1,
          replicas: 1,
        },
        {
          id: "us_mid",
          label: "US mid",
          type: "cache",
          region: "us-east",
          x: 400,
          y: 0,
          profileId: "cache_p",
          profileVersion: 1,
          replicas: 1,
        },
        {
          id: "primary",
          label: "Primary DB",
          type: "db",
          region: "us-east",
          x: 600,
          y: 0,
          profileId: "db_p",
          profileVersion: 1,
          replicas: 1,
        },
      ],
      edges: [
        {
          id: "app_to_mid",
          from: "us_app",
          to: "us_mid",
          operationIds: ["read"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
        {
          id: "mid_to_db",
          from: "us_mid",
          to: "primary",
          operationIds: ["read"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
      ],
    },
    network: [
      {
        from: "us-east",
        to: "us-east",
        oneWayDelay: { kind: "constant", valueMs: 0 },
        bandwidthMbps: 100000,
        provenance: "M3b test local",
      },
    ],
    routing: [
      {
        originRegion: "us-east",
        operationId: "read",
        policy: "explicit",
        primaryEntryNodeId: "us_app",
        fallbackEntryNodeIds: [],
        detectionMs: 1000,
        switchMs: 100,
        failbackMs: 1000,
        returnOnRecovery: true,
      },
    ],
    workload: {
      baselineRps: 20,
      arrival: "constant_rate",
      durationSeconds: 10,
      warmupSeconds: 0,
      drainSeconds: 2,
      regionalShares: [{ region: "us-east", shareBps: 10000 }],
      operations: [
        {
          id: "read",
          label: "Read",
          kind: "read",
          shareBps: 10000,
          requestBytes: 0,
          responseBytes: 0,
          deadlineMs: 1000,
          idempotent: true,
          retry: {
            maxAttempts: 3,
            baseBackoffMs: 10,
            maxBackoffMs: 50,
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
      p95Ms: 250,
      errorBudgetRatio: 0.05,
      perRegion: [],
    },
    runOptions: {
      mode: "baseline",
      seed: 42,
      repetitions: 1,
    },
    extensions: {
      circuitBreakers: [
        makeBreakerDraft({
          id: "cb_app_to_mid",
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
          windowMs: 5000,
          minimumSamples: 5,
          failureRateThreshold: 0.5,
          openDurationMs: 2000,
          halfOpenMaxProbes: 3,
          halfOpenSuccessesToClose: 2,
        }),
      ],
    },
  };
  mutate?.(s);
  return s;
}

describe("Stage 9 M3b — Circuit Breaker Contract, FSM, UD-05, Admission & Validation", () => {
  it("enforces strict schema, topology, scope, self-count, probe bounds, global IDs, and M3c-M3e rejections (including disabled breakers)", () => {
    const valid = makeBreakerV2Scenario();
    expect(() => adaptRegionalScenarioV2(valid)).not.toThrow();
    expect(() => resolveScenario(valid)).not.toThrow();

    // 1. Unknown edge (even when enabled: false)
    const unknownEdge = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers![0].enabled = false;
      s.extensions!.circuitBreakers![0].scope.edgeId = "missing_edge";
    });
    expect(() => adaptRegionalScenarioV2(unknownEdge)).toThrow(
      /BREAKER_UNKNOWN_EDGE/,
    );

    // 2. Async edge forbidden (C04) & queue->worker forbidden
    const queueScenario = makeBreakerV2Scenario((s) => {
      s.profiles.push(
        {
          id: "q_p",
          version: 1,
          label: "Q",
          origin: "custom",
          provenance: "test",
          component: "queue",
          properties: {
            maxDepthJobs: 100,
            ackTime: { kind: "constant", valueMs: 1 },
            overflowPolicy: "reject_new",
            maxDeliveryAttempts: 1,
            redeliveryDelayMs: 100,
          },
        },
        {
          id: "w_p",
          version: 1,
          label: "W",
          origin: "custom",
          provenance: "test",
          component: "worker",
          properties: {
            serviceTime: { kind: "constant", valueMs: 1 },
            serviceSlotsPerReplica: 4,
            waitingCapacity: 0,
          },
        },
      );
      s.graph.nodes.push(
        {
          id: "q1",
          label: "Queue",
          type: "queue",
          region: "us-east",
          x: 400,
          y: 120,
          profileId: "q_p",
          profileVersion: 1,
          replicas: 1,
        },
        {
          id: "w1",
          label: "Worker",
          type: "worker",
          region: "us-east",
          x: 600,
          y: 120,
          profileId: "w_p",
          profileVersion: 1,
          replicas: 1,
        },
      );
      s.graph.edges.push(
        {
          id: "app_to_q",
          from: "us_app",
          to: "q1",
          operationIds: ["read"],
          mode: "async",
          dispatch: "all",
          weight: 1,
        },
        {
          id: "q_to_w",
          from: "q1",
          to: "w1",
          operationIds: ["read"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
      );
    });
    const asyncBreaker = structuredClone(queueScenario);
    asyncBreaker.extensions!.circuitBreakers![0].scope.edgeId = "app_to_q";
    expect(() => adaptRegionalScenarioV2(asyncBreaker)).toThrow(
      /BREAKER_ASYNC_EDGE_FORBIDDEN/,
    );

    const qwBreaker = structuredClone(queueScenario);
    qwBreaker.extensions!.circuitBreakers![0].scope.edgeId = "q_to_w";
    expect(() => adaptRegionalScenarioV2(qwBreaker)).toThrow(
      /BREAKER_QUEUE_WORKER_FORBIDDEN/,
    );

    // 3. Unknown operation & duplicate operation
    const unknownOp = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers![0].scope.operationIds = ["write_missing"];
    });
    expect(() => adaptRegionalScenarioV2(unknownOp)).toThrow(
      /BREAKER_UNKNOWN_OPERATION/,
    );

    const dupOp = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers![0].scope.operationIds = ["read", "read"];
    });
    expect(() => adaptRegionalScenarioV2(dupOp)).toThrow(
      /BREAKER_DUPLICATE_OPERATION/,
    );

    // 4. Overlapping scope (C05) — even when second breaker is disabled
    const overlap = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers!.push(
        makeBreakerDraft({
          id: "cb_overlap",
          enabled: false,
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
        }),
      );
    });
    expect(() => adaptRegionalScenarioV2(overlap)).toThrow(
      /BREAKER_OVERLAPPING_SCOPE/,
    );

    // 5. CIRCUIT_OPEN self-counting forbidden
    const selfCount = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers![0].countedFailures = [
        "UNAVAILABLE",
        "CIRCUIT_OPEN",
      ];
    });
    expect(() => adaptRegionalScenarioV2(selfCount)).toThrow(
      /BREAKER_SELF_COUNT_FORBIDDEN/,
    );

    // 6. halfOpenSuccessesToClose > halfOpenMaxProbes
    const badProbes = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers![0].halfOpenMaxProbes = 2;
      s.extensions!.circuitBreakers![0].halfOpenSuccessesToClose = 3;
    });
    expect(() => adaptRegionalScenarioV2(badProbes)).toThrow(
      /BREAKER_PROBE_BOUNDS/,
    );

    // 7. Max 16 breakers exceeded
    const tooMany = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers = Array.from({ length: 17 }, (_, i) =>
        makeBreakerDraft({
          id: `cb_${i}`,
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
        }),
      );
    });
    expect(() => adaptRegionalScenarioV2(tooMany)).toThrow(
      /BREAKER_MAX_COUNT_EXCEEDED/,
    );

    // 8. Global ID collision with node ID and edge ID
    const idCollision = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers![0].id = "us_app";
    });
    expect(() => adaptRegionalScenarioV2(idCollision)).toThrow(
      /DUPLICATE_GLOBAL_ID/,
    );

    // 9. DTO ZodValidationPipe accepts valid M3b breaker draft & still rejects M3c-M3e
    expect(
      Reflect.getMetadata("design:paramtypes", RegionController.prototype, "create")?.[1],
    ).toBe(CreateRegionDto);
    const pipe = new ZodValidationPipe();
    expect(() =>
      pipe.transform(
        { name: "Valid M3b", scenario: valid },
        { type: "body", metatype: CreateRegionDto as any },
      ),
    ).not.toThrow();
    expect(() =>
      pipe.transform(
        { expectedRevision: 1, scenario: valid },
        { type: "body", metatype: PatchRegionDto as any },
      ),
    ).not.toThrow();
    expect(() =>
      pipe.transform(valid, { type: "body", metatype: ValidateRegionDto as any }),
    ).not.toThrow();

    // Explicit M3d-M3e rejections (owner-approved M3c update; retryBudgets now validated by M3c schema)
    for (const badExt of [
      { dnsFailover: { enabled: false } },
    ]) {
      const bad = makeBreakerV2Scenario((s) => {
        s.extensions = badExt as any;
      });
      expect(() =>
        pipe.transform(
          { name: "Bad M3c-e", scenario: bad },
          { type: "body", metatype: CreateRegionDto as any },
        ),
      ).toThrow();
      expect(() => adaptRegionalScenarioV2(bad)).toThrow(
        /Invalid input: expected true/,
      );
    }
  });

  it("verifies analytical FSM: rolling window eviction, exact threshold boundary, bounded probes, stale-epoch immunity, priority-2 timer, and UD-05 warmup/drain clipping", () => {
    let clock = 0;
    const timers: Array<{ at: number; priority: number; run: () => void }> = [];
    const schedule = (at: number, priority: number, run: () => void) => {
      timers.push({ at, priority, run });
    };
    const runTimersAt = (targetMs: number) => {
      clock = targetMs;
      timers.sort((a, b) => a.at - b.at || a.priority - b.priority);
      while (timers.length && timers[0].at <= targetMs) {
        const t = timers.shift()!;
        clock = t.at;
        t.run();
      }
      clock = targetMs;
    };

    // Warmup [0, 5000), Measurement [5000, 15000), Drain [15000, 17000]
    const cb = new CircuitBreakerResource(
      {
        id: "cb_unit",
        enabled: true,
        scope: { kind: "edge", edgeId: "e1", operationIds: ["read"] },
        windowMs: 2000,
        minimumSamples: 4,
        failureRateThreshold: 0.5,
        countedFailures: ["UNAVAILABLE", "DEADLINE"],
        openDurationMs: 3000,
        halfOpenMaxProbes: 2,
        halfOpenSuccessesToClose: 2,
      },
      5000,
      15000,
      17000,
      () => clock,
      schedule,
    );

    // 1. Rolling window eviction during warmup:
    // t=100: 2 failures; t=2500: old failures evicted (>2000ms ago), 2 successes + 1 failure => 3 samples (<4), stays CLOSED
    clock = 100;
    const h1 = cb.admit(false)!;
    const h2 = cb.admit(false)!;
    h1.complete("UNAVAILABLE");
    h2.complete("UNAVAILABLE");

    clock = 2500;
    cb.admit(false)!.complete(null);
    cb.admit(false)!.complete(null);
    // Uncounted failure RATE_LIMITED is NOT counted as failure!
    cb.admit(false)!.complete("RATE_LIMITED");
    cb.admit(false)!.complete("UNAVAILABLE"); // 1 failure / 4 samples = 0.25 < 0.5 -> still CLOSED
    expect(timers.length).toBe(0);

    // 2. Trip CLOSED -> OPEN during warmup at t=3500 (2500 + 1000 still in 2000ms window):
    // Keep one in-flight call admitted at t=3400 to test stale-epoch immunity later!
    clock = 3400;
    const inFlightPreOpen = cb.admit(true)!; // measured tag for explicit staleEpoch verification
    clock = 3500;
    cb.admit(false)!.complete("UNAVAILABLE"); // 2/5 = 0.4 < 0.5
    cb.admit(false)!.complete("UNAVAILABLE"); // 3/6 = 0.5 >= 0.5 => TRIPS TO OPEN AT t=3500!
    expect(timers.length).toBe(1);
    expect(timers[0].at).toBe(6500);
    expect(timers[0].priority).toBe(2);

    // 3. Stale-epoch completion while OPEN (t=5100 inside measurement):
    clock = 5100;
    inFlightPreOpen.complete("UNAVAILABLE"); // epoch 0 !== currentEpoch 1 => staleEpochCompletions++
    // Reject while OPEN at t=5200
    clock = 5200;
    expect(cb.admit(true)).toBeNull();

    // 4. Priority-2 BREAKER_HALF_OPEN fires at t=6500 (inside [5000, 15000))!
    // Open duration overlap with [5000, 15000) so far = 6500 - 5000 = 1500 ms!
    runTimersAt(6500);
    // HALF_OPEN admits up to 2 probes, rejects 3rd concurrent call
    const p1 = cb.admit(true)!;
    const p2 = cb.admit(true)!;
    expect(p1.isProbe).toBe(true);
    expect(p2.isProbe).toBe(true);
    expect(cb.admit(true)).toBeNull(); // excess probe rejected

    // Probe 1 fails at t=7000 -> immediately re-opens HALF_OPEN -> OPEN (halfOpen duration = 500 ms)!
    clock = 7000;
    p1.complete("DEADLINE");
    expect(timers[0].at).toBe(10000);
    // Probe 2 completes later at t=7100 -> stale epoch! Must NOT count as probesSucceeded or close!
    clock = 7100;
    p2.complete(null);

    // 5. BREAKER_HALF_OPEN fires again at t=10000 (open duration += 3000 ms -> 4500 ms total)
    runTimersAt(10000);
    const p3 = cb.admit(true)!;
    const p4 = cb.admit(true)!;
    clock = 10200;
    p3.complete(null);
    p4.complete(null); // 2/2 successes -> HALF_OPEN -> CLOSED at t=10200 (halfOpen duration += 200 ms -> 700 ms)!

    // 6. Trip again during drain at t=15500 -> MUST NOT be counted in transitionsToOpen or stateTimeline (UD-05)!
    clock = 15500;
    for (let i = 0; i < 4; i++) {
      cb.admit(false)!.complete("UNAVAILABLE");
    }

    const tel = cb.finalize(17000);
    // UD-05: Only transitions inside [5000, 15000) are reported:
    // [6500, HALF_OPEN(2)], [7000, OPEN(1)], [10000, HALF_OPEN(2)], [10200, CLOSED(0)]
    expect(tel.transitionsToOpen).toBe(1);
    expect(tel.transitionsToHalfOpen).toBe(2);
    expect(tel.transitionsToClosed).toBe(1);
    expect(tel.stateTimeline).toEqual([
      [6500, BREAKER_STATE_HALF_OPEN],
      [7000, BREAKER_STATE_OPEN],
      [10000, BREAKER_STATE_HALF_OPEN],
      [10200, BREAKER_STATE_CLOSED],
    ]);
    expect(tel.timelineTruncated).toBe(false);
    expect(tel.droppedTimelineEntries).toBe(0);
    expect(tel.timeOpenMs).toBe(4500);
    expect(tel.timeHalfOpenMs).toBe(700);
    expect(tel.admittedCalls).toBe(5); // inFlightPreOpen + p1 + p2 + p3 + p4
    expect(tel.rejectedOpenCalls).toBe(2);
    expect(tel.probesAdmitted).toBe(4);
    expect(tel.probesSucceeded).toBe(2);
    expect(tel.probesFailed).toBe(1);
    expect(tel.staleEpochCompletions).toBe(2); // inFlightPreOpen + p2
  });

  it("trips on downstream outage, short-circuits with non-retryable CIRCUIT_OPEN, and recovers after outage via HALF_OPEN probes", () => {
    // Outage on us_mid from 2s to 5s (duration 3s). Breaker trips on UNAVAILABLE,
    // short-circuits with CIRCUIT_OPEN (non-retryable despite maxAttempts=3), then recovers after 5s!
    const scenario = makeBreakerV2Scenario((s) => {
      s.workload.baselineRps = 10;
      s.workload.durationSeconds = 12;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 12, multiplier: 1 },
      ];
      s.outage = {
        id: "mid_outage",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_mid"],
        startSeconds: 2,
        durationSeconds: 3,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions.mode = "outage";
      s.extensions!.circuitBreakers = [
        makeBreakerDraft({
          id: "cb_app_to_mid",
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
          windowMs: 2000,
          minimumSamples: 5,
          failureRateThreshold: 0.5,
          openDurationMs: 2000,
          halfOpenMaxProbes: 2,
          halfOpenSuccessesToClose: 2,
        }),
      ];
    });

    const out = simulateRegionLabScenarioV2(scenario);
    const side = out.repetitions[0].outage!;
    const cb = side.extensions.circuitBreakers[0];
    expect(cb.breakerId).toBe("cb_app_to_mid");
    expect(cb.transitionsToOpen).toBeGreaterThanOrEqual(1);
    expect(cb.transitionsToHalfOpen).toBeGreaterThanOrEqual(1);
    expect(cb.transitionsToClosed).toBeGreaterThanOrEqual(1);
    expect(cb.rejectedOpenCalls).toBeGreaterThan(0);
    expect(cb.probesAdmitted).toBeGreaterThanOrEqual(2);
    expect(cb.probesSucceeded).toBeGreaterThanOrEqual(2);
    expect(side.summary.failures.CIRCUIT_OPEN).toBe(cb.rejectedOpenCalls);

    // Verify CIRCUIT_OPEN is strictly non-retryable:
    // Every root that failed with CIRCUIT_OPEN on attempt 1 should not trigger retries!
    // Compare against a run where outage runs for entire window & breaker opens immediately:
    const allOpenScenario = makeBreakerV2Scenario((s) => {
      s.workload.baselineRps = 10;
      s.workload.durationSeconds = 10;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ];
      s.outage = {
        id: "full_outage",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_mid"],
        startSeconds: 0,
        durationSeconds: 10,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions.mode = "outage";
      s.extensions!.circuitBreakers = [
        makeBreakerDraft({
          id: "cb_fast_open",
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
          windowMs: 5000,
          minimumSamples: 1,
          failureRateThreshold: 0.5,
          openDurationMs: 60000,
          halfOpenMaxProbes: 1,
          halfOpenSuccessesToClose: 1,
        }),
      ];
    });
    const openSide = simulateRegionLabScenarioV2(allOpenScenario).repetitions[0]
      .outage!;
    const openCb = openSide.extensions.circuitBreakers[0];
    expect(openCb.transitionsToOpen).toBe(1);
    expect(openSide.summary.failures.CIRCUIT_OPEN).toBe(
      openCb.rejectedOpenCalls,
    );
    expect(openCb.rejectedOpenCalls).toBe(100); // root 0 attempt 2 (retry) + roots 1..99 attempt 1
    // Root 0 hits UNAVAILABLE -> retries -> hits CIRCUIT_OPEN on attempt 2 (so 2 attempts total for root 0),
    // roots 1..99 get CIRCUIT_OPEN on attempt 1 with ZERO retries!
    expect(openSide.summary.attempts).toBe(101);
    // Downstream node us_mid received ONLY root 0's first attempt (1 call, 0 calls while OPEN!)
    const midNode = openSide.nodes.find((n) => n.id === "us_mid")!;
    expect(midNode.offeredCalls).toBe(1);
  });

  it("caps stateTimeline at 32 entries, tracks droppedTimelineEntries & timelineTruncated, and enforces Pass-2 2 MiB byte gate without losing counters", () => {
    // Oscillate CLOSED -> OPEN -> HALF_OPEN -> OPEN repeatedly with openDurationMs=500ms over 30s
    // (~60 half-open transitions + ~60 open transitions => > 100 transitions > 32 cap!)
    const scenario = makeBreakerV2Scenario((s) => {
      s.workload.baselineRps = 20;
      s.workload.durationSeconds = 30;
      s.workload.warmupSeconds = 2;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 30, multiplier: 1 },
      ];
      s.outage = {
        id: "long_outage",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_mid"],
        startSeconds: 0,
        durationSeconds: 30,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions.mode = "outage";
      s.extensions!.circuitBreakers = [
        makeBreakerDraft({
          id: "cb_oscillate",
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
          windowMs: 1000,
          minimumSamples: 1,
          failureRateThreshold: 0.5,
          openDurationMs: 500,
          halfOpenMaxProbes: 1,
          halfOpenSuccessesToClose: 1,
        }),
      ];
    });

    const fullOut = simulateRegionLabScenarioV2(scenario);
    const fullSide = fullOut.repetitions[0].outage!;
    const fullCb = fullSide.extensions.circuitBreakers[0];
    const totalTransitions =
      fullCb.transitionsToOpen +
      fullCb.transitionsToHalfOpen +
      fullCb.transitionsToClosed;
    expect(totalTransitions).toBeGreaterThan(32);
    expect(fullCb.stateTimeline.length).toBe(32);
    expect(fullCb.timelineTruncated).toBe(true);
    expect(fullCb.droppedTimelineEntries).toBe(totalTransitions - 32);
    expect(fullCb.timelineOmittedForBudget).toBeUndefined();
    // All timeline timestamps strictly within [warmupMs=2000, end=32000) and monotonic
    for (let i = 0; i < fullCb.stateTimeline.length; i++) {
      const [atMs, code] = fullCb.stateTimeline[i];
      expect(Number.isSafeInteger(atMs)).toBe(true);
      expect(atMs).toBeGreaterThanOrEqual(2000);
      expect(atMs).toBeLessThan(32000);
      expect([0, 1, 2]).toContain(code);
      if (i > 0) expect(atMs).toBeGreaterThanOrEqual(fullCb.stateTimeline[i - 1][0]);
    }

    // Pass-2 whole-result byte gate: set maxResultBytes just below Pass-1 size
    const pass1Bytes = Buffer.byteLength(JSON.stringify(fullOut));
    const timelineBytes = Buffer.byteLength(JSON.stringify(fullCb.stateTimeline));
    expect(timelineBytes).toBeGreaterThan(150);

    const pass2Limit = pass1Bytes - 60;
    const capture = createCapture(
      scenario.workload.durationSeconds * 1000,
      RESULT_FORMAT_V3,
    );
    const pass2Out = simulateRegionLabScenarioV2(scenario, {
      limits: { maxResultBytes: pass2Limit },
      onSamples: capture.onSamples,
      onRootEvent: capture.onRootEvent,
    });
    const pass2Cb = pass2Out.repetitions[0].outage!.extensions.circuitBreakers[0];
    expect(Buffer.byteLength(JSON.stringify(pass2Out))).toBeLessThanOrEqual(
      pass2Limit,
    );
    expect(pass2Cb.stateTimeline).toEqual([]);
    expect(pass2Cb.timelineTruncated).toBe(true);
    expect(pass2Cb.timelineOmittedForBudget).toBe(true);
    expect(pass2Cb.droppedTimelineEntries).toBe(totalTransitions);
    // 100% of numerical counters preserved!
    expect(pass2Cb.admittedCalls).toBe(fullCb.admittedCalls);
    expect(pass2Cb.rejectedOpenCalls).toBe(fullCb.rejectedOpenCalls);
    expect(pass2Cb.transitionsToOpen).toBe(fullCb.transitionsToOpen);
    expect(pass2Cb.transitionsToHalfOpen).toBe(fullCb.transitionsToHalfOpen);
    expect(pass2Cb.timeOpenMs).toBe(fullCb.timeOpenMs);

    // Pass-2 output validates cleanly in worker validateRegionResult
    const snap = frozenSnapshot(scenario);
    const wiredPass2 = {
      ...pass2Out,
      wireVersion: RESULT_FORMAT_V3,
      telemetry: { executions: capture.executions },
    };
    expect(() => validateRegionResult(snap, wiredPass2)).not.toThrow();

    // Below even timeline-omitted size fails closed with BUDGET_EXCEEDED
    expect(() =>
      simulateRegionLabScenarioV2(scenario, {
        limits: { maxResultBytes: 500 },
      }),
    ).toThrow(/exceeds|too large/i);
  });

  it("enforces R4 transition-derived admission bound ceil(stop / openDurationMs) and disabled-breaker V1/M3a parity", () => {
    const noBreaker = makeBreakerV2Scenario((s) => {
      delete s.extensions;
    });
    const disabledBreaker = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers![0].enabled = false;
    });
    const enabledBreaker = makeBreakerV2Scenario((s) => {
      s.workload.warmupSeconds = 2;
      s.workload.durationSeconds = 10;
      s.workload.drainSeconds = 3;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ];
      s.extensions!.circuitBreakers![0].openDurationMs = 1000;
    });

    const estNone = estimateRegionalEventsV2(
      adaptRegionalScenarioV2(noBreaker).input,
      noBreaker.runOptions,
    );
    const estDisabled = estimateRegionalEventsV2(
      adaptRegionalScenarioV2(disabledBreaker).input,
      disabledBreaker.runOptions,
    );
    expect(estDisabled.breakerEventsPerSide).toBe(0);
    expect(estDisabled.estimatedEvents).toBe(estNone.estimatedEvents);

    // stop = (2 + 10 + 3) * 1000 = 15000ms, openDurationMs = 1000ms => ceil(15000 / 1000) = 15
    const estEnabled = estimateRegionalEventsV2(
      adaptRegionalScenarioV2(enabledBreaker).input,
      enabledBreaker.runOptions,
    );
    expect(estEnabled.breakerEventsPerSide).toBe(15);
    expect(estEnabled.estimatedEvents).toBe(
      estEnabled.estimatedEventsV1SingleSide + 15,
    );

    // Exact parity: disabled breaker matches no-breaker bit-for-bit on summary/nodes/regional/events
    const resNone = simulateRegionLabScenarioV2(noBreaker).repetitions[0].baseline!;
    const resDisabled =
      simulateRegionLabScenarioV2(disabledBreaker).repetitions[0].baseline!;
    expect(resDisabled.summary).toEqual(resNone.summary);
    expect(resDisabled.nodes).toEqual(resNone.nodes);
    expect(resDisabled.regional).toEqual(resNone.regional);
    expect(resDisabled.diagnostics.processedEvents).toBe(
      resNone.diagnostics.processedEvents,
    );
    expect(resDisabled.extensions.circuitBreakers[0]).toMatchObject({
      breakerId: "cb_app_to_mid",
      admittedCalls: 0,
      rejectedOpenCalls: 0,
      transitionsToOpen: 0,
      timeOpenMs: 0,
      stateTimeline: [],
    });

    // Adversarial admission bound: V1 alone (~1.53M <= 2M) PASSES when breakers are disabled,
    // while enabling 16 breakers @ 500ms across 3780s * 5 paired (10 sides) adds 1,209,600
    // breaker events -> ~2.74M > 2,000,000 -> deterministically REJECTED at admission!
    const adversarial = makeBreakerV2Scenario((s) => {
      s.workload.warmupSeconds = 120;
      s.workload.durationSeconds = 3600;
      s.workload.drainSeconds = 60;
      s.workload.baselineRps = 1;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 3600, multiplier: 1 },
      ];
      s.workload.operations = Array.from({ length: 8 }, (_, i) => ({
        id: `op_${i}`,
        label: `Op ${i}`,
        kind: "read" as const,
        shareBps: 1250,
        requestBytes: 0,
        responseBytes: 0,
        deadlineMs: 1000,
        idempotent: true,
        retry: { maxAttempts: 1, baseBackoffMs: 10, maxBackoffMs: 50, jitterRatio: 0 },
      }));
      s.graph.edges[0].operationIds = s.workload.operations.map((o) => o.id);
      s.graph.edges[1].operationIds = s.workload.operations.map((o) => o.id);
      s.routing = s.workload.operations.map((o) => ({
        originRegion: "us-east" as const,
        operationId: o.id,
        policy: "explicit" as const,
        primaryEntryNodeId: "us_app",
        fallbackEntryNodeIds: [],
        detectionMs: 1000,
        switchMs: 100,
        failbackMs: 1000,
        returnOnRecovery: true,
      }));
      s.outage = {
        id: "adv_out",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_mid"],
        startSeconds: 10,
        durationSeconds: 10,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions = { mode: "paired", seed: 1, repetitions: 5 };
      s.extensions!.circuitBreakers = [
        ...s.workload.operations.map((o, i) =>
          makeBreakerDraft({
            id: `cb_a_${i}`,
            scope: { kind: "edge", edgeId: "app_to_mid", operationIds: [o.id] },
            openDurationMs: 500,
          }),
        ),
        ...s.workload.operations.map((o, i) =>
          makeBreakerDraft({
            id: `cb_b_${i}`,
            scope: { kind: "edge", edgeId: "mid_to_db", operationIds: [o.id] },
            openDurationMs: 500,
          }),
        ),
      ];
    });
    const adversarialDisabled = structuredClone(adversarial);
    adversarialDisabled.extensions!.circuitBreakers!.forEach((b) => {
      b.enabled = false;
    });
    expect(() => resolveScenario(adversarialDisabled)).not.toThrow();
    expect(() => resolveScenario(adversarial)).toThrow(/admission limits/i);
  });

  it("composes connection_pool failures into upstream breaker AND supports breaker directly on pool->db edge without leaking leases", () => {
    const scenario: DraftScenarioV2 = makeBreakerV2Scenario((s) => {
      s.profiles.push({
        id: "pool_p",
        version: 1,
        label: "Tiny Pool",
        origin: "custom",
        provenance: "test",
        component: "connection_pool",
        properties: {
          ...DEFAULT_CONNECTION_POOL_PROPERTIES,
          maxConnections: 1,
          initialReadyConnections: 1,
          maxWaitingRequests: 0,
          acquireTimeoutMs: 50,
          connectionSetupTime: { kind: "constant", valueMs: 0 },
          idleEvictionMs: null,
        },
      });
      s.profiles[2].properties = {
        readServiceTime: { kind: "constant", valueMs: 120 },
        writeServiceTime: { kind: "constant", valueMs: 120 },
        serviceSlotsPerReplica: 1,
        waitingCapacity: 10,
      };
      s.graph.nodes = [
        s.graph.nodes[0],
        s.graph.nodes[1],
        {
          id: "db_pool",
          label: "DB Pool",
          type: "connection_pool",
          region: "us-east",
          x: 400,
          y: 0,
          targetDbNodeId: "primary",
          profileId: "pool_p",
          profileVersion: 1,
          replicas: 1,
        },
        s.graph.nodes[3],
      ];
      s.graph.edges = [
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
      ];
      s.workload.baselineRps = 25;
      s.workload.operations[0].retry.maxAttempts = 1;
      s.extensions!.circuitBreakers = [
        makeBreakerDraft({
          id: "cb_pool_upstream",
          scope: { kind: "edge", edgeId: "app_to_pool", operationIds: ["read"] },
          windowMs: 2000,
          minimumSamples: 4,
          failureRateThreshold: 0.4,
          countedFailures: ["POOL_QUEUE_FULL", "POOL_TIMEOUT"],
          openDurationMs: 1500,
          halfOpenMaxProbes: 2,
          halfOpenSuccessesToClose: 1,
        }),
      ];
    });

    const out = simulateRegionLabScenarioV2(scenario);
    const side = out.repetitions[0].baseline!;
    const cb = side.extensions.circuitBreakers[0];
    const pool = side.extensions.connectionPools[0];
    expect(pool.queueRejections).toBeGreaterThan(0);
    expect(cb.transitionsToOpen).toBeGreaterThanOrEqual(1);
    expect(cb.rejectedOpenCalls).toBeGreaterThan(0);
    expect(pool.postDrainState.inUse).toBe(0);

    // Now test breaker directly on pool -> db edge with tight DB timeout
    const poolToDb = structuredClone(scenario);
    (poolToDb.profiles[3].properties as any).maxConnections = 4;
    (poolToDb.profiles[3].properties as any).initialReadyConnections = 4;
    (poolToDb.profiles[3].properties as any).maxWaitingRequests = 10;
    poolToDb.workload.operations[0].deadlineMs = 60; // DB takes 120ms -> DEADLINE!
    poolToDb.extensions!.circuitBreakers = [
      makeBreakerDraft({
        id: "cb_pool_to_db",
        scope: { kind: "edge", edgeId: "pool_to_db", operationIds: ["read"] },
        windowMs: 2000,
        minimumSamples: 3,
        failureRateThreshold: 0.5,
        countedFailures: ["DEADLINE"],
        openDurationMs: 1500,
        halfOpenMaxProbes: 1,
        halfOpenSuccessesToClose: 1,
      }),
    ];
    const out2 = simulateRegionLabScenarioV2(poolToDb);
    const side2 = out2.repetitions[0].baseline!;
    expect(side2.extensions.circuitBreakers[0].transitionsToOpen).toBeGreaterThanOrEqual(1);
    expect(side2.extensions.circuitBreakers[0].rejectedOpenCalls).toBeGreaterThan(0);
    // All leases cleanly released (no leak on CIRCUIT_OPEN rejection!)
    expect(side2.extensions.connectionPools[0].postDrainState.inUse).toBe(0);
  });

  it("validates worker V3 breaker telemetry strictly, rejects corruptions, preserves visual-label hash invariance, and verifies RegionResults compare/inspect/PDF", async () => {
    const scenario = makeBreakerV2Scenario((s) => {
      s.workload.warmupSeconds = 2;
      s.workload.durationSeconds = 10;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ];
      s.outage = {
        id: "o1",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_mid"],
        startSeconds: 1,
        durationSeconds: 3,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions.mode = "outage";
      s.extensions!.circuitBreakers = [
        makeBreakerDraft({
          id: "cb_main",
          label: "Original Label",
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
          windowMs: 2000,
          minimumSamples: 3,
          failureRateThreshold: 0.5,
          openDurationMs: 1000,
          halfOpenMaxProbes: 2,
          halfOpenSuccessesToClose: 1,
        }),
        makeBreakerDraft({
          id: "cb_disabled",
          label: "Disabled Breaker",
          enabled: false,
          scope: { kind: "edge", edgeId: "mid_to_db", operationIds: ["read"] },
        }),
      ];
    });

    // Visual-label invariance & numerical sensitivity
    const relabeled = structuredClone(scenario);
    relabeled.extensions!.circuitBreakers![0].label = "Renamed Visual Breaker";
    const snapA = frozenSnapshot(scenario);
    const snapB = frozenSnapshot(relabeled);
    expect(snapB.inputHash).toBe(snapA.inputHash);
    expect(snapA.engineVersion).toBe(REGIONAL_ENGINE_V2_VERSION);
    expect(codeDigest(1)).not.toBe(codeDigest(2));

    const changedThreshold = structuredClone(scenario);
    changedThreshold.extensions!.circuitBreakers![0].failureRateThreshold = 0.8;
    expect(frozenSnapshot(changedThreshold).inputHash).not.toBe(snapA.inputHash);

    // Wire V3 telemetry and pass worker validateRegionResult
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

    // Corruptions MUST fail validateRegionResult
    const getMain = (w: any) =>
      w.repetitions[0].outage.extensions.circuitBreakers.find(
        (b: any) => b.breakerId === "cb_main",
      );
    const getDisabled = (w: any) =>
      w.repetitions[0].outage.extensions.circuitBreakers.find(
        (b: any) => b.breakerId === "cb_disabled",
      );
    const corruptions: Array<[string, (w: any) => void]> = [
      [
        "duplicate breakerId",
        (w) => {
          getDisabled(w).breakerId = "cb_main";
        },
      ],
      [
        "timeline length > 32",
        (w) => {
          const cb = getMain(w);
          cb.stateTimeline = Array.from({ length: 33 }, (_, i) => [2000 + i, 1]);
          cb.transitionsToOpen = 33;
          cb.transitionsToHalfOpen = 0;
          cb.transitionsToClosed = 0;
          cb.droppedTimelineEntries = 0;
        },
      ],
      [
        "transition conservation mismatch",
        (w) => {
          getMain(w).transitionsToOpen += 1;
        },
      ],
      [
        "timestamp before warmupMs (UD-05 violation)",
        (w) => {
          getMain(w).stateTimeline[0][0] = 500;
        },
      ],
      [
        "timestamp >= end (UD-05 violation)",
        (w) => {
          const cb = getMain(w);
          cb.stateTimeline[cb.stateTimeline.length - 1][0] = 12000;
        },
      ],
      [
        "invalid state code 3",
        (w) => {
          getMain(w).stateTimeline[0][1] = 3;
        },
      ],
      [
        "probesSucceeded > probesAdmitted",
        (w) => {
          const cb = getMain(w);
          cb.probesSucceeded = cb.probesAdmitted + 1;
        },
      ],
      [
        "timeOpenMs + timeHalfOpenMs > durationMs",
        (w) => {
          getMain(w).timeOpenMs = 20000;
        },
      ],
      [
        "non-zero counter on disabled breaker",
        (w) => {
          getDisabled(w).admittedCalls = 1;
        },
      ],
      [
        "extra unexpected breaker key",
        (w) => {
          getMain(w).bogus = 1;
        },
      ],
    ];
    for (const [label, corrupt] of corruptions) {
      const bad = structuredClone(wired);
      corrupt(bad);
      let threw = false;
      try {
        validateRegionResult(snapA, bad);
      } catch {
        threw = true;
      }
      expect({ label, threw }).toEqual({ label, threw: true });
    }

    // RegionResults: foundation(), compare() policyExperimentDelta, inspect("breakers"), and PDF report()
    const baseNoBreaker = makeBreakerV2Scenario((s) => {
      delete s.extensions;
    });
    const baseWithEnabled = makeBreakerV2Scenario();
    const baseWithDisabled = makeBreakerV2Scenario((s) => {
      s.extensions!.circuitBreakers![0].enabled = false;
    });
    const runIdA = "11111111-1111-4111-8111-111111111111";
    const runIdB = "22222222-2222-4222-8222-222222222222";
    const runIdC = "33333333-3333-4333-8333-333333333333";

    const buildRow = (id: string, sc: DraftScenarioV2) => {
      const snap = frozenSnapshot(sc);
      const cap = createCapture(sc.workload.durationSeconds * 1000, RESULT_FORMAT_V3);
      const res = {
        ...simulateRegionLabScenarioV2(sc, {
          onSamples: cap.onSamples,
          onRootEvent: cap.onRootEvent,
        }),
        wireVersion: RESULT_FORMAT_V3,
        telemetry: { executions: cap.executions },
      };
      return {
        id,
        experiment_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        experiment_revision: 1,
        current_revision: 1,
        status: "completed",
        snapshot: { ...snap, metadata: { name: "M3b Test", description: "", sourceDesign: null } },
        result: res,
        input_hash: snap.inputHash,
        engine_version: snap.engineVersion,
        created_at: new Date(),
        started_at: new Date(),
        finished_at: new Date(),
        failure: null,
      };
    };

    const rowNone = buildRow(runIdA, baseNoBreaker);
    const rowEnabled = buildRow(runIdB, baseWithEnabled);
    const rowDisabled = buildRow(runIdC, baseWithDisabled);
    const rowsById = new Map([
      [runIdA, rowNone],
      [runIdB, rowEnabled],
      [runIdC, rowDisabled],
    ]);

    const fakeDb = {
      query: async (_sql: string, params: unknown[]) => {
        const r = rowsById.get(String(params[0]));
        return r ? [r] : [];
      },
    } as any;
    const fakeStore = {
      getRun: async () => undefined,
      query: (schema: any, raw: any) => schema.parse(raw),
    } as any;

    const resultsSvc = new RegionResults(fakeDb, fakeStore);

    // 1. Compare V2 (no breaker) vs V2 (enabled breaker) -> reasons: ["extensions"] + policyExperimentDelta
    const cmpPolicy = await resultsSvc.compare("owner1", runIdA, {
      otherId: runIdB,
      left: "baseline",
      right: "baseline",
      repetition: 0,
    });
    expect(cmpPolicy.comparable).toBe(false);
    expect(cmpPolicy.reasons).toEqual(["extensions"]);
    expect((cmpPolicy as any).policyExperimentDelta).toEqual({
      allowed: true,
      changedDimensions: ["extensions"],
    });

    // 2. Compare V2 (no breaker) vs V2 (disabled breaker) -> comparable: true!
    const cmpDisabled = await resultsSvc.compare("owner1", runIdA, {
      otherId: runIdC,
      left: "baseline",
      right: "baseline",
      repetition: 0,
    });
    expect(cmpDisabled.comparable).toBe(true);
    expect(cmpDisabled.reasons).toEqual([]);

    // 3. Inspect "breakers" view passes RegionResultViewDto strict schema
    const inspected = await resultsSvc.inspect("owner1", runIdB, {
      scenario: "baseline",
      repetition: 0,
      view: "breakers",
    });
    expect(inspected.items.length).toBe(1);
    expect((inspected.items[0] as any).breakerId).toBe("cb_app_to_mid");
    expect(inspected.extensions?.circuitBreakers?.length).toBe(1);

    // 4. PDF report generates cleanly for breaker run
    const pdfBuf = await resultsSvc.report("owner1", runIdB);
    expect(pdfBuf.byteLength).toBeGreaterThan(500);
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // Direct single-side simulateRegionalV2 & simulateRegionalExperimentV2 smoke
    const adapted = adaptRegionalScenarioV2(baseWithEnabled).input;
    const directSingle = simulateRegionalV2(adapted);
    expect(directSingle.extensions.circuitBreakers.length).toBe(1);
    const directExp = simulateRegionalExperimentV2(adapted, "baseline", 1);
    expect(directExp.repetitions[0].baseline!.extensions.circuitBreakers.length).toBe(1);
  });

  it("R1 regression: pre-forward cancelled HALF_OPEN probe releases probe slot without fabricating outcomes and recovers in cross-region fanout; uncounted probe errors bound-reopen", () => {
    // Part A: Unit FSM checks for pre-forward detach, one-shot safety, stale-epoch detach immunity, and uncounted-error bounded reopen
    let clock = 0;
    const timers: Array<{ at: number; priority: number; run: () => void }> = [];
    const schedule = (at: number, priority: number, run: () => void) => {
      timers.push({ at, priority, run });
    };
    const flushTimers = (targetMs: number) => {
      timers.sort((a, b) => a.at - b.at || a.priority - b.priority);
      while (timers.length && timers[0].at <= targetMs) {
        const t = timers.shift()!;
        clock = t.at;
        t.run();
      }
      clock = targetMs;
    };

    // A1: pre-forward detach releases reserved HALF_OPEN probe without fabricating success/failure; one-shot safe
    const cb1 = new CircuitBreakerResource(
      {
        id: "cb_r1_detach",
        enabled: true,
        scope: { kind: "edge", edgeId: "e1", operationIds: ["read"] },
        windowMs: 5000,
        minimumSamples: 1,
        failureRateThreshold: 1,
        countedFailures: ["QUEUE_FULL", "UNAVAILABLE"],
        openDurationMs: 500,
        halfOpenMaxProbes: 1,
        halfOpenSuccessesToClose: 1,
      },
      0,
      10000,
      12000,
      () => clock,
      schedule,
    );
    clock = 10;
    cb1.admit(true)!.complete("QUEUE_FULL"); // CLOSED -> OPEN (epoch 1)
    flushTimers(510); // OPEN -> HALF_OPEN (epoch 2)
    clock = 520;
    const abandonedProbe = cb1.admit(true)!;
    expect(abandonedProbe.isProbe).toBe(true);
    // Concurrency cap still strictly enforced while abandonedProbe is reserved
    expect(cb1.admit(true)).toBeNull();
    // Pre-forward cancellation releases probe slot without fabricating outcomes
    abandonedProbe.detach();
    // One-shot: duplicate detach or late complete after detach is a strict no-op
    abandonedProbe.detach();
    abandonedProbe.complete("QUEUE_FULL");
    clock = 530;
    const recoveryProbe = cb1.admit(true)!;
    expect(recoveryProbe).not.toBeNull();
    expect(recoveryProbe.isProbe).toBe(true);
    expect(cb1.admit(true)).toBeNull(); // cap still enforced
    clock = 540;
    recoveryProbe.complete(null); // HALF_OPEN -> CLOSED!
    const tel1 = cb1.finalize(12000);
    expect(tel1.probesAdmitted).toBe(2);
    expect(tel1.probesSucceeded).toBe(1);
    expect(tel1.probesFailed).toBe(0);
    expect(tel1.transitionsToClosed).toBe(1);
    expect(tel1.stateTimeline).toEqual([
      [10, BREAKER_STATE_OPEN],
      [510, BREAKER_STATE_HALF_OPEN],
      [540, BREAKER_STATE_CLOSED],
    ]);

    // A2: Stale-epoch detach MUST NOT free a probe slot in a newer HALF_OPEN epoch
    clock = 0;
    timers.length = 0;
    const cb2 = new CircuitBreakerResource(
      {
        id: "cb_r1_stale_detach",
        enabled: true,
        scope: { kind: "edge", edgeId: "e1", operationIds: ["read"] },
        windowMs: 5000,
        minimumSamples: 1,
        failureRateThreshold: 1,
        countedFailures: ["UNAVAILABLE"],
        openDurationMs: 500,
        halfOpenMaxProbes: 2,
        halfOpenSuccessesToClose: 2,
      },
      0,
      10000,
      12000,
      () => clock,
      schedule,
    );
    clock = 10;
    cb2.admit(true)!.complete("UNAVAILABLE"); // OPEN (epoch 1)
    flushTimers(510); // HALF_OPEN (epoch 2)
    const ep2A = cb2.admit(true)!;
    const ep2B = cb2.admit(true)!;
    clock = 520;
    ep2A.complete("UNAVAILABLE"); // HALF_OPEN -> OPEN (epoch 3)
    flushTimers(1020); // HALF_OPEN (epoch 4)
    const ep4A = cb2.admit(true)!;
    const ep4B = cb2.admit(true)!;
    expect(cb2.admit(true)).toBeNull();
    // Stale detach from epoch 2 MUST NOT decrement epoch 4's probe count!
    ep2B.detach();
    expect(cb2.admit(true)).toBeNull();
    clock = 1030;
    ep4A.complete(null);
    ep4B.complete(null);
    expect(cb2.finalize(12000).transitionsToClosed).toBe(1);

    // A3: Executed downstream probe with uncounted non-null error does NOT fabricate success & bound-reopens
    clock = 0;
    timers.length = 0;
    const cb3 = new CircuitBreakerResource(
      {
        id: "cb_r1_uncounted_probe",
        enabled: true,
        scope: { kind: "edge", edgeId: "e1", operationIds: ["read"] },
        windowMs: 5000,
        minimumSamples: 1,
        failureRateThreshold: 1,
        countedFailures: ["UNAVAILABLE"],
        openDurationMs: 500,
        halfOpenMaxProbes: 1,
        halfOpenSuccessesToClose: 1,
      },
      0,
      10000,
      12000,
      () => clock,
      schedule,
    );
    clock = 10;
    cb3.admit(true)!.complete("UNAVAILABLE"); // OPEN (epoch 1)
    flushTimers(510); // HALF_OPEN (epoch 2)
    const uncountedProbe = cb3.admit(true)!;
    clock = 520;
    uncountedProbe.complete("RATE_LIMITED"); // uncounted non-null error -> must NOT close, must bound-reopen!
    expect(timers.length).toBe(1);
    expect(timers[0].at).toBe(1020);
    flushTimers(1020); // HALF_OPEN (epoch 4)
    const okProbe = cb3.admit(true)!;
    clock = 1030;
    okProbe.complete(null);
    const tel3 = cb3.finalize(12000);
    expect(tel3.probesSucceeded).toBe(1);
    expect(tel3.probesFailed).toBe(0);
    expect(tel3.transitionsToOpen).toBe(2);
    expect(tel3.transitionsToClosed).toBe(1);

    // Part B: Exact two-region cross-region fanout scenario reproducing Codex's R1 counterexample
    const makeFanoutScenario = (breakerEnabled: boolean): DraftScenarioV2 => ({
      schemaVersion: 2,
      engineContract: "region-lab-event-v2-draft",
      regions: ["us-east", "eu-west"],
      profiles: [
        {
          id: "app_p",
          version: 1,
          label: "App",
          origin: "custom",
          provenance: "R1 test app",
          component: "app",
          properties: {
            serviceTime: { kind: "constant", valueMs: 1 },
            serviceSlotsPerReplica: 64,
            waitingCapacity: 500,
          },
        },
        {
          id: "eu_mid_p",
          version: 1,
          label: "EU Mid",
          origin: "custom",
          provenance: "R1 test eu mid",
          component: "cache",
          properties: {
            serviceTime: { kind: "constant", valueMs: 100 },
            serviceSlotsPerReplica: 1,
            waitingCapacity: 0,
            hitRatio: 0,
            hitTime: { kind: "constant", valueMs: 1 },
          },
        },
        {
          id: "ext_p",
          version: 1,
          label: "Local Ext",
          origin: "custom",
          provenance: "R1 test ext",
          component: "external",
          properties: {
            serviceTime: { kind: "constant", valueMs: 1 },
            serviceSlotsPerReplica: 64,
            waitingCapacity: 500,
            rateLimitRps: 1,
            rateLimitBurstRequests: 2,
          },
        },
        {
          id: "db_p",
          version: 1,
          label: "Primary DB",
          origin: "custom",
          provenance: "R1 test db",
          component: "db",
          properties: {
            readServiceTime: { kind: "constant", valueMs: 1 },
            writeServiceTime: { kind: "constant", valueMs: 1 },
            serviceSlotsPerReplica: 64,
            waitingCapacity: 500,
          },
        },
      ],
      graph: {
        nodes: [
          { id: "us_clients", label: "US clients", type: "client", region: "us-east", x: 0, y: 0 },
          { id: "eu_clients", label: "EU clients", type: "client", region: "eu-west", x: 0, y: 200 },
          {
            id: "us_app",
            label: "US app",
            type: "app",
            region: "us-east",
            x: 200,
            y: 0,
            profileId: "app_p",
            profileVersion: 1,
            replicas: 1,
          },
          {
            id: "us_ext",
            label: "US ext",
            type: "external",
            region: "us-east",
            x: 420,
            y: 0,
            profileId: "ext_p",
            profileVersion: 1,
            replicas: 1,
          },
          {
            id: "eu_mid",
            label: "EU mid",
            type: "cache",
            region: "eu-west",
            x: 200,
            y: 200,
            profileId: "eu_mid_p",
            profileVersion: 1,
            replicas: 1,
          },
          {
            id: "primary",
            label: "Primary DB",
            type: "db",
            region: "eu-west",
            x: 420,
            y: 200,
            profileId: "db_p",
            profileVersion: 1,
            replicas: 1,
          },
        ],
        edges: [
          {
            id: "app_to_mid",
            from: "us_app",
            to: "eu_mid",
            operationIds: ["read"],
            mode: "sync",
            dispatch: "all",
            weight: 1,
          },
          {
            id: "app_to_ext",
            from: "us_app",
            to: "us_ext",
            operationIds: ["read"],
            mode: "sync",
            dispatch: "all",
            weight: 1,
          },
          {
            id: "mid_to_db",
            from: "eu_mid",
            to: "primary",
            operationIds: ["read"],
            mode: "sync",
            dispatch: "all",
            weight: 1,
          },
        ],
      },
      network: [
        { from: "us-east", to: "us-east", oneWayDelay: { kind: "constant", valueMs: 0 }, bandwidthMbps: 100000, provenance: "local" },
        { from: "eu-west", to: "eu-west", oneWayDelay: { kind: "constant", valueMs: 0 }, bandwidthMbps: 100000, provenance: "local" },
        { from: "us-east", to: "eu-west", oneWayDelay: { kind: "constant", valueMs: 10 }, bandwidthMbps: 100000, provenance: "wan" },
        { from: "eu-west", to: "us-east", oneWayDelay: { kind: "constant", valueMs: 10 }, bandwidthMbps: 100000, provenance: "wan" },
      ],
      routing: [
        {
          originRegion: "us-east",
          operationId: "read",
          policy: "explicit",
          primaryEntryNodeId: "us_app",
          fallbackEntryNodeIds: [],
          detectionMs: 1000,
          switchMs: 100,
          failbackMs: 1000,
          returnOnRecovery: true,
        },
        {
          originRegion: "eu-west",
          operationId: "read",
          policy: "explicit",
          primaryEntryNodeId: "us_app",
          fallbackEntryNodeIds: [],
          detectionMs: 1000,
          switchMs: 100,
          failbackMs: 1000,
          returnOnRecovery: true,
        },
      ],
      workload: {
        baselineRps: 100,
        arrival: "constant_rate",
        durationSeconds: 10,
        warmupSeconds: 0,
        drainSeconds: 2,
        regionalShares: [
          { region: "us-east", shareBps: 10000 },
          { region: "eu-west", shareBps: 0 },
        ],
        operations: [
          {
            id: "read",
            label: "Read",
            kind: "read",
            shareBps: 10000,
            requestBytes: 0,
            responseBytes: 0,
            deadlineMs: 1000,
            idempotent: true,
            retry: { maxAttempts: 1, baseBackoffMs: 10, maxBackoffMs: 50, jitterRatio: 0 },
          },
        ],
        schedule: [
          { atSeconds: 0, multiplier: 1 },
          { atSeconds: 2, multiplier: 0.01 },
          { atSeconds: 10, multiplier: 0.01 },
        ],
      },
      outage: null,
      targets: { p95Ms: 500, errorBudgetRatio: 0.05, perRegion: [] },
      runOptions: { mode: "baseline", seed: 42, repetitions: 1 },
      extensions: {
        circuitBreakers: [
          makeBreakerDraft({
            id: "cb_app_to_mid",
            enabled: breakerEnabled,
            scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
            windowMs: 5000,
            minimumSamples: 1,
            failureRateThreshold: 1,
            openDurationMs: 500,
            halfOpenMaxProbes: 1,
            halfOpenSuccessesToClose: 1,
          }),
        ],
      },
    });

    let enabledSuccessAfter2s = 0;
    let disabledSuccessAfter2s = 0;
    const enabledSc = makeFanoutScenario(true);
    const enabledCap = createCapture(enabledSc.workload.durationSeconds * 1000, RESULT_FORMAT_V3);
    const enabledOut = simulateRegionLabScenarioV2(enabledSc, {
      onSamples: enabledCap.onSamples,
      onRootEvent: (ev) => {
        enabledCap.onRootEvent(ev);
        if (ev.kind === "outcome" && ev.error === null && ev.arrivedMs >= 2000) {
          enabledSuccessAfter2s++;
        }
      },
    });
    const disabledOut = simulateRegionLabScenarioV2(makeFanoutScenario(false), {
      onRootEvent: (ev) => {
        if (ev.kind === "outcome" && ev.error === null && ev.arrivedMs >= 2000) {
          disabledSuccessAfter2s++;
        }
      },
    });

    const cbTel = enabledOut.repetitions[0].baseline!.extensions.circuitBreakers[0];
    expect(disabledSuccessAfter2s).toBeGreaterThanOrEqual(7);
    expect(enabledSuccessAfter2s).toBe(disabledSuccessAfter2s);
    expect(cbTel.probesSucceeded).toBeGreaterThanOrEqual(1);
    expect(cbTel.transitionsToClosed).toBeGreaterThanOrEqual(1);
    expect(cbTel.timeHalfOpenMs).toBeLessThan(3000);
    expect(disabledOut.repetitions[0].baseline!.summary.successfulRequests).toBeGreaterThan(1);

    // Wired V3 result validates cleanly through worker validateRegionResult
    const snap = frozenSnapshot(enabledSc);
    expect(() =>
      validateRegionResult(snap, {
        ...enabledOut,
        wireVersion: RESULT_FORMAT_V3,
        telemetry: { executions: enabledCap.executions },
      }),
    ).not.toThrow();
  });

  it("R2 regression: validateRegionResult enforces per-state timeline/counter agreement, legal adjacent states, warmup non-CLOSED starts, capped prefixes, and budget-omitted counter bounds", () => {
    const wireRun = (sc: DraftScenarioV2, limits?: { maxResultBytes?: number }) => {
      const cap = createCapture(sc.workload.durationSeconds * 1000, RESULT_FORMAT_V3);
      const native = simulateRegionLabScenarioV2(sc, {
        ...(limits ? { limits } : {}),
        onSamples: cap.onSamples,
        onRootEvent: cap.onRootEvent,
      });
      return {
        snap: frozenSnapshot(sc),
        wired: {
          ...native,
          wireVersion: RESULT_FORMAT_V3,
          telemetry: { executions: cap.executions },
        },
      };
    };

    // 1. Untruncated warmup=0 baseline (OPEN -> HALF_OPEN -> CLOSED)
    const scNoWarmup = makeBreakerV2Scenario((s) => {
      s.workload.warmupSeconds = 0;
      s.workload.durationSeconds = 10;
      s.workload.baselineRps = 10;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ];
      s.outage = {
        id: "r2_o1",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_mid"],
        startSeconds: 1,
        durationSeconds: 1,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions.mode = "outage";
      s.extensions!.circuitBreakers = [
        makeBreakerDraft({
          id: "cb_r2",
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
          windowMs: 2000,
          minimumSamples: 2,
          failureRateThreshold: 0.5,
          openDurationMs: 1500,
          halfOpenMaxProbes: 1,
          halfOpenSuccessesToClose: 1,
        }),
      ];
    });
    const { snap: snap0, wired: clean0 } = wireRun(scNoWarmup);
    expect(() => validateRegionResult(snap0, clean0)).not.toThrow();
    const cb0 = clean0.repetitions[0].outage!.extensions.circuitBreakers[0];
    expect(cb0.stateTimeline.map((e) => e[1])).toEqual([1, 2, 0]);

    const r2Corruptions: Array<[string, (cb: any) => void]> = [
      [
        "wrong timeline codes contradicting counters (Codex R2 counterexample: [0,0] for OPEN=1,HALF_OPEN=1,CLOSED=0)",
        (cb) => {
          cb.transitionsToOpen = 1;
          cb.transitionsToHalfOpen = 1;
          cb.transitionsToClosed = 0;
          cb.droppedTimelineEntries = 0;
          cb.timelineTruncated = false;
          cb.stateTimeline = [
            [1100, 0],
            [2600, 0],
          ];
        },
      ],
      [
        "warmup=0 timeline starting with HALF_OPEN(2) instead of OPEN(1)",
        (cb) => {
          cb.transitionsToOpen = 1;
          cb.transitionsToHalfOpen = 1;
          cb.transitionsToClosed = 0;
          cb.droppedTimelineEntries = 0;
          cb.stateTimeline = [
            [1100, 2],
            [2600, 1],
          ];
        },
      ],
      [
        "impossible adjacent transition OPEN(1) -> CLOSED(0) without HALF_OPEN",
        (cb) => {
          cb.transitionsToOpen = 1;
          cb.transitionsToHalfOpen = 0;
          cb.transitionsToClosed = 1;
          cb.droppedTimelineEntries = 0;
          cb.stateTimeline = [
            [1100, 1],
            [2600, 0],
          ];
        },
      ],
      [
        "impossible adjacent transition CLOSED(0) -> HALF_OPEN(2) without OPEN",
        (cb) => {
          cb.transitionsToOpen = 1;
          cb.transitionsToHalfOpen = 2;
          cb.transitionsToClosed = 1;
          cb.droppedTimelineEntries = 0;
          cb.stateTimeline = [
            [1100, 1],
            [2000, 2],
            [2100, 0],
            [2200, 2],
          ];
        },
      ],
      [
        "impossible duplicate adjacent OPEN(1) -> OPEN(1)",
        (cb) => {
          cb.transitionsToOpen = 2;
          cb.transitionsToHalfOpen = 1;
          cb.transitionsToClosed = 0;
          cb.droppedTimelineEntries = 0;
          cb.stateTimeline = [
            [1100, 1],
            [1200, 1],
            [2600, 2],
          ];
        },
      ],
      [
        "impossible duplicate adjacent HALF_OPEN(2) -> HALF_OPEN(2)",
        (cb) => {
          cb.transitionsToOpen = 1;
          cb.transitionsToHalfOpen = 2;
          cb.transitionsToClosed = 0;
          cb.droppedTimelineEntries = 0;
          cb.stateTimeline = [
            [1100, 1],
            [2600, 2],
            [2700, 2],
          ];
        },
      ],
    ];
    for (const [label, corrupt] of r2Corruptions) {
      const bad = structuredClone(clean0);
      corrupt(bad.repetitions[0].outage!.extensions.circuitBreakers[0]);
      let threw = false;
      try {
        validateRegionResult(snap0, bad);
      } catch {
        threw = true;
      }
      expect({ label, threw }).toEqual({ label, threw: true });
    }

    // 2. Warmup carry-over control: warmup > 0 carries OPEN(1) into measurement, so first transition is HALF_OPEN(2) -> CLOSED(0)!
    const scWarmup = makeBreakerV2Scenario((s) => {
      s.workload.warmupSeconds = 2;
      s.workload.durationSeconds = 10;
      s.workload.baselineRps = 10;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ];
      s.outage = {
        id: "r2_o2",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_mid"],
        startSeconds: 0,
        durationSeconds: 2,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions.mode = "outage";
      s.extensions!.circuitBreakers = [
        makeBreakerDraft({
          id: "cb_r2_warmup",
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
          windowMs: 2000,
          minimumSamples: 1,
          failureRateThreshold: 0.5,
          openDurationMs: 2500,
          halfOpenMaxProbes: 1,
          halfOpenSuccessesToClose: 1,
        }),
      ];
    });
    const { snap: snapW, wired: cleanW } = wireRun(scWarmup);
    expect(() => validateRegionResult(snapW, cleanW)).not.toThrow();
    // Simulate legal warmup-carried OPEN -> [HALF_OPEN(2), CLOSED(0)] and HALF_OPEN -> [CLOSED(0), OPEN(1)]
    const warmupOpenStart = structuredClone(cleanW);
    Object.assign(warmupOpenStart.repetitions[0].outage!.extensions.circuitBreakers[0], {
      transitionsToOpen: 0,
      transitionsToHalfOpen: 1,
      transitionsToClosed: 1,
      droppedTimelineEntries: 0,
      timelineTruncated: false,
      stateTimeline: [
        [2500, 2],
        [2600, 0],
      ],
    });
    expect(() => validateRegionResult(snapW, warmupOpenStart)).not.toThrow();

    const warmupHalfOpenStart = structuredClone(cleanW);
    Object.assign(warmupHalfOpenStart.repetitions[0].outage!.extensions.circuitBreakers[0], {
      transitionsToOpen: 1,
      transitionsToHalfOpen: 0,
      transitionsToClosed: 1,
      droppedTimelineEntries: 0,
      timelineTruncated: false,
      stateTimeline: [
        [2500, 0],
        [3000, 1],
      ],
    });
    expect(() => validateRegionResult(snapW, warmupHalfOpenStart)).not.toThrow();

    // Warmup-carried timeline with illegal duplicate adjacency [2, 2] MUST still fail!
    const warmupBadAdj = structuredClone(warmupOpenStart);
    Object.assign(warmupBadAdj.repetitions[0].outage!.extensions.circuitBreakers[0], {
      transitionsToOpen: 0,
      transitionsToHalfOpen: 2,
      transitionsToClosed: 0,
      stateTimeline: [
        [2500, 2],
        [2600, 2],
      ],
    });
    expect(() => validateRegionResult(snapW, warmupBadAdj)).toThrow();

    // Legally adjacent warmup timeline [[2500, 1], [3000, 2]] contradicting valid counters (OPEN=0, HALF_OPEN=1, CLOSED=1) MUST fail!
    const legalAdjWrongCounters = structuredClone(warmupOpenStart);
    Object.assign(
      legalAdjWrongCounters.repetitions[0].outage!.extensions.circuitBreakers[0],
      {
        transitionsToOpen: 0,
        transitionsToHalfOpen: 1,
        transitionsToClosed: 1,
        droppedTimelineEntries: 0,
        timelineTruncated: false,
        stateTimeline: [
          [2500, 1],
          [3000, 2],
        ],
      },
    );
    expect(() => validateRegionResult(snapW, legalAdjWrongCounters)).toThrow();

    // 3. Capped 32-entry truncated-prefix & Pass-2 budget-omitted controls
    const scTrunc = makeBreakerV2Scenario((s) => {
      s.workload.baselineRps = 20;
      s.workload.durationSeconds = 30;
      s.workload.warmupSeconds = 2;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 30, multiplier: 1 },
      ];
      s.outage = {
        id: "r2_o3",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_mid"],
        startSeconds: 0,
        durationSeconds: 30,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions.mode = "outage";
      s.extensions!.circuitBreakers = [
        makeBreakerDraft({
          id: "cb_r2_trunc",
          scope: { kind: "edge", edgeId: "app_to_mid", operationIds: ["read"] },
          windowMs: 1000,
          minimumSamples: 1,
          failureRateThreshold: 0.5,
          openDurationMs: 500,
          halfOpenMaxProbes: 1,
          halfOpenSuccessesToClose: 1,
        }),
      ];
    });
    const { snap: snapT, wired: cleanT } = wireRun(scTrunc);
    expect(() => validateRegionResult(snapT, cleanT)).not.toThrow();
    const cbT = cleanT.repetitions[0].outage!.extensions.circuitBreakers[0];
    expect(cbT.stateTimeline.length).toBe(32);
    expect(cbT.droppedTimelineEntries).toBeGreaterThan(0);

    // Truncated timeline where recorded CLOSED entries exceed transitionsToClosed (=0) -> REJECT!
    const badTruncCode = structuredClone(cleanT);
    badTruncCode.repetitions[0].outage!.extensions.circuitBreakers[0].stateTimeline[1][1] = 0;
    expect(() => validateRegionResult(snapT, badTruncCode)).toThrow();

    // Truncated timeline claiming dropped > 0 with fewer than 32 recorded entries (without budget omission) -> REJECT!
    const badTruncShort = structuredClone(cleanT);
    const shortCb = badTruncShort.repetitions[0].outage!.extensions.circuitBreakers[0];
    shortCb.stateTimeline = shortCb.stateTimeline.slice(0, 30);
    shortCb.droppedTimelineEntries += 2;
    expect(() => validateRegionResult(snapT, badTruncShort)).toThrow();

    // Budget-omitted Pass-2 valid control passes, while impossible global counter balance fails!
    const nativeBytes = Buffer.byteLength(
      JSON.stringify(simulateRegionLabScenarioV2(scTrunc)),
    );
    const { snap: snapB, wired: budgetWired } = wireRun(scTrunc, {
      maxResultBytes: nativeBytes - 80,
    });
    expect(
      budgetWired.repetitions[0].outage!.extensions.circuitBreakers[0]
        .timelineOmittedForBudget,
    ).toBe(true);
    expect(() => validateRegionResult(snapB, budgetWired)).not.toThrow();

    const badBudgetCounters = structuredClone(budgetWired);
    const bCb = badBudgetCounters.repetitions[0].outage!.extensions.circuitBreakers[0];
    bCb.transitionsToOpen = 20;
    bCb.transitionsToHalfOpen = 0;
    bCb.transitionsToClosed = 0;
    bCb.droppedTimelineEntries = 20;
    expect(() => validateRegionResult(snapB, badBudgetCounters)).toThrow();
  });
});
