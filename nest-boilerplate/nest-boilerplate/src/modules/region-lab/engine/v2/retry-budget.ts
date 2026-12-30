import { FoundationError } from "@/modules/region-lab/engine/engine";
import { uniform } from "@/modules/region-lab/engine/random";
import {
  RETRY_TOKEN_EPS,
  type RetryBudgetInput,
  type RetryBudgetScope,
} from "@/modules/region-lab/engine/v2/scenario-v2";

export interface RetryBudgetTelemetry {
  budgetId: string;
  scopeKind: "global" | "region" | "operation";
  scopeTarget: string;
  firstAttempts: number;
  retriesRequested: number;
  retriesGranted: number;
  retriesSuppressedByBudget: number;
  retriesSuppressedByDeadline: number;
  retriesSuppressedByPolicy: number;
  amplificationRatio: number;
  minTokensObserved: number;
  endTokens: number;
}

export function retryBudgetScopeTarget(scope: RetryBudgetScope): string {
  if (scope.kind === "global") return "global";
  if (scope.kind === "region") return scope.region;
  return scope.operationId;
}

export function retryBudgetScopeRank(scope: RetryBudgetScope): 1 | 2 | 3 {
  if (scope.kind === "operation") return 3;
  if (scope.kind === "region") return 2;
  return 1;
}

export class RetryBudgetResource {
  readonly budgetId: string;
  readonly scopeKind: "global" | "region" | "operation";
  readonly scopeTarget: string;
  readonly rank: 1 | 2 | 3;
  readonly enabled: boolean;
  readonly config: RetryBudgetInput;

  private readonly warmupMs: number;
  private readonly end: number;

  private tokens: number;
  private lastRefillMs = 0;
  private warmupCaptured = false;
  private endCaptured = false;
  private minTokensObserved: number;
  private endTokens: number;

  private firstAttempts = 0;
  private retriesRequested = 0;
  private retriesGranted = 0;
  private retriesSuppressedByBudget = 0;
  private retriesSuppressedByDeadline = 0;
  private retriesSuppressedByPolicy = 0;

  private finalized = false;

  constructor(config: RetryBudgetInput, warmupMs: number, end: number) {
    this.config = config;
    this.budgetId = config.id;
    this.scopeKind = config.scope.kind;
    this.scopeTarget = retryBudgetScopeTarget(config.scope);
    this.rank = retryBudgetScopeRank(config.scope);
    this.enabled = config.enabled;
    this.warmupMs = warmupMs;
    this.end = end;
    this.tokens = config.initialTokens;
    this.minTokensObserved = config.initialTokens;
    this.endTokens = config.initialTokens;
  }

  private advanceRefillSegment(targetMs: number): void {
    if (targetMs <= this.lastRefillMs) return;
    if (this.config.minRetriesPerSecond > 0) {
      const added =
        ((targetMs - this.lastRefillMs) / 1000) *
        this.config.minRetriesPerSecond;
      this.tokens = Math.min(this.config.burstAllowance, this.tokens + added);
    }
    this.lastRefillMs = targetMs;
  }

  /**
   * UD-05 boundary observation at t = warmupMs (zero timer events).
   * Applies lazy refill up to warmupMs and initializes minTokensObserved
   * from the carried balance, excluding any warmup-only dips.
   */
  observeWarmupStart(): void {
    if (!this.enabled || this.warmupCaptured) return;
    this.advanceRefillSegment(this.warmupMs);
    this.minTokensObserved = this.tokens;
    this.warmupCaptured = true;
  }

  /**
   * UD-05 boundary observation at t = end (zero timer events).
   * Applies lazy refill up to end, freezes exact endTokens, and includes it
   * in minTokensObserved so post-end drain activity is excluded.
   */
  observeEndBoundary(): void {
    if (!this.enabled || this.endCaptured) return;
    if (!this.warmupCaptured) {
      this.observeWarmupStart();
    }
    this.advanceRefillSegment(this.end);
    this.endTokens = this.tokens;
    this.minTokensObserved = Math.min(this.minTokensObserved, this.endTokens);
    this.endCaptured = true;
  }

