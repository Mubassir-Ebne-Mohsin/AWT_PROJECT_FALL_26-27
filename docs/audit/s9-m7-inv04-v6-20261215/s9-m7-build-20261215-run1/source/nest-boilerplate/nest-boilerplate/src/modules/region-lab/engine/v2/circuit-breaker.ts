import { FoundationError } from "@/modules/region-lab/engine/engine";
import {
  M3B_LIMITS,
  type CircuitBreakerInput,
} from "@/modules/region-lab/engine/v2/scenario-v2";

export const BREAKER_STATE_CLOSED = 0 as const;
export const BREAKER_STATE_OPEN = 1 as const;
export const BREAKER_STATE_HALF_OPEN = 2 as const;

export type BreakerStateCode =
  | typeof BREAKER_STATE_CLOSED
  | typeof BREAKER_STATE_OPEN
  | typeof BREAKER_STATE_HALF_OPEN;

export interface CircuitBreakerTelemetry {
  breakerId: string;
  edgeId: string;
  admittedCalls: number;
  rejectedOpenCalls: number;
  probesAdmitted: number;
  probesSucceeded: number;
  probesFailed: number;
  staleEpochCompletions: number;
  transitionsToOpen: number;
  transitionsToHalfOpen: number;
  transitionsToClosed: number;
  timeOpenMs: number;
  timeHalfOpenMs: number;
  timelineTruncated: boolean;
  droppedTimelineEntries: number;
  stateTimeline: [number, BreakerStateCode][];
  timelineOmittedForBudget?: boolean;
}

export interface CircuitBreakerAttemptHandle {
  readonly epoch: number;
  readonly isProbe: boolean;
  complete(error: string | null): void;
  detach(): void;
}

interface WindowSample {
  atMs: number;
  failed: boolean;
}

export class CircuitBreakerResource {
  readonly breakerId: string;
  readonly edgeId: string;
  readonly enabled: boolean;

  private readonly config: CircuitBreakerInput;
  private readonly countedFailures: Set<string>;
  private readonly warmupMs: number;
  private readonly end: number;
  private readonly stop: number;
  private readonly now: () => number;
  private readonly schedule: (
    at: number,
    priority: number,
    run: () => void,
  ) => void;

  private state: BreakerStateCode = BREAKER_STATE_CLOSED;
  private stateEnteredAtMs = 0;
  private currentEpoch = 0;
  private probesDispatchedInEpoch = 0;
  private probesInFlightInEpoch = 0;
  private probesSucceededInEpoch = 0;

  private windowEntries: WindowSample[] = [];
  private windowHead = 0;
  private windowFailures = 0;

  private admittedCalls = 0;
  private rejectedOpenCalls = 0;
  private probesAdmitted = 0;
  private probesSucceeded = 0;
  private probesFailed = 0;
  private staleEpochCompletions = 0;

  private transitionsToOpen = 0;
  private transitionsToHalfOpen = 0;
  private transitionsToClosed = 0;
  private timeOpenMs = 0;
  private timeHalfOpenMs = 0;
  private timelineTruncated = false;
  private droppedTimelineEntries = 0;
  private stateTimeline: [number, BreakerStateCode][] = [];

  private finalized = false;

  constructor(
    config: CircuitBreakerInput,
    warmupMs: number,
    end: number,
    stop: number,
    now: () => number,
    schedule: (at: number, priority: number, run: () => void) => void,
  ) {
    this.config = config;
    this.breakerId = config.id;
    this.edgeId = config.scope.edgeId;
    this.enabled = config.enabled;
    this.countedFailures = new Set(config.countedFailures);
    this.warmupMs = warmupMs;
    this.end = end;
    this.stop = stop;
    this.now = now;
    this.schedule = schedule;
  }

  private clippedDuration(fromMs: number, toMs: number): number {
    return Math.max(
      0,
      Math.min(toMs, this.end) - Math.max(fromMs, this.warmupMs),
    );
  }

  private accumulateCurrentState(untilMs: number): void {
    const delta = this.clippedDuration(this.stateEnteredAtMs, untilMs);
    if (this.state === BREAKER_STATE_OPEN) {
      this.timeOpenMs += delta;
    } else if (this.state === BREAKER_STATE_HALF_OPEN) {
      this.timeHalfOpenMs += delta;
    }
    this.stateEnteredAtMs = untilMs;
  }

