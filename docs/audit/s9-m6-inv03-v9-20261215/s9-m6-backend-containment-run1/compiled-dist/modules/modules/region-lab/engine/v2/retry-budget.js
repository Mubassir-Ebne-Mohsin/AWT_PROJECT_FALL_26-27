"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RetryBudgetCoordinator = exports.RetryBudgetResource = void 0;
exports.retryBudgetScopeTarget = retryBudgetScopeTarget;
exports.retryBudgetScopeRank = retryBudgetScopeRank;
const engine_1 = require("../engine");
const random_1 = require("../random");
const scenario_v2_1 = require("./scenario-v2");
function retryBudgetScopeTarget(scope) {
    if (scope.kind === "global")
        return "global";
    if (scope.kind === "region")
        return scope.region;
    return scope.operationId;
}
function retryBudgetScopeRank(scope) {
    if (scope.kind === "operation")
        return 3;
    if (scope.kind === "region")
        return 2;
    return 1;
}
class RetryBudgetResource {
    budgetId;
    scopeKind;
    scopeTarget;
    rank;
    enabled;
    config;
    warmupMs;
    end;
    tokens;
    lastRefillMs = 0;
    warmupCaptured = false;
    endCaptured = false;
    minTokensObserved;
    endTokens;
    firstAttempts = 0;
    retriesRequested = 0;
    retriesGranted = 0;
    retriesSuppressedByBudget = 0;
    retriesSuppressedByDeadline = 0;
    retriesSuppressedByPolicy = 0;
    finalized = false;
    constructor(config, warmupMs, end) {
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
    advanceRefillSegment(targetMs) {
        if (targetMs <= this.lastRefillMs)
            return;
        if (this.config.minRetriesPerSecond > 0) {
            const added = ((targetMs - this.lastRefillMs) / 1000) *
                this.config.minRetriesPerSecond;
            this.tokens = Math.min(this.config.burstAllowance, this.tokens + added);
        }
        this.lastRefillMs = targetMs;
    }
    observeWarmupStart() {
        if (!this.enabled || this.warmupCaptured)
            return;
        this.advanceRefillSegment(this.warmupMs);
        this.minTokensObserved = this.tokens;
        this.warmupCaptured = true;
    }
    observeEndBoundary() {
        if (!this.enabled || this.endCaptured)
            return;
        if (!this.warmupCaptured) {
            this.observeWarmupStart();
        }
        this.advanceRefillSegment(this.end);
        this.endTokens = this.tokens;
        this.minTokensObserved = Math.min(this.minTokensObserved, this.endTokens);
        this.endCaptured = true;
    }
    lazyRefill(t) {
        if (!this.enabled)
            return;
        if (!this.warmupCaptured && t >= this.warmupMs) {
            this.observeWarmupStart();
        }
        if (!this.endCaptured && t >= this.end) {
            this.observeEndBoundary();
        }
        this.advanceRefillSegment(t);
    }
    recordMeasurementBalance(t) {
        if (t >= this.warmupMs && t < this.end) {
            this.minTokensObserved = Math.min(this.minTokensObserved, this.tokens);
        }
    }
    onFirstAttempt(t, measured) {
        if (!this.enabled)
            return;
        this.lazyRefill(t);
        this.tokens = Math.min(this.config.burstAllowance, this.tokens + this.config.maxRetryRatio);
        this.recordMeasurementBalance(t);
        if (measured)
            this.firstAttempts++;
    }
    hasSufficientTokenAfterRefill() {
        return this.tokens >= 1 - scenario_v2_1.RETRY_TOKEN_EPS;
    }
    deductRetryToken(t, measured) {
        if (!this.enabled)
            return;
        this.lazyRefill(t);
        this.tokens = Math.max(0, this.tokens - 1);
        this.recordMeasurementBalance(t);
        if (measured)
            this.retriesGranted++;
    }
    recordRetryRequested(measured) {
        if (measured)
            this.retriesRequested++;
    }
    recordSuppressedByBudget(measured) {
        if (measured)
            this.retriesSuppressedByBudget++;
    }
    recordSuppressedByDeadline(measured) {
        if (measured)
            this.retriesSuppressedByDeadline++;
    }
    recordSuppressedByPolicy(measured) {
        if (measured)
            this.retriesSuppressedByPolicy++;
    }
    finalize() {
        if (!this.finalized) {
            this.finalized = true;
            if (this.enabled) {
                this.observeWarmupStart();
                this.observeEndBoundary();
            }
        }
        const totalAttempts = this.firstAttempts + this.retriesGranted;
        const amplificationRatio = this.firstAttempts > 0 ? totalAttempts / this.firstAttempts : 1;
        if (this.retriesGranted +
            this.retriesSuppressedByBudget +
            this.retriesSuppressedByDeadline >
            this.retriesRequested ||
            this.minTokensObserved < -1e-12 ||
            this.endTokens < -1e-12 ||
            this.minTokensObserved > this.endTokens + 1e-12 ||
            this.endTokens > this.config.burstAllowance + 1e-9) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", `Retry budget conservation violated for ${this.budgetId}`);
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
exports.RetryBudgetResource = RetryBudgetResource;
class RetryBudgetCoordinator {
    resources;
    enabledGlobal;
    enabledByRegion = new Map();
    enabledByOperation = new Map();
    constructor(configs, warmupMs, end) {
        this.resources = configs.map((cfg) => new RetryBudgetResource(cfg, warmupMs, end));
        for (const r of this.resources) {
            if (!r.enabled)
                continue;
            if (r.config.scope.kind === "global") {
                this.enabledGlobal = r;
            }
            else if (r.config.scope.kind === "region") {
                this.enabledByRegion.set(r.config.scope.region, r);
            }
            else {
                this.enabledByOperation.set(r.config.scope.operationId, r);
            }
        }
    }
    matchingEnabled(originRegion, operationId) {
        const out = [];
        const op = this.enabledByOperation.get(operationId);
        if (op)
            out.push(op);
        const reg = this.enabledByRegion.get(originRegion);
        if (reg)
            out.push(reg);
        if (this.enabledGlobal)
            out.push(this.enabledGlobal);
        return out;
    }
    observeWarmupStart() {
        for (const r of this.resources) {
            r.observeWarmupStart();
        }
    }
    onFirstAttempt(originRegion, operationId, nowMs, measured) {
        const matching = this.matchingEnabled(originRegion, operationId);
        for (const b of matching) {
            b.onFirstAttempt(nowMs, measured);
        }
    }
    onDeadlineExpiry(originRegion, operationId, measured) {
        const matching = this.matchingEnabled(originRegion, operationId);
        for (const b of matching) {
            b.recordSuppressedByPolicy(measured);
        }
    }
    evaluateRetry(params) {
        const matching = this.matchingEnabled(params.originRegion, params.operationId);
        if (matching.length === 0) {
            return { kind: "no_budget" };
        }
        if (!params.idempotent ||
            params.attempt >= params.maxAttempts ||
            params.error === "DEADLINE" ||
            params.error === "CIRCUIT_OPEN") {
            for (const b of matching) {
                b.recordSuppressedByPolicy(params.measured);
            }
            return { kind: "suppressed_policy" };
        }
        for (const b of matching) {
            b.recordRetryRequested(params.measured);
        }
        const jitterOwner = matching[0];
        const base = Math.min(params.maxBackoffMs, params.baseBackoffMs * 2 ** (params.attempt - 1));
        let delayMs;
        if (jitterOwner.config.jitterStrategy === "none") {
            delayMs = base;
        }
        else {
            const u = (0, random_1.uniform)(params.seed, "v2:retry-jitter", params.rootKey, params.attempt);
            delayMs =
                jitterOwner.config.jitterStrategy === "equal"
                    ? base / 2 + u * (base / 2)
                    : u * base;
        }
        const retryAtMs = params.nowMs + delayMs;
        if (params.nowMs >= params.deadlineMs || retryAtMs >= params.deadlineMs) {
            for (const b of matching) {
                b.recordSuppressedByDeadline(params.measured);
            }
            return { kind: "suppressed_deadline" };
        }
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
    finalizeAll() {
        return this.resources
            .map((r) => r.finalize())
            .sort((a, b) => (a.budgetId < b.budgetId ? -1 : 1));
    }
}
exports.RetryBudgetCoordinator = RetryBudgetCoordinator;