  lazyRefill(t: number): void {
    if (!this.enabled) return;
    if (!this.warmupCaptured && t >= this.warmupMs) {
      this.observeWarmupStart();
    }
    if (!this.endCaptured && t >= this.end) {
      this.observeEndBoundary();
    }
    this.advanceRefillSegment(t);
  }

  private recordMeasurementBalance(t: number): void {
    if (t >= this.warmupMs && t < this.end) {
      this.minTokensObserved = Math.min(this.minTokensObserved, this.tokens);
    }
  }

  onFirstAttempt(t: number, measured: boolean): void {
    if (!this.enabled) return;
    this.lazyRefill(t);
    this.tokens = Math.min(
      this.config.burstAllowance,
      this.tokens + this.config.maxRetryRatio,
    );
    this.recordMeasurementBalance(t);
    if (measured) this.firstAttempts++;
  }

  hasSufficientTokenAfterRefill(): boolean {
    return this.tokens >= 1 - RETRY_TOKEN_EPS;
  }

  deductRetryToken(t: number, measured: boolean): void {
    if (!this.enabled) return;
    this.lazyRefill(t);
    this.tokens = Math.max(0, this.tokens - 1);
    this.recordMeasurementBalance(t);
    if (measured) this.retriesGranted++;
  }

  recordRetryRequested(measured: boolean): void {
    if (measured) this.retriesRequested++;
  }

  recordSuppressedByBudget(measured: boolean): void {
    if (measured) this.retriesSuppressedByBudget++;
  }

  recordSuppressedByDeadline(measured: boolean): void {
    if (measured) this.retriesSuppressedByDeadline++;
  }

  recordSuppressedByPolicy(measured: boolean): void {
    if (measured) this.retriesSuppressedByPolicy++;
  }

  finalize(): RetryBudgetTelemetry {
    if (!this.finalized) {
      this.finalized = true;
      if (this.enabled) {
        this.observeWarmupStart();
        this.observeEndBoundary();
      }
    }

    const totalAttempts = this.firstAttempts + this.retriesGranted;
    const amplificationRatio =
      this.firstAttempts > 0 ? totalAttempts / this.firstAttempts : 1;

    if (
      this.retriesGranted +
        this.retriesSuppressedByBudget +
        this.retriesSuppressedByDeadline >
        this.retriesRequested ||
      this.minTokensObserved < -1e-12 ||
      this.endTokens < -1e-12 ||
      this.minTokensObserved > this.endTokens + 1e-12 ||
      this.endTokens > this.config.burstAllowance + 1e-9
    ) {
      throw new FoundationError(
        "NUMERICAL_ERROR",
        `Retry budget conservation violated for ${this.budgetId}`,
      );
    }

    return {
      budgetId: this.budgetId,
      scopeKind: this.scopeKind,
      scopeTarget: this.scopeTarget,
      firstAttempts: this.firstAttempts,
      retriesRequested: this.retriesRequested,
      retriesGranted: this.retriesGranted,
      retriesSuppressedByBudget: this.retriesSuppressedByBudget,
      retriesSuppressedByDeadline: this.retriesSuppressedByDeadline,
      retriesSuppressedByPolicy: this.retriesSuppressedByPolicy,
      amplificationRatio,
      minTokensObserved: Math.max(0, this.minTokensObserved),
      endTokens: Math.max(0, this.endTokens),
    };
  }
}

export type RetryDecision =
  | { kind: "no_budget" }
  | { kind: "suppressed_policy" }
  | { kind: "suppressed_deadline" }
  | { kind: "suppressed_budget" }
  | { kind: "granted"; retryAtMs: number };

export class RetryBudgetCoordinator {
  private readonly resources: RetryBudgetResource[];
  private readonly enabledGlobal?: RetryBudgetResource;
  private readonly enabledByRegion = new Map<string, RetryBudgetResource>();
  private readonly enabledByOperation = new Map<string, RetryBudgetResource>();

  constructor(
    configs: readonly RetryBudgetInput[],
    warmupMs: number,
    end: number,
  ) {
    this.resources = configs.map(
      (cfg) => new RetryBudgetResource(cfg, warmupMs, end),
    );
    for (const r of this.resources) {
      if (!r.enabled) continue;
      if (r.config.scope.kind === "global") {
        this.enabledGlobal = r;
      } else if (r.config.scope.kind === "region") {
        this.enabledByRegion.set(r.config.scope.region, r);
      } else {
        this.enabledByOperation.set(r.config.scope.operationId, r);
      }
    }
  }

