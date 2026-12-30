import { ZodValidationPipe } from "nestjs-zod";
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
import { uniform } from "@/modules/region-lab/engine/random";
import { simulateRegionLabScenario } from "@/modules/region-lab/engine/regional-scenario";
import {
  simulateRegionalExperimentV2,
  simulateRegionalV2,
  simulateRegionLabScenarioV2,
} from "@/modules/region-lab/engine/v2/regional-engine-v2";
import {
  RetryBudgetCoordinator,
  type RetryBudgetTelemetry,
} from "@/modules/region-lab/engine/v2/retry-budget";
import {
  M3C_LIMITS,
  RETRY_TOKEN_EPS,
  adaptRegionalScenarioV2,
  estimateRegionalEventsV2,
  type DraftScenarioV2,
  type RetryBudgetDraft,
  type RetryBudgetInput,
} from "@/modules/region-lab/engine/v2/scenario-v2";
import {
  createCapture,
  RESULT_FORMAT_V3,
} from "@/modules/region-lab/results/result-codec";
import { RegionResults } from "@/modules/region-lab/results/region-results.service";
import { validateRegionResult } from "@/modules/region-lab/worker/region-result";

function makeBaseV1Scenario() {
  return {
    schemaVersion: 1 as const,
    engineContract: "region-lab-event-v1-draft" as const,
    regions: ["us-east", "eu-west"] as ("us-east" | "eu-west")[],
    profiles: [
      {
        id: "app_prof",
        version: 1,
        label: "App profile",
        origin: "custom" as const,
        provenance: "M3c test fixture",
        component: "app" as const,
        properties: {
          serviceTime: { kind: "constant" as const, valueMs: 5 },
          serviceSlotsPerReplica: 4,
          waitingCapacity: 100,
        },
      },
      {
        id: "db_prof",
        version: 1,
        label: "DB profile",
        origin: "custom" as const,
        provenance: "M3c test fixture",
        component: "db" as const,
        properties: {
          readServiceTime: { kind: "constant" as const, valueMs: 4 },
          writeServiceTime: { kind: "constant" as const, valueMs: 6 },
          serviceSlotsPerReplica: 4,
          waitingCapacity: 100,
        },
      },
    ],
    graph: {
      nodes: [
        { id: "us_client", label: "US clients", type: "client" as const, region: "us-east" as const, x: 0, y: 0 },
        { id: "eu_client", label: "EU clients", type: "client" as const, region: "eu-west" as const, x: 0, y: 200 },
        {
          id: "us_app",
          label: "US app",
          type: "app" as const,
          region: "us-east" as const,
          x: 200,
          y: 0,
          profileId: "app_prof",
          profileVersion: 1,
          replicas: 2,
        },
        {
          id: "eu_app",
          label: "EU app",
          type: "app" as const,
          region: "eu-west" as const,
          x: 200,
          y: 200,
          profileId: "app_prof",
          profileVersion: 1,
          replicas: 2,
        },
        {
          id: "primary_db",
          label: "Primary DB",
          type: "db" as const,
          region: "us-east" as const,
          x: 420,
          y: 0,
          profileId: "db_prof",
          profileVersion: 1,
          replicas: 1 as const,
        },
      ],
      edges: [
        {
          id: "us_app_db",
          from: "us_app",
          to: "primary_db",
          operationIds: ["read_item", "write_item"],
          mode: "sync" as const,
          dispatch: "all" as const,
          weight: 1,
        },
        {
          id: "eu_app_db",
          from: "eu_app",
          to: "primary_db",
          operationIds: ["read_item", "write_item"],
          mode: "sync" as const,
          dispatch: "all" as const,
          weight: 1,
        },
      ],
    },
    network: [
      { from: "us-east" as const, to: "us-east" as const, oneWayDelay: { kind: "constant" as const, valueMs: 1 }, bandwidthMbps: 1000, provenance: "test" },
      { from: "eu-west" as const, to: "eu-west" as const, oneWayDelay: { kind: "constant" as const, valueMs: 1 }, bandwidthMbps: 1000, provenance: "test" },
      { from: "us-east" as const, to: "eu-west" as const, oneWayDelay: { kind: "constant" as const, valueMs: 35 }, bandwidthMbps: 1000, provenance: "test" },
      { from: "eu-west" as const, to: "us-east" as const, oneWayDelay: { kind: "constant" as const, valueMs: 35 }, bandwidthMbps: 1000, provenance: "test" },
    ],
    routing: [
      {
        originRegion: "us-east" as const,
        operationId: "read_item",
        policy: "explicit" as const,
        primaryEntryNodeId: "us_app",
        fallbackEntryNodeIds: ["eu_app"],
        detectionMs: 5000,
        switchMs: 1000,
        failbackMs: 5000,
        returnOnRecovery: true,
      },
      {
        originRegion: "us-east" as const,
        operationId: "write_item",
        policy: "explicit" as const,
        primaryEntryNodeId: "us_app",
        fallbackEntryNodeIds: ["eu_app"],
        detectionMs: 5000,
        switchMs: 1000,
        failbackMs: 5000,
        returnOnRecovery: true,
      },
      {
        originRegion: "eu-west" as const,
        operationId: "read_item",
        policy: "explicit" as const,
        primaryEntryNodeId: "eu_app",
        fallbackEntryNodeIds: ["us_app"],
        detectionMs: 5000,
        switchMs: 1000,
        failbackMs: 5000,
        returnOnRecovery: true,
      },
      {
        originRegion: "eu-west" as const,
        operationId: "write_item",
        policy: "explicit" as const,
        primaryEntryNodeId: "eu_app",
        fallbackEntryNodeIds: ["us_app"],
        detectionMs: 5000,
        switchMs: 1000,
        failbackMs: 5000,
        returnOnRecovery: true,
      },
    ],
    workload: {
      baselineRps: 40,
      arrival: "constant_rate" as const,
      durationSeconds: 10,
      warmupSeconds: 2,
      drainSeconds: 5,
      regionalShares: [
        { region: "us-east" as const, shareBps: 6000 },
        { region: "eu-west" as const, shareBps: 4000 },
      ],
      operations: [
        {
          id: "read_item",
          label: "Read item",
          kind: "read" as const,
          shareBps: 7000,
          requestBytes: 256,
          responseBytes: 1024,
          deadlineMs: 2000,
          idempotent: true,
          retry: { maxAttempts: 3, baseBackoffMs: 20, maxBackoffMs: 200, jitterRatio: 0.2 },
        },
        {
          id: "write_item",
          label: "Write item",
          kind: "write" as const,
          shareBps: 3000,
          requestBytes: 512,
          responseBytes: 256,
          deadlineMs: 2000,
          idempotent: false,
          retry: { maxAttempts: 1, baseBackoffMs: 20, maxBackoffMs: 200, jitterRatio: 0 },
        },
      ],
      schedule: [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ],
    },
    outage: null as any,
    targets: { p95Ms: 250, errorBudgetRatio: 0.05, perRegion: [] },
    runOptions: { mode: "baseline" as const, seed: 20261208, repetitions: 1 },
  };
}

function makeBudgetDraft(
  overrides: Partial<RetryBudgetDraft> = {},
): RetryBudgetDraft {
  return {
    id: "rb_global",
    label: "Global retry budget",
    enabled: true,
    scope: { kind: "global" },
    maxRetryRatio: 0.2,
    burstAllowance: 20,
    initialTokens: 20,
    minRetriesPerSecond: 0,
    jitterStrategy: "full",
    ...overrides,
  };
}