  private clearWindow(): void {
    this.windowEntries = [];
    this.windowHead = 0;
    this.windowFailures = 0;
  }

  private transitionTo(nextState: BreakerStateCode, atMs: number): void {
    this.accumulateCurrentState(atMs);
    this.state = nextState;
    this.currentEpoch++;
    this.clearWindow();
    this.probesDispatchedInEpoch = 0;
    this.probesInFlightInEpoch = 0;
    this.probesSucceededInEpoch = 0;

    // UD-05: Carry breaker state and rolling history through warmup, but report
    // transition counters and stateTimeline ONLY for actual transitions within [warmupMs, end).
    if (atMs >= this.warmupMs && atMs < this.end) {
      if (nextState === BREAKER_STATE_OPEN) {
        this.transitionsToOpen++;
      } else if (nextState === BREAKER_STATE_HALF_OPEN) {
        this.transitionsToHalfOpen++;
      } else {
        this.transitionsToClosed++;
      }

      if (this.stateTimeline.length < M3B_LIMITS.maxTimelineEntries) {
        this.stateTimeline.push([Math.floor(atMs), nextState]);
      } else {
        this.timelineTruncated = true;
        this.droppedTimelineEntries++;
      }
    }

    if (nextState === BREAKER_STATE_OPEN) {
      const expectedEpoch = this.currentEpoch;
      const halfOpenAt = atMs + this.config.openDurationMs;
      if (halfOpenAt <= this.stop) {
        this.schedule(halfOpenAt, 2, () => {
          this.onHalfOpenTimer(expectedEpoch);
        });
      }
    }
  }

  private onHalfOpenTimer(expectedEpoch: number): void {
    if (
      this.state !== BREAKER_STATE_OPEN ||
      this.currentEpoch !== expectedEpoch
    ) {
      return;
    }
    this.transitionTo(BREAKER_STATE_HALF_OPEN, this.now());
  }

  admit(measured: boolean): CircuitBreakerAttemptHandle | null {
    if (!this.enabled) {
      return {
        epoch: 0,
        isProbe: false,
        complete: () => undefined,
        detach: () => undefined,
      };
    }

    if (this.state === BREAKER_STATE_OPEN) {
      if (measured) this.rejectedOpenCalls++;
      return null;
    }

    let isProbe = false;
    if (this.state === BREAKER_STATE_HALF_OPEN) {
      if (this.probesDispatchedInEpoch >= this.config.halfOpenMaxProbes) {
        if (measured) this.rejectedOpenCalls++;
        return null;
      }
      this.probesDispatchedInEpoch++;
      this.probesInFlightInEpoch++;
      isProbe = true;
      if (measured) {
        this.admittedCalls++;
        this.probesAdmitted++;
      }
    } else if (measured) {
      this.admittedCalls++;
    }

    const epoch = this.currentEpoch;
    let settled = false;
    return {
      epoch,
      isProbe,
      complete: (error: string | null) => {
        if (settled) return;
        settled = true;
        this.recordCompletion(epoch, isProbe, measured, error);
      },
      detach: () => {
        if (settled) return;
        settled = true;
        this.cancelBeforeForward(epoch, isProbe);
      },
    };
  }

  /**
   * Deterministic pre-forward cancellation policy (R1):
   * When an admitted attempt is abandoned before reaching downstream (e.g., a fanout
   * sibling fails before forward transit finishes), release an unused HALF_OPEN probe
   * reservation for the active epoch without fabricating a probe success or failure.
   * Stale-epoch cancellations are strict no-ops.
   */
  private cancelBeforeForward(epoch: number, isProbe: boolean): void {
    if (epoch !== this.currentEpoch) {
      return;
    }
    if (this.state === BREAKER_STATE_HALF_OPEN && isProbe) {
      this.probesDispatchedInEpoch = Math.max(
        0,
        this.probesDispatchedInEpoch - 1,
      );
      this.probesInFlightInEpoch = Math.max(0, this.probesInFlightInEpoch - 1);
    }
  }