  /**
   * Returns matching enabled budgets ordered strictly by specificity descending:
   * operation (rank 3) > region (rank 2) > global (rank 1).
   */
  matchingEnabled(
    originRegion: string,
    operationId: string,
  ): RetryBudgetResource[] {
    const out: RetryBudgetResource[] = [];
    const op = this.enabledByOperation.get(operationId);
    if (op) out.push(op);
    const reg = this.enabledByRegion.get(originRegion);
    if (reg) out.push(reg);
    if (this.enabledGlobal) out.push(this.enabledGlobal);
    return out;
  }

  observeWarmupStart(): void {
    for (const r of this.resources) {
      r.observeWarmupStart();
    }
  }

  onFirstAttempt(
    originRegion: string,
    operationId: string,
    nowMs: number,
    measured: boolean,
  ): void {
    const matching = this.matchingEnabled(originRegion, operationId);
    for (const b of matching) {
      b.onFirstAttempt(nowMs, measured);
    }
  }

  onDeadlineExpiry(
    originRegion: string,
    operationId: string,
    measured: boolean,
  ): void {
    const matching = this.matchingEnabled(originRegion, operationId);
    for (const b of matching) {
      b.recordSuppressedByPolicy(measured);
    }
  }

  evaluateRetry(params: {
    originRegion: string;
    operationId: string;
    idempotent: boolean;
    attempt: number;
    maxAttempts: number;
    baseBackoffMs: number;
    maxBackoffMs: number;
    error: string;
    nowMs: number;
    deadlineMs: number;
    measured: boolean;
    seed: number;
    rootKey: string;
  }): RetryDecision {
    const matching = this.matchingEnabled(
      params.originRegion,
      params.operationId,
    );
    if (matching.length === 0) {
      return { kind: "no_budget" };
    }

    // Checks 1 & 2: idempotency, attempt cap, and non-retryable failure policy
    if (
      !params.idempotent ||
      params.attempt >= params.maxAttempts ||
      params.error === "DEADLINE" ||
      params.error === "CIRCUIT_OPEN"
    ) {
      for (const b of matching) {
        b.recordSuppressedByPolicy(params.measured);
      }
      return { kind: "suppressed_policy" };
    }

    for (const b of matching) {
      b.recordRetryRequested(params.measured);
    }

    // Check 3: Deterministic jitter owner = unique highest-specificity matching enabled budget
    const jitterOwner = matching[0];
    const base = Math.min(
      params.maxBackoffMs,
      params.baseBackoffMs * 2 ** (params.attempt - 1),
    );
    let delayMs: number;
    if (jitterOwner.config.jitterStrategy === "none") {
      delayMs = base;
    } else {
      const u = uniform(
        params.seed,
        "v2:retry-jitter",
        params.rootKey,
        params.attempt,
      );
      delayMs =
        jitterOwner.config.jitterStrategy === "equal"
          ? base / 2 + u * (base / 2)
          : u * base;
    }
    const retryAtMs = params.nowMs + delayMs;

    // Check 4: Deadline check strictly BEFORE token consumption
    if (params.nowMs >= params.deadlineMs || retryAtMs >= params.deadlineMs) {
      for (const b of matching) {
        b.recordSuppressedByDeadline(params.measured);
      }
      return { kind: "suppressed_deadline" };
    }

    // Check 5: Atomic all-or-nothing multi-budget lazy refill & token check
    for (const b of matching) {
      b.lazyRefill(params.nowMs);
    }
    const failing = matching.filter((b) => !b.hasSufficientTokenAfterRefill());
    if (failing.length > 0) {
      for (const b of failing) {
        b.recordSuppressedByBudget(params.measured);
      }
      return { kind: "suppressed_budget" };
    }

    for (const b of matching) {
      b.deductRetryToken(params.nowMs, params.measured);
    }
    return { kind: "granted", retryAtMs };
  }

  finalizeAll(): RetryBudgetTelemetry[] {
    return this.resources
      .map((r) => r.finalize())
      .sort((a, b) => (a.budgetId < b.budgetId ? -1 : 1));
  }
}