function makeBudgetInput(
  overrides: Partial<RetryBudgetInput> = {},
): RetryBudgetInput {
  return {
    id: "rb_global",
    enabled: true,
    scope: { kind: "global" },
    maxRetryRatio: 0.2,
    burstAllowance: 20,
    initialTokens: 20,
    minRetriesPerSecond: 0,
    jitterStrategy: "full",
    ...overrides,
  };
}

function makeRetryV2Scenario(mutate?: (s: DraftScenarioV2) => void): DraftScenarioV2 {
  const base = {
    ...structuredClone(makeBaseV1Scenario()),
    schemaVersion: 2 as const,
    engineContract: "region-lab-event-v2-draft" as const,
    extensions: {
      retryBudgets: [makeBudgetDraft()],
    },
  } as DraftScenarioV2;
  if (mutate) mutate(base);
  return base;
}

function wireRun(sc: DraftScenarioV2) {
  const snap = frozenSnapshot(sc);
  const cap = createCapture(sc.workload.durationSeconds * 1000, RESULT_FORMAT_V3);
  const res = simulateRegionLabScenarioV2(sc, {
    onSamples: cap.onSamples,
    onRootEvent: cap.onRootEvent,
  });
  const wired = {
    ...res,
    wireVersion: RESULT_FORMAT_V3,
    telemetry: { executions: cap.executions },
  };
  return { snap, wired, res };
}