  private recordCompletion(
    epoch: number,
    isProbe: boolean,
    measured: boolean,
    error: string | null,
  ): void {
    const t = this.now();
    if (epoch !== this.currentEpoch) {
      if (measured) this.staleEpochCompletions++;
      return;
    }

    const isFailure = error !== null && this.countedFailures.has(error);

    if (this.state === BREAKER_STATE_CLOSED) {
      this.windowEntries.push({ atMs: t, failed: isFailure });
      if (isFailure) this.windowFailures++;

      const cutoff = t - this.config.windowMs;
      while (
        this.windowHead < this.windowEntries.length &&
        this.windowEntries[this.windowHead].atMs < cutoff
      ) {
        if (this.windowEntries[this.windowHead].failed) {
          this.windowFailures--;
        }
        this.windowHead++;
      }
      if (
        this.windowHead >= 256 &&
        this.windowHead * 2 >= this.windowEntries.length
      ) {
        this.windowEntries = this.windowEntries.slice(this.windowHead);
        this.windowHead = 0;
      }

      const sampleCount = this.windowEntries.length - this.windowHead;
      if (
        sampleCount >= this.config.minimumSamples &&
        this.windowFailures / sampleCount >= this.config.failureRateThreshold
      ) {
        this.transitionTo(BREAKER_STATE_OPEN, t);
      }
      return;
    }

    if (this.state === BREAKER_STATE_HALF_OPEN && isProbe) {
      this.probesInFlightInEpoch = Math.max(0, this.probesInFlightInEpoch - 1);
      if (isFailure) {
        if (measured) this.probesFailed++;
        this.transitionTo(BREAKER_STATE_OPEN, t);
      } else if (error === null) {
        if (measured) this.probesSucceeded++;
        this.probesSucceededInEpoch++;
        if (
          this.probesSucceededInEpoch >= this.config.halfOpenSuccessesToClose
        ) {
          this.transitionTo(BREAKER_STATE_CLOSED, t);
        }
      } else {
        // Executed downstream probe returned an uncounted non-null error:
        // do not fabricate probe success or failure, and bound-reopen if the
        // remaining per-cycle probe budget can no longer reach halfOpenSuccessesToClose.
        const maxReachableSuccesses =
          this.probesSucceededInEpoch +
          this.probesInFlightInEpoch +
          (this.config.halfOpenMaxProbes - this.probesDispatchedInEpoch);
        if (maxReachableSuccesses < this.config.halfOpenSuccessesToClose) {
          this.transitionTo(BREAKER_STATE_OPEN, t);
        }
      }
    }
  }

  finalize(stopMs: number): CircuitBreakerTelemetry {
    if (!this.finalized) {
      this.finalized = true;
      if (this.enabled) {
        this.accumulateCurrentState(stopMs);
      }
    }

    const totalTransitions =
      this.transitionsToOpen +
      this.transitionsToHalfOpen +
      this.transitionsToClosed;
    const durationMs = this.end - this.warmupMs;
    if (
      totalTransitions !==
        this.stateTimeline.length + this.droppedTimelineEntries ||
      this.probesAdmitted > this.admittedCalls ||
      this.probesSucceeded + this.probesFailed > this.probesAdmitted ||
      this.staleEpochCompletions > this.admittedCalls ||
      this.timeOpenMs < 0 ||
      this.timeHalfOpenMs < 0 ||
      this.timeOpenMs + this.timeHalfOpenMs > durationMs + 1e-9
    ) {
      throw new FoundationError(
        "NUMERICAL_ERROR",
        `Circuit breaker conservation violated for ${this.breakerId}`,
      );
    }

    return {
      breakerId: this.breakerId,
      edgeId: this.edgeId,
      admittedCalls: this.admittedCalls,
      rejectedOpenCalls: this.rejectedOpenCalls,
      probesAdmitted: this.probesAdmitted,
      probesSucceeded: this.probesSucceeded,
      probesFailed: this.probesFailed,
      staleEpochCompletions: this.staleEpochCompletions,
      transitionsToOpen: this.transitionsToOpen,
      transitionsToHalfOpen: this.transitionsToHalfOpen,
      transitionsToClosed: this.transitionsToClosed,
      timeOpenMs: this.timeOpenMs,
      timeHalfOpenMs: this.timeHalfOpenMs,
      timelineTruncated: this.timelineTruncated,
      droppedTimelineEntries: this.droppedTimelineEntries,
      stateTimeline: this.stateTimeline.map(([at, code]) => [at, code]),
    };
  }
}