describe("Stage 9 M3c — Shared Retry Budgets", () => {
  it("validates M3c retryBudgets strictly across schema, semantics, and Nest DTO pipes while keeping M3d-M3e rejected", () => {
    const valid = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_global", scope: { kind: "global" } }),
        makeBudgetDraft({ id: "rb_us", scope: { kind: "region", region: "us-east" } }),
        makeBudgetDraft({ id: "rb_read", scope: { kind: "operation", operationId: "read_item" } }),
      ];
    });
    const adapted = adaptRegionalScenarioV2(valid);
    expect(adapted.input.retryBudgets).toHaveLength(3);
    expect(resolveScenario(valid).scenario.schemaVersion).toBe(2);
    expect(codeDigest(2)).toBeTruthy();

    // Nest DTO pipe acceptance for create / patch / validate
    const pipe = new ZodValidationPipe();
    expect(() =>
      pipe.transform(
        { name: "Valid M3c", scenario: valid },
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

    // RETRY_MAX_COUNT_EXCEEDED (> 8 budgets, even when disabled)
    const tooMany = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = Array.from({ length: M3C_LIMITS.maxBudgets + 1 }, (_, i) =>
        makeBudgetDraft({
          id: `rb_${i}`,
          enabled: false,
          scope: { kind: "operation", operationId: "read_item" },
        }),
      );
    });
    expect(() => adaptRegionalScenarioV2(tooMany)).toThrow(/RETRY_MAX_COUNT_EXCEEDED/);

    // RETRY_DUPLICATE_SCOPE (global, operation — even when enabled: false)
    const dupGlobal = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_g1", enabled: false, scope: { kind: "global" } }),
        makeBudgetDraft({ id: "rb_g2", enabled: false, scope: { kind: "global" } }),
      ];
    });
    expect(() => adaptRegionalScenarioV2(dupGlobal)).toThrow(/RETRY_DUPLICATE_SCOPE/);

    const dupOp = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_o1", scope: { kind: "operation", operationId: "read_item" } }),
        makeBudgetDraft({ id: "rb_o2", enabled: false, scope: { kind: "operation", operationId: "read_item" } }),
      ];
    });
    expect(() => adaptRegionalScenarioV2(dupOp)).toThrow(/RETRY_DUPLICATE_SCOPE/);

    // RETRY_INACTIVE_REGION (even when enabled: false)
    const badRegion = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_ap", enabled: false, scope: { kind: "region", region: "ap-south" } }),
      ];
    });
    expect(() => adaptRegionalScenarioV2(badRegion)).toThrow(/RETRY_INACTIVE_REGION/);

    // RETRY_UNKNOWN_OPERATION (even when enabled: false)
    const badOp = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_missing", enabled: false, scope: { kind: "operation", operationId: "missing_op" } }),
      ];
    });
    expect(() => adaptRegionalScenarioV2(badOp)).toThrow(/RETRY_UNKNOWN_OPERATION/);

    // RETRY_INITIAL_EXCEEDS_BURST (even when enabled: false)
    const badInit = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_init", enabled: false, burstAllowance: 5, initialTokens: 6 }),
      ];
    });
    expect(() => adaptRegionalScenarioV2(badInit)).toThrow(/RETRY_INITIAL_EXCEEDS_BURST/);

    // DUPLICATE_GLOBAL_ID (collision with node ID)
    const dupGlobalId = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [makeBudgetDraft({ id: "us_app" })];
    });
    expect(() => adaptRegionalScenarioV2(dupGlobalId)).toThrow(/DUPLICATE_GLOBAL_ID/);

    // Invalid numeric bounds & unknown jitterStrategy
    const badRatio = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [makeBudgetDraft({ maxRetryRatio: 1.5 })];
    });
    expect(() => adaptRegionalScenarioV2(badRatio)).toThrow();
    const badJitter = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [makeBudgetDraft({ jitterStrategy: "decorrelated" as any })];
    });
    expect(() => adaptRegionalScenarioV2(badJitter)).toThrow();

    // M3d & M3e remain explicitly rejected
    for (const badExt of [
      { dnsFailover: { enabled: false } },
    ]) {
      const blocked = makeRetryV2Scenario((s) => {
        s.extensions = badExt as any;
      });
      expect(() => adaptRegionalScenarioV2(blocked)).toThrow(/Invalid input: expected true/);
      expect(() =>
        pipe.transform(
          { name: "Blocked M3d-e", scenario: blocked },
          { type: "body", metatype: CreateRegionDto as any },
        ),
      ).toThrow();
    }
  });

  it("verifies analytical token-bucket mechanics: R5 epsilon, scope jitter precedence, atomic multi-budget deduction, deadline-before-token, policy suppression, and UD-05 warmup/drain isolation", () => {
    // 1. R5 RETRY_TOKEN_EPS = 1e-12: 9 * 0.1 = 0.9 denies; 10 * 0.1 = 0.9999999999999999 grants
    {
      const coord = new RetryBudgetCoordinator(
        [
          makeBudgetInput({
            id: "rb_eps",
            maxRetryRatio: 0.1,
            burstAllowance: 10,
            initialTokens: 0,
            minRetriesPerSecond: 0,
            jitterStrategy: "none",
          }),
        ],
        0,
        1000,
      );
      coord.observeWarmupStart();
      for (let i = 0; i < 9; i++) coord.onFirstAttempt("us-east", "read_item", 10, true);
      const denied = coord.evaluateRetry({
        originRegion: "us-east",
        operationId: "read_item",
        idempotent: true,
        attempt: 1,
        maxAttempts: 3,
        baseBackoffMs: 20,
        maxBackoffMs: 100,
        error: "UNAVAILABLE",
        nowMs: 10,
        deadlineMs: 500,
        measured: true,
        seed: 1,
        rootKey: "r1",
      });
      expect(denied.kind).toBe("suppressed_budget");

      // 10th deposit reaches IEEE-754 0.9999999999999999 >= 1 - 1e-12
      coord.onFirstAttempt("us-east", "read_item", 20, true);
      const granted = coord.evaluateRetry({
        originRegion: "us-east",
        operationId: "read_item",
        idempotent: true,
        attempt: 1,
        maxAttempts: 3,
        baseBackoffMs: 20,
        maxBackoffMs: 100,
        error: "UNAVAILABLE",
        nowMs: 20,
        deadlineMs: 500,
        measured: true,
        seed: 1,
        rootKey: "r2",
      });
      expect(granted.kind).toBe("granted");
      if (granted.kind === "granted") expect(granted.retryAtMs).toBe(40);
      const [row] = coord.finalizeAll();
      expect(row.retriesRequested).toBe(2);
      expect(row.retriesGranted).toBe(1);
      expect(row.retriesSuppressedByBudget).toBe(1);
      expect(row.minTokensObserved).toBe(0);
      expect(row.endTokens).toBe(0);
      expect(RETRY_TOKEN_EPS).toBe(1e-12);
    }

    // 2. Scope jitter owner precedence (operation > region > global) & deterministic stream
    {
      const seed = 424242;
      const coord = new RetryBudgetCoordinator(
        [
          makeBudgetInput({ id: "rb_g", scope: { kind: "global" }, jitterStrategy: "none", burstAllowance: 50, initialTokens: 50 }),
          makeBudgetInput({ id: "rb_r", scope: { kind: "region", region: "us-east" }, jitterStrategy: "equal", burstAllowance: 50, initialTokens: 50 }),
          makeBudgetInput({ id: "rb_o", scope: { kind: "operation", operationId: "read_item" }, jitterStrategy: "full", burstAllowance: 50, initialTokens: 50 }),
        ],
        0,
        10000,
      );
      coord.observeWarmupStart();

      // All 3 match -> operation ("full") owns jitter
      const uFull = uniform(seed, "v2:retry-jitter", "rk_full", 1);
      const dFull = coord.evaluateRetry({
        originRegion: "us-east",
        operationId: "read_item",
        idempotent: true,
        attempt: 1,
        maxAttempts: 3,
        baseBackoffMs: 100,
        maxBackoffMs: 400,
        error: "UNAVAILABLE",
        nowMs: 100,
        deadlineMs: 5000,
        measured: true,
        seed,
        rootKey: "rk_full",
      });
      expect(dFull.kind).toBe("granted");
      if (dFull.kind === "granted") expect(dFull.retryAtMs).toBeCloseTo(100 + 100 * uFull, 12);

      // Global + region match -> region ("equal") owns jitter
      const uEqual = uniform(seed, "v2:retry-jitter", "rk_eq", 1);
      const dEqual = coord.evaluateRetry({
        originRegion: "us-east",
        operationId: "other_op",
        idempotent: true,
        attempt: 1,
        maxAttempts: 3,
        baseBackoffMs: 100,
        maxBackoffMs: 400,
        error: "UNAVAILABLE",
        nowMs: 200,
        deadlineMs: 5000,
        measured: true,
        seed,
        rootKey: "rk_eq",
      });
      expect(dEqual.kind).toBe("granted");
      if (dEqual.kind === "granted") expect(dEqual.retryAtMs).toBeCloseTo(200 + 50 + 50 * uEqual, 12);

      // Global only -> global ("none") owns jitter (exact base * 2^(attempt-1))
      const dNone = coord.evaluateRetry({
        originRegion: "eu-west",
        operationId: "other_op",
        idempotent: true,
        attempt: 2,
        maxAttempts: 3,
        baseBackoffMs: 100,
        maxBackoffMs: 400,
        error: "UNAVAILABLE",
        nowMs: 300,
        deadlineMs: 5000,
        measured: true,
        seed,
        rootKey: "rk_none",
      });
      expect(dNone.kind).toBe("granted");
      if (dNone.kind === "granted") expect(dNone.retryAtMs).toBe(500);
    }

    // 3. Atomic all-or-nothing deduction + Check 4 deadline-before-token + Policy suppression
    {
      const coord = new RetryBudgetCoordinator(
        [
          makeBudgetInput({
            id: "rb_g",
            scope: { kind: "global" },
            maxRetryRatio: 0,
            burstAllowance: 5,
            initialTokens: 5,
            minRetriesPerSecond: 0,
            jitterStrategy: "none",
          }),
          makeBudgetInput({
            id: "rb_o",
            scope: { kind: "operation", operationId: "read_item" },
            maxRetryRatio: 0,
            burstAllowance: 5,
            initialTokens: 0,
            minRetriesPerSecond: 0,
            jitterStrategy: "none",
          }),
        ],
        0,
        5000,
      );
      coord.observeWarmupStart();

      // Operation bucket has 0 tokens -> vetoes retry; global MUST NOT lose any token
      const vetoed = coord.evaluateRetry({
        originRegion: "us-east",
        operationId: "read_item",
        idempotent: true,
        attempt: 1,
        maxAttempts: 3,
        baseBackoffMs: 20,
        maxBackoffMs: 100,
        error: "UNAVAILABLE",
        nowMs: 100,
        deadlineMs: 500,
        measured: true,
        seed: 7,
        rootKey: "v1",
      });
      expect(vetoed.kind).toBe("suppressed_budget");

      // Check 4 deadline-before-token on global-only op ("other_op"): 100 + 200 >= 300 -> suppressed_deadline, 0 deduction
      const deadlineHit = coord.evaluateRetry({
        originRegion: "us-east",
        operationId: "other_op",
        idempotent: true,
        attempt: 1,
        maxAttempts: 3,
        baseBackoffMs: 200,
        maxBackoffMs: 400,
        error: "UNAVAILABLE",
        nowMs: 100,
        deadlineMs: 300,
        measured: true,
        seed: 7,
        rootKey: "v2",
      });
      expect(deadlineHit.kind).toBe("suppressed_deadline");

      // Policy suppressions: CIRCUIT_OPEN, non-idempotent, maxAttempts reached, DEADLINE expiry
      expect(
        coord.evaluateRetry({
          originRegion: "us-east",
          operationId: "read_item",
          idempotent: true,
          attempt: 1,
          maxAttempts: 3,
          baseBackoffMs: 20,
          maxBackoffMs: 100,
          error: "CIRCUIT_OPEN",
          nowMs: 110,
          deadlineMs: 500,
          measured: true,
          seed: 7,
          rootKey: "p1",
        }).kind,
      ).toBe("suppressed_policy");
      expect(
        coord.evaluateRetry({
          originRegion: "us-east",
          operationId: "read_item",
          idempotent: false,
          attempt: 1,
          maxAttempts: 3,
          baseBackoffMs: 20,
          maxBackoffMs: 100,
          error: "UNAVAILABLE",
          nowMs: 120,
          deadlineMs: 500,
          measured: true,
          seed: 7,
          rootKey: "p2",
        }).kind,
      ).toBe("suppressed_policy");
      expect(
        coord.evaluateRetry({
          originRegion: "us-east",
          operationId: "read_item",
          idempotent: true,
          attempt: 3,
          maxAttempts: 3,
          baseBackoffMs: 20,
          maxBackoffMs: 100,
          error: "UNAVAILABLE",
          nowMs: 130,
          deadlineMs: 500,
          measured: true,
          seed: 7,
          rootKey: "p3",
        }).kind,
      ).toBe("suppressed_policy");
      coord.onDeadlineExpiry("us-east", "read_item", true);

      const rows = coord.finalizeAll();
      const g = rows.find((r) => r.budgetId === "rb_g")!;
      const o = rows.find((r) => r.budgetId === "rb_o")!;
      expect(g.endTokens).toBe(5);
      expect(g.minTokensObserved).toBe(5);
      expect(g.retriesRequested).toBe(2);
      expect(g.retriesGranted).toBe(0);
      expect(g.retriesSuppressedByBudget).toBe(0); // vetoed by rb_o, not rb_g!
      expect(g.retriesSuppressedByDeadline).toBe(1);
      expect(g.retriesSuppressedByPolicy).toBe(4);
      expect(o.retriesRequested).toBe(1);
      expect(o.retriesSuppressedByBudget).toBe(1);
      expect(o.retriesSuppressedByPolicy).toBe(4);
    }

    // 4. Binding UD-05 warmup/measurement/drain boundary test (zero added timers)
    {
      const coord = new RetryBudgetCoordinator(
        [
          makeBudgetInput({
            id: "rb_ud05",
            scope: { kind: "global" },
            maxRetryRatio: 0,
            burstAllowance: 10,
            initialTokens: 2,
            minRetriesPerSecond: 2, // 0.002 tokens/ms
            jitterStrategy: "none",
          }),
        ],
        1000, // warmupMs
        2000, // endMs
      );

      // Warmup dip at t = 100ms: tokens refill 2.0 -> 2.2, two retries drop balance to 0.2!
      for (const rk of ["w1", "w2"]) {
        expect(
          coord.evaluateRetry({
            originRegion: "us-east",
            operationId: "read_item",
            idempotent: true,
            attempt: 1,
            maxAttempts: 3,
            baseBackoffMs: 10,
            maxBackoffMs: 100,
            error: "UNAVAILABLE",
            nowMs: 100,
            deadlineMs: 500,
            measured: false,
            seed: 11,
            rootKey: rk,
          }).kind,
        ).toBe("granted");
      }

      // At warmupMs = 1000ms: 900ms elapsed * 0.002 = +1.8 -> carried balance = 0.2 + 1.8 = 2.0
      coord.observeWarmupStart();

      // At t = 1200ms (measurement window): +0.4 -> 2.4; 1 retry -> drops to 1.4
      coord.onFirstAttempt("us-east", "read_item", 1200, true);
      expect(
        coord.evaluateRetry({
          originRegion: "us-east",
          operationId: "read_item",
          idempotent: true,
          attempt: 1,
          maxAttempts: 3,
          baseBackoffMs: 10,
          maxBackoffMs: 100,
          error: "UNAVAILABLE",
          nowMs: 1200,
          deadlineMs: 3000,
          measured: true,
          seed: 11,
          rootKey: "m1",
        }).kind,
      ).toBe("granted");

      // At t = 2500ms (post-end drain): endTokens MUST be exact t = 2000ms balance = 1.4 + 0.8 * 2 = 3.0.
      // Drain consumes 4 retries at t = 2500ms (live balance 3.0 + 1.0 - 4.0 = 0.0 < 1.4),
      // which MUST NOT contaminate minTokensObserved (1.4) or endTokens (3.0)!
      for (const rk of ["d1", "d2", "d3", "d4"]) {
        expect(
          coord.evaluateRetry({
            originRegion: "us-east",
            operationId: "read_item",
            idempotent: true,
            attempt: 1,
            maxAttempts: 3,
            baseBackoffMs: 10,
            maxBackoffMs: 100,
            error: "UNAVAILABLE",
            nowMs: 2500,
            deadlineMs: 4000,
            measured: false,
            seed: 11,
            rootKey: rk,
          }).kind,
        ).toBe("granted");
      }

      const [row] = coord.finalizeAll();
      expect(row.firstAttempts).toBe(1);
      expect(row.retriesRequested).toBe(1);
      expect(row.retriesGranted).toBe(1);
      expect(row.minTokensObserved).toBeCloseTo(1.4, 12); // excludes warmup 0.2 & drain 0.0
      expect(row.endTokens).toBeCloseTo(3.0, 12); // exact t = endMs balance
    }
  });

  it("caps retry amplification end-to-end under outage, preserves determinism, zero-timer lazy refill, and exact population conservation", () => {
    const makeFailingScenario = (budgets?: RetryBudgetDraft[]) =>
      makeRetryV2Scenario((s) => {
        s.workload.baselineRps = 60;
        s.workload.durationSeconds = 12;
        s.workload.warmupSeconds = 2;
        s.workload.schedule = [
          { atSeconds: 0, multiplier: 1 },
          { atSeconds: 12, multiplier: 1 },
        ];
        s.workload.operations = [
          {
            id: "read_item",
            label: "Read item",
            kind: "read",
            shareBps: 10000,
            requestBytes: 256,
            responseBytes: 512,
            deadlineMs: 2000,
            idempotent: true,
            retry: { maxAttempts: 3, baseBackoffMs: 20, maxBackoffMs: 100, jitterRatio: 0.25 },
          },
        ];
        s.graph.edges = s.graph.edges.map((e) => ({ ...e, operationIds: ["read_item"] }));
        s.routing = s.routing.filter((r) => r.operationId === "read_item");
        s.outage = {
          id: "us_app_outage",
          scope: "application_deployment",
          region: "us-east",
          affectedNodeIds: ["us_app"],
          startSeconds: 3,
          durationSeconds: 4,
          inFlightPolicy: "abort_at_failed_node",
        };
        s.runOptions = { mode: "outage", seed: 777123, repetitions: 1 };
        s.extensions = budgets ? { retryBudgets: budgets } : undefined;
      });

    const unboundedInput = makeFailingScenario(undefined);
    const boundedInput = makeFailingScenario([
      makeBudgetDraft({
        id: "rb_tight",
        scope: { kind: "global" },
        maxRetryRatio: 0.05,
        burstAllowance: 2,
        initialTokens: 2,
        minRetriesPerSecond: 0,
        jitterStrategy: "full",
      }),
    ]);

    const unboundedView = simulateRegionLabScenarioV2(unboundedInput).repetitions[0].outage!;
    const { snap, wired, res: boundedExp1 } = wireRun(boundedInput);
    const boundedExp2 = simulateRegionLabScenarioV2(boundedInput);

    // Determinism
    expect(boundedExp1).toEqual(boundedExp2);

    const boundedView = boundedExp1.repetitions[0].outage!;
    const rb = boundedView.extensions.retryBudgets[0];
    expect(rb.budgetId).toBe("rb_tight");
    expect(rb.scopeKind).toBe("global");
    expect(rb.scopeTarget).toBe("global");
    expect(rb.retriesRequested).toBeGreaterThan(0);
    expect(rb.retriesSuppressedByBudget).toBeGreaterThan(0);
    expect(boundedView.summary.attempts).toBeLessThan(unboundedView.summary.attempts);
    expect(rb.firstAttempts).toBe(boundedView.summary.offeredRequests);
    expect(rb.firstAttempts + rb.retriesGranted).toBe(boundedView.summary.attempts);
    expect(rb.amplificationRatio).toBeCloseTo(
      (rb.firstAttempts + rb.retriesGranted) / rb.firstAttempts,
      12,
    );
    expect(rb.minTokensObserved).toBeGreaterThanOrEqual(0);
    expect(rb.minTokensObserved).toBeLessThanOrEqual(rb.endTokens + 1e-12);
    expect(rb.endTokens).toBeLessThanOrEqual(2 + 1e-12);

    // Worker result validation passes
    expect(() => validateRegionResult(snap, wired)).not.toThrow();

    // Zero-timer lazy refill check on healthy baseline (no retries triggered):
    // processedEvents and R4 estimate must be IDENTICAL for minRetriesPerSecond=0 vs 100
    const healthy0 = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [makeBudgetDraft({ id: "rb_lazy", minRetriesPerSecond: 0 })];
    });
    const healthy100 = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [makeBudgetDraft({ id: "rb_lazy", minRetriesPerSecond: 100 })];
    });
    const spec0 = adaptRegionalScenarioV2(healthy0).input;
    const spec100 = adaptRegionalScenarioV2(healthy100).input;
    expect(estimateRegionalEventsV2(spec0, healthy0.runOptions)).toEqual(
      estimateRegionalEventsV2(spec100, healthy100.runOptions),
    );
    const run0 = simulateRegionalV2(spec0);
    const run100 = simulateRegionalV2(spec100);
    expect(run0.diagnostics.processedEvents).toBe(run100.diagnostics.processedEvents);
  });

  it("composes M3a connection pools, M3b circuit breakers (CIRCUIT_OPEN -> retriesSuppressedByPolicy), and overlapping M3c scopes cleanly", () => {
    const composed = makeRetryV2Scenario((s) => {
      s.profiles.push({
        id: "pool_prof",
        version: 1,
        label: "Pool",
        origin: "custom",
        provenance: "M3c composition test",
        component: "connection_pool",
        properties: {
          maxConnections: 2,
          initialReadyConnections: 2,
          maxWaitingRequests: 4,
          acquireTimeoutMs: 50,
          connectionSetupTime: { kind: "constant", valueMs: 5 },
          idleEvictionMs: null,
        },
      });
      s.graph.nodes.push({
        id: "us_pool",
        label: "US DB Pool",
        type: "connection_pool",
        region: "us-east",
        x: 320,
        y: 0,
        targetDbNodeId: "primary_db",
        profileId: "pool_prof",
        profileVersion: 1,
        replicas: 1,
      });
      s.graph.edges = [
        {
          id: "us_app_pool",
          from: "us_app",
          to: "us_pool",
          operationIds: ["read_item", "write_item"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
        {
          id: "us_pool_db",
          from: "us_pool",
          to: "primary_db",
          operationIds: ["read_item", "write_item"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
        {
          id: "eu_app_db",
          from: "eu_app",
          to: "primary_db",
          operationIds: ["read_item", "write_item"],
          mode: "sync",
          dispatch: "all",
          weight: 1,
        },
      ];
      s.profiles[1].properties = {
        ...s.profiles[1].properties,
        readServiceTime: { kind: "constant", valueMs: 80 },
        writeServiceTime: { kind: "constant", valueMs: 80 },
      };
      s.workload.baselineRps = 80;
      s.workload.durationSeconds = 10;
      s.workload.warmupSeconds = 1;
      s.extensions = {
        circuitBreakers: [
          {
            id: "cb_pool",
            label: "Pool edge breaker",
            enabled: true,
            scope: { kind: "edge", edgeId: "us_app_pool", operationIds: ["read_item", "write_item"] },
            windowMs: 5000,
            minimumSamples: 5,
            failureRateThreshold: 0.25,
            countedFailures: ["POOL_TIMEOUT", "POOL_QUEUE_FULL", "DEADLINE", "UNAVAILABLE"],
            openDurationMs: 2000,
            halfOpenMaxProbes: 2,
            halfOpenSuccessesToClose: 2,
          },
        ],
        retryBudgets: [
          makeBudgetDraft({ id: "rb_global", scope: { kind: "global" }, maxRetryRatio: 0.1, burstAllowance: 5, initialTokens: 5, jitterStrategy: "none" }),
          makeBudgetDraft({ id: "rb_us", scope: { kind: "region", region: "us-east" }, maxRetryRatio: 0.1, burstAllowance: 5, initialTokens: 5, jitterStrategy: "equal" }),
          makeBudgetDraft({ id: "rb_read", scope: { kind: "operation", operationId: "read_item" }, maxRetryRatio: 0.1, burstAllowance: 5, initialTokens: 5, jitterStrategy: "full" }),
        ],
      };
    });

    const { snap, wired, res } = wireRun(composed);
    const view = res.repetitions[0].baseline!;

    expect(view.extensions.connectionPools).toHaveLength(1);
    expect(view.extensions.circuitBreakers).toHaveLength(1);
    expect(view.extensions.retryBudgets).toHaveLength(3);
    expect(view.extensions.circuitBreakers[0].rejectedOpenCalls).toBeGreaterThan(0);

    const g = view.extensions.retryBudgets.find((r) => r.budgetId === "rb_global")!;
    const us = view.extensions.retryBudgets.find((r) => r.budgetId === "rb_us")!;
    const read = view.extensions.retryBudgets.find((r) => r.budgetId === "rb_read")!;

    // CIRCUIT_OPEN rejections and non-idempotent writes must increment retriesSuppressedByPolicy
    expect(g.retriesSuppressedByPolicy).toBeGreaterThan(0);
    expect(us.retriesSuppressedByPolicy).toBeGreaterThan(0);

    // Exact population conservation across all three scopes
    expect(g.firstAttempts).toBe(view.summary.offeredRequests);
    expect(g.firstAttempts + g.retriesGranted).toBe(view.summary.attempts);
    expect(us.firstAttempts).toBe(view.origins["us-east"].offeredRequests);
    expect(us.firstAttempts + us.retriesGranted).toBe(view.origins["us-east"].attempts);
    expect(read.firstAttempts).toBe(view.operations["read_item"].offeredRequests);
    expect(read.firstAttempts + read.retriesGranted).toBe(view.operations["read_item"].attempts);

    expect(() => validateRegionResult(snap, wired)).not.toThrow();
  });

  it("preserves disabled-budget V1/V2 numerical parity and visual-label hash invariance", () => {
    const v1Raw = makeBaseV1Scenario();
    const v1View = simulateRegionLabScenario(v1Raw).repetitions[0].baseline!;

    const v2Empty = makeRetryV2Scenario((s) => {
      delete s.extensions;
    });
    const v2Disabled = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_off", label: "Label A", enabled: false, initialTokens: 12, burstAllowance: 20 }),
      ];
    });
    const v2DisabledRenamed = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_off", label: "Renamed Label B", enabled: false, initialTokens: 12, burstAllowance: 20 }),
      ];
    });
    const v2ModifiedRatio = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_off", label: "Label A", enabled: false, initialTokens: 12, burstAllowance: 20, maxRetryRatio: 0.5 }),
      ];
    });

    // Visual-label invariance vs numerical sensitivity via frozenSnapshot().inputHash
    expect(frozenSnapshot(v2Disabled).inputHash).toBe(frozenSnapshot(v2DisabledRenamed).inputHash);
    expect(frozenSnapshot(v2Disabled).inputHash).not.toBe(frozenSnapshot(v2ModifiedRatio).inputHash);

    const rEmpty = simulateRegionLabScenarioV2(v2Empty).repetitions[0].baseline!;
    const { snap: snapDisabled, wired: wiredDisabled, res: expDisabled } = wireRun(v2Disabled);
    const rDisabled = expDisabled.repetitions[0].baseline!;

    // V2 empty vs V2 disabled exact bit-for-bit parity
    expect(rDisabled.summary).toEqual(rEmpty.summary);
    expect(rDisabled.origins).toEqual(rEmpty.origins);
    expect(rDisabled.operations).toEqual(rEmpty.operations);
    expect(rDisabled.nodes).toEqual(rEmpty.nodes);
    expect(rDisabled.diagnostics.processedEvents).toBe(rEmpty.diagnostics.processedEvents);

    // V1 vs V2 numerical parity (V2 adds zero-valued CIRCUIT_OPEN / POOL_TIMEOUT / POOL_QUEUE_FULL keys)
    const stripZeroV2FailureKeys = (summary: any) => {
      expect(summary.failures.CIRCUIT_OPEN).toBe(0);
      expect(summary.failures.POOL_TIMEOUT).toBe(0);
      expect(summary.failures.POOL_QUEUE_FULL).toBe(0);
      const failures = { ...summary.failures };
      delete failures.CIRCUIT_OPEN;
      delete failures.POOL_TIMEOUT;
      delete failures.POOL_QUEUE_FULL;
      return { ...summary, failures };
    };
    expect(stripZeroV2FailureKeys(rEmpty.summary)).toEqual(v1View.summary);
    expect(stripZeroV2FailureKeys(rDisabled.summary)).toEqual(v1View.summary);
    for (const reg of Object.keys(v1View.origins)) {
      expect(stripZeroV2FailureKeys(rDisabled.origins[reg])).toEqual(v1View.origins[reg]);
    }
    for (const op of Object.keys(v1View.operations)) {
      expect(stripZeroV2FailureKeys(rDisabled.operations[op])).toEqual(v1View.operations[op]);
    }
    expect(rDisabled.nodes).toEqual(v1View.nodes);
    expect(rDisabled.diagnostics.processedEvents).toBe(v1View.diagnostics.processedEvents);

    // Disabled budget telemetry invariants
    expect(rDisabled.extensions.retryBudgets).toEqual([
      {
        budgetId: "rb_off",
        scopeKind: "global",
        scopeTarget: "global",
        firstAttempts: 0,
        retriesRequested: 0,
        retriesGranted: 0,
        retriesSuppressedByBudget: 0,
        retriesSuppressedByDeadline: 0,
        retriesSuppressedByPolicy: 0,
        amplificationRatio: 1,
        minTokensObserved: 12,
        endTokens: 12,
      },
    ]);
    expect(() => validateRegionResult(snapDisabled, wiredDisabled)).not.toThrow();
  });

  it("rejects corrupted, duplicate, or conservation-violating retryBudgets telemetry in worker validateRegionResult", () => {
    const input = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({ id: "rb_g", scope: { kind: "global" }, burstAllowance: 10, initialTokens: 10 }),
        makeBudgetDraft({ id: "rb_off", enabled: false, scope: { kind: "region", region: "us-east" }, burstAllowance: 10, initialTokens: 4 }),
      ];
    });
    const { snap, wired } = wireRun(input);
    expect(() => validateRegionResult(snap, wired)).not.toThrow();

    const getBudgets = (w: any): RetryBudgetTelemetry[] =>
      w.repetitions[0].baseline.extensions.retryBudgets;

    const corruptions: Array<[string, (w: any) => void]> = [
      [
        "duplicate budgetId",
        (w) => {
          getBudgets(w)[1].budgetId = "rb_g";
        },
      ],
      [
        "wrong scopeTarget",
        (w) => {
          getBudgets(w)[0].scopeTarget = "us-east";
        },
      ],
      [
        "broken firstAttempts vs population offeredRequests",
        (w) => {
          getBudgets(w)[0].firstAttempts += 1;
        },
      ],
      [
        "broken attempts conservation (firstAttempts + retriesGranted !== pop.attempts)",
        (w) => {
          getBudgets(w)[0].retriesRequested += 1;
          getBudgets(w)[0].retriesGranted += 1;
          getBudgets(w)[0].amplificationRatio =
            (getBudgets(w)[0].firstAttempts + getBudgets(w)[0].retriesGranted) /
            getBudgets(w)[0].firstAttempts;
        },
      ],
      [
        "wrong amplificationRatio",
        (w) => {
          getBudgets(w)[0].amplificationRatio = 2.5;
        },
      ],
      [
        "minTokensObserved > endTokens",
        (w) => {
          getBudgets(w)[0].minTokensObserved = getBudgets(w)[0].endTokens + 0.1;
        },
      ],
      [
        "endTokens > burstAllowance",
        (w) => {
          getBudgets(w)[0].endTokens = 10.5;
        },
      ],
      [
        "outcome sum exceeds retriesRequested",
        (w) => {
          getBudgets(w)[0].retriesSuppressedByBudget = getBudgets(w)[0].retriesRequested + 1;
        },
      ],
      [
        "non-zero counter on disabled budget",
        (w) => {
          getBudgets(w)[1].retriesRequested = 1;
        },
      ],
      [
        "wrong endTokens on disabled budget",
        (w) => {
          getBudgets(w)[1].endTokens = 5;
        },
      ],
      [
        "extra unexpected key on retry budget row",
        (w) => {
          (getBudgets(w)[0] as any).unexpectedKey = 1;
        },
      ],
    ];

    for (const [label, mutate] of corruptions) {
      const bad = structuredClone(wired);
      mutate(bad);
      let threw = false;
      try {
        validateRegionResult(snap, bad);
      } catch {
        threw = true;
      }
      expect({ label, threw }).toEqual({ label, threw: true });
    }
  });

  it("supports RegionResults inspect('retries'), compare() foundation/policyExperimentDelta, and PDF report()", async () => {
    const noBudget = makeRetryV2Scenario((s) => {
      delete s.extensions;
    });
    const disabledBudget = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [makeBudgetDraft({ id: "rb_off", enabled: false })];
    });
    const enabledBudget = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [makeBudgetDraft({ id: "rb_on", enabled: true })];
    });

    const runIdA = "11111111-1111-4111-8111-111111111111";
    const runIdB = "22222222-2222-4222-8222-222222222222";
    const runIdC = "33333333-3333-4333-8333-333333333333";

    const buildRow = (id: string, sc: DraftScenarioV2) => {
      const { snap, wired } = wireRun(sc);
      return {
        id,
        experiment_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        experiment_revision: 1,
        current_revision: 1,
        status: "completed",
        snapshot: { ...snap, metadata: { name: "M3c Test", description: "", sourceDesign: null } },
        result: wired,
        input_hash: snap.inputHash,
        engine_version: snap.engineVersion,
        created_at: new Date("2026-12-08T00:00:00.000Z"),
        started_at: new Date("2026-12-08T00:00:00.000Z"),
        finished_at: new Date("2026-12-08T00:00:01.000Z"),
        failure: null,
      };
    };

    const rowsById = new Map([
      [runIdA, buildRow(runIdA, noBudget)],
      [runIdB, buildRow(runIdB, enabledBudget)],
      [runIdC, buildRow(runIdC, disabledBudget)],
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

    // 1. inspect(..., view: "retries")
    const inspected = await resultsSvc.inspect("owner1", runIdB, {
      scenario: "baseline",
      repetition: 0,
      view: "retries",
    });
    expect(inspected.items).toHaveLength(1);
    expect((inspected.items[0] as any).budgetId).toBe("rb_on");
    expect(inspected.extensions?.retryBudgets?.length).toBe(1);

    // 2. compare: no-budget vs disabled-budget => comparable: true
    const cmpOff = await resultsSvc.compare("owner1", runIdA, {
      otherId: runIdC,
      left: "baseline",
      right: "baseline",
      repetition: 0,
    });
    expect(cmpOff.comparable).toBe(true);
    expect(cmpOff.reasons).toEqual([]);

    // 3. compare: no-budget vs enabled-budget => reasons: ["extensions"] + policyExperimentDelta
    const cmpOn = await resultsSvc.compare("owner1", runIdA, {
      otherId: runIdB,
      left: "baseline",
      right: "baseline",
      repetition: 0,
    });
    expect(cmpOn.comparable).toBe(false);
    expect(cmpOn.reasons).toEqual(["extensions"]);
    expect((cmpOn as any).policyExperimentDelta).toEqual({
      allowed: true,
      changedDimensions: ["extensions"],
    });

    // 4. PDF report generates cleanly for retry-budget run
    const pdf = await resultsSvc.report("owner1", runIdB);
    expect(pdf.byteLength).toBeGreaterThan(500);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // Direct simulateRegionalExperimentV2 smoke
    const adapted = adaptRegionalScenarioV2(enabledBudget).input;
    const directExp = simulateRegionalExperimentV2(adapted, "baseline", 1);
    expect(directExp.repetitions[0].baseline!.extensions.retryBudgets).toHaveLength(1);
  });

  it("enforces UD-05 warmup carry-over and warmup-value exclusion end-to-end in simulateRegionLabScenarioV2", () => {
    // Start at initialTokens = 0 at t = 0 with warmupSeconds = 3, healthy baselineRps = 20, maxRetryRatio = 0.2.
    // Warmup [0, 3s) deposits 60 * 0.2 = 12 tokens (clamped to burstAllowance = 10) BEFORE warmupMs = 3000ms.
    // Measurement window [3s, 13s) has zero retries -> minTokensObserved MUST equal the carried balance 10 at warmupMs
    // (NOT 0 from t = 0 during warmup!).
    const sc = makeRetryV2Scenario((s) => {
      s.workload.baselineRps = 20;
      s.workload.durationSeconds = 10;
      s.workload.warmupSeconds = 3;
      s.workload.schedule = [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ];
      s.runOptions = { mode: "baseline", seed: 4242, repetitions: 1 };
      s.extensions = {
        retryBudgets: [
          makeBudgetDraft({
            id: "rb_warmup_e2e",
            scope: { kind: "global" },
            maxRetryRatio: 0.2,
            burstAllowance: 10,
            initialTokens: 0,
            minRetriesPerSecond: 0,
            jitterStrategy: "none",
          }),
        ],
      };
    });

    const { snap, wired, res } = wireRun(sc);
    const view = res.repetitions[0].baseline!;
    const rb = view.extensions.retryBudgets[0];

    expect(rb.retriesRequested).toBe(0);
    expect(rb.retriesGranted).toBe(0);
    expect(rb.minTokensObserved).toBeCloseTo(10, 6);
    expect(rb.endTokens).toBeCloseTo(10, 6);
    expect(() => validateRegionResult(snap, wired)).not.toThrow();
  });

  it("R1 regression: worker validateRegionResult bounds retry requests and suppressions by population and per-operation limits across global, region, operation, zero-population, and overlapping-veto scopes", () => {
    // 1. Exact Codex R1 counterexamples on healthy 400-root baseline
    const healthy = makeRetryV2Scenario((s) => {
      s.extensions!.retryBudgets = [
        makeBudgetDraft({
          id: "rb_global",
          scope: { kind: "global" },
          burstAllowance: 20,
          initialTokens: 20,
        }),
      ];
    });
    const { snap: snapHealthy, wired: wiredHealthy, res: resHealthy } = wireRun(healthy);
    expect(resHealthy.repetitions[0].baseline!.summary.offeredRequests).toBe(400);
    expect(resHealthy.repetitions[0].baseline!.summary.failedRequests).toBe(0);
    expect(() => validateRegionResult(snapHealthy, wiredHealthy)).not.toThrow();

    const healthyCorruptions: Array<[string, (rb: RetryBudgetTelemetry) => void]> = [
      [
        "Codex R1 #1: retriesSuppressedByPolicy = 1400 on 400 healthy roots",
        (rb) => {
          rb.retriesSuppressedByPolicy = 1400;
        },
      ],
      [
        "Codex R1 #1 tight: retriesSuppressedByPolicy = 1 on 0-failure run",
        (rb) => {
          rb.retriesSuppressedByPolicy = 1;
        },
      ],
      [
        "Codex R1 #2: retriesRequested = 1e9, retriesSuppressedByDeadline = 1e9 on 400 healthy roots",
        (rb) => {
          rb.retriesRequested = 1_000_000_000;
          rb.retriesSuppressedByDeadline = 1_000_000_000;
        },
      ],
      [
        "Codex R1 #2 tight: retriesRequested = 1, retriesSuppressedByDeadline = 1 on 0-failure run",
        (rb) => {
          rb.retriesRequested = 1;
          rb.retriesSuppressedByDeadline = 1;
        },
      ],
    ];
    for (const [label, corrupt] of healthyCorruptions) {
      const bad = structuredClone(wiredHealthy);
      corrupt(bad.repetitions[0].baseline!.extensions.retryBudgets[0]);
      let threw = false;
      try {
        validateRegionResult(snapHealthy, bad);
      } catch {
        threw = true;
      }
      expect({ label, threw }).toEqual({ label, threw: true });
    }

    // 2. Zero-population active region (eu-west shareBps = 0) with trickle refill
    const zeroPop = makeRetryV2Scenario((s) => {
      s.workload.regionalShares = [
        { region: "us-east", shareBps: 10000 },
        { region: "eu-west", shareBps: 0 },
      ];
      s.extensions!.retryBudgets = [
        makeBudgetDraft({
          id: "rb_eu_zero",
          scope: { kind: "region", region: "eu-west" },
          burstAllowance: 10,
          initialTokens: 2,
          minRetriesPerSecond: 1,
        }),
      ];
    });
    const { snap: snapZero, wired: wiredZero, res: resZero } = wireRun(zeroPop);
    const euPop = resZero.repetitions[0].baseline!.origins["eu-west"];
    const euRb = resZero.repetitions[0].baseline!.extensions.retryBudgets[0];
    expect(euPop.offeredRequests).toBe(0);
    expect(euRb.firstAttempts).toBe(0);
    expect(euRb.endTokens).toBeGreaterThan(2); // trickle still refilled
    expect(() => validateRegionResult(snapZero, wiredZero)).not.toThrow();

    for (const [label, corrupt] of [
      [
        "zero-pop policy suppression > 0",
        (rb: RetryBudgetTelemetry) => {
          rb.retriesSuppressedByPolicy = 1;
        },
      ],
      [
        "zero-pop deadline suppression > 0",
        (rb: RetryBudgetTelemetry) => {
          rb.retriesRequested = 1;
          rb.retriesSuppressedByDeadline = 1;
        },
      ],
    ] as Array<[string, (rb: RetryBudgetTelemetry) => void]>) {
      const bad = structuredClone(wiredZero);
      corrupt(bad.repetitions[0].baseline!.extensions.retryBudgets[0]);
      expect(() => validateRegionResult(snapZero, bad)).toThrow();
    }

    // 3. Non-idempotent operation scope under outage: per-operation maxScopeRetryRequests === 0
    //    AND overlapping enabled budgets (passing global + vetoing read_item) preserving veto-only rule!
    const overlapAndNonIdem = makeRetryV2Scenario((s) => {
      s.workload.baselineRps = 50;
      s.workload.durationSeconds = 10;
      s.workload.warmupSeconds = 1;
      s.outage = {
        id: "r1_outage",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["us_app"],
        startSeconds: 2,
        durationSeconds: 3,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions = { mode: "outage", seed: 818181, repetitions: 1 };
      s.extensions!.retryBudgets = [
        // Passing global budget with ample burst/initial tokens
        makeBudgetDraft({
          id: "rb_g_pass",
          scope: { kind: "global" },
          maxRetryRatio: 1,
          burstAllowance: 500,
          initialTokens: 500,
          minRetriesPerSecond: 10,
          jitterStrategy: "none",
        }),
        // Region scope
        makeBudgetDraft({
          id: "rb_us_reg",
          scope: { kind: "region", region: "us-east" },
          maxRetryRatio: 1,
          burstAllowance: 500,
          initialTokens: 500,
          minRetriesPerSecond: 10,
          jitterStrategy: "equal",
        }),
        // Vetoing operation budget (0 tokens -> vetoes read_item retries while global & region pass!)
        makeBudgetDraft({
          id: "rb_read_veto",
          scope: { kind: "operation", operationId: "read_item" },
          maxRetryRatio: 0,
          burstAllowance: 0,
          initialTokens: 0,
          minRetriesPerSecond: 0,
          jitterStrategy: "full",
        }),
        // Non-idempotent operation budget (write_item: idempotent=false, maxAttempts=1 -> 0 retry requests allowed)
        makeBudgetDraft({
          id: "rb_write_nonidem",
          scope: { kind: "operation", operationId: "write_item" },
          maxRetryRatio: 0.5,
          burstAllowance: 50,
          initialTokens: 50,
          minRetriesPerSecond: 0,
          jitterStrategy: "none",
        }),
      ];
    });

    const { snap: snapOverlap, wired: wiredOverlap, res: resOverlap } = wireRun(overlapAndNonIdem);
    const viewOv = resOverlap.repetitions[0].outage!;
    const byId = (w: any, id: string): RetryBudgetTelemetry =>
      w.repetitions[0].outage.extensions.retryBudgets.find((r: any) => r.budgetId === id);

    const gPass = byId(wiredOverlap, "rb_g_pass");
    const readVeto = byId(wiredOverlap, "rb_read_veto");
    const writeNonIdem = byId(wiredOverlap, "rb_write_nonidem");

    // Verify genuine overlapping-veto scenario: global did NOT increment retriesSuppressedByBudget
    // even though read_item vetoed atomic retries (strict '<' on global's own outcome sum!)
    expect(readVeto.retriesSuppressedByBudget).toBeGreaterThan(0);
    expect(gPass.retriesSuppressedByBudget).toBe(0);
    expect(
      gPass.retriesGranted + gPass.retriesSuppressedByBudget + gPass.retriesSuppressedByDeadline,
    ).toBeLessThan(gPass.retriesRequested);
    expect(writeNonIdem.retriesSuppressedByPolicy).toBeGreaterThan(0);
    expect(writeNonIdem.retriesSuppressedByPolicy).toBe(viewOv.operations["write_item"].failedRequests);
    expect(writeNonIdem.retriesRequested).toBe(0);

    // Legitimate overlapping veto + non-idempotent + drain result MUST pass validation
    expect(() => validateRegionResult(snapOverlap, wiredOverlap)).not.toThrow();

    // Corrupt 1: on non-idempotent write_item, shift 1 failure from policy -> deadline
    // (preserves terminal-failure partition sum, MUST be caught by per-operation maxScopeRetryRequests === 0!)
    const badNonIdem = structuredClone(wiredOverlap);
    const bWrite = byId(badNonIdem, "rb_write_nonidem");
    bWrite.retriesSuppressedByPolicy -= 1;
    bWrite.retriesRequested += 1;
    bWrite.retriesSuppressedByDeadline += 1;
    expect(() => validateRegionResult(snapOverlap, badNonIdem)).toThrow();

    // Corrupt 2: inflate global retriesSuppressedByPolicy beyond failedRequests
    const badGlobalPolicy = structuredClone(wiredOverlap);
    byId(badGlobalPolicy, "rb_g_pass").retriesSuppressedByPolicy += 1;
    expect(() => validateRegionResult(snapOverlap, badGlobalPolicy)).toThrow();

    // Corrupt 3: inflate region retriesRequested + retriesSuppressedByDeadline together
    const badRegionReq = structuredClone(wiredOverlap);
    const bUs = byId(badRegionReq, "rb_us_reg");
    bUs.retriesRequested += 50;
    bUs.retriesSuppressedByDeadline += 50;
    expect(() => validateRegionResult(snapOverlap, badRegionReq)).toThrow();

    // Corrupt 4: non-retryable DEADLINE / CIRCUIT_OPEN lower bound violation
    const badDeadlineLower = structuredClone(wiredOverlap);
    const gBadLower = byId(badDeadlineLower, "rb_g_pass");
    const nonRetryableCount =
      (viewOv.summary.failures.DEADLINE ?? 0) + (viewOv.summary.failures.CIRCUIT_OPEN ?? 0);
    if (nonRetryableCount > 0) {
      gBadLower.retriesSuppressedByPolicy = nonRetryableCount - 1;
      const delta = byId(wiredOverlap, "rb_g_pass").retriesSuppressedByPolicy - gBadLower.retriesSuppressedByPolicy;
      gBadLower.retriesRequested += delta;
      gBadLower.retriesSuppressedByDeadline += delta;
      expect(() => validateRegionResult(snapOverlap, badDeadlineLower)).toThrow();
    } else {
      // Directly inject a synthetic DEADLINE failure in a valid-counter clone to prove lower bound fires
      const deadlineSc = makeRetryV2Scenario((s) => {
        s.workload.operations[0].deadlineMs = 1; // forces DEADLINE on read_item
        s.workload.baselineRps = 20;
        s.extensions!.retryBudgets = [makeBudgetDraft({ id: "rb_dl", scope: { kind: "global" } })];
      });
      const { snap: snapDl, wired: wiredDl, res: resDl } = wireRun(deadlineSc);
      const dlCount = resDl.repetitions[0].baseline!.summary.failures.DEADLINE;
      expect(dlCount).toBeGreaterThan(0);
      expect(() => validateRegionResult(snapDl, wiredDl)).not.toThrow();
      const badDl = structuredClone(wiredDl);
      const dlRb = badDl.repetitions[0].baseline!.extensions.retryBudgets[0];
      // Shift 1 DEADLINE failure from policy into deadline-suppressed request (still <= maxScopeRetryRequests!)
      dlRb.retriesSuppressedByPolicy -= 1;
      dlRb.retriesRequested += 1;
      dlRb.retriesSuppressedByDeadline += 1;
      expect(() => validateRegionResult(snapDl, badDl)).toThrow();
    }
  });
});
