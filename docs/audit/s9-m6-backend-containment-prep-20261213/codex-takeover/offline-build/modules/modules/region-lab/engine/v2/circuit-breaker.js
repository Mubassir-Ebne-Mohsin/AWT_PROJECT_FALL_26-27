"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CircuitBreakerResource = exports.BREAKER_STATE_HALF_OPEN = exports.BREAKER_STATE_OPEN = exports.BREAKER_STATE_CLOSED = void 0;
const engine_1 = require("../engine");
const scenario_v2_1 = require("./scenario-v2");
exports.BREAKER_STATE_CLOSED = 0;
exports.BREAKER_STATE_OPEN = 1;
exports.BREAKER_STATE_HALF_OPEN = 2;
class CircuitBreakerResource {
    breakerId;
    edgeId;
    enabled;
    config;
    countedFailures;
    warmupMs;
    end;
    stop;
    now;
    schedule;
    state = exports.BREAKER_STATE_CLOSED;
    stateEnteredAtMs = 0;
    currentEpoch = 0;
    probesDispatchedInEpoch = 0;
    probesInFlightInEpoch = 0;
    probesSucceededInEpoch = 0;
    windowEntries = [];
    windowHead = 0;
    windowFailures = 0;
    admittedCalls = 0;
    rejectedOpenCalls = 0;
    probesAdmitted = 0;
    probesSucceeded = 0;
    probesFailed = 0;
    staleEpochCompletions = 0;
    transitionsToOpen = 0;
    transitionsToHalfOpen = 0;
    transitionsToClosed = 0;
    timeOpenMs = 0;
    timeHalfOpenMs = 0;
    timelineTruncated = false;
    droppedTimelineEntries = 0;
    stateTimeline = [];
    finalized = false;
    constructor(config, warmupMs, end, stop, now, schedule) {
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
    clippedDuration(fromMs, toMs) {
        return Math.max(0, Math.min(toMs, this.end) - Math.max(fromMs, this.warmupMs));
    }
    accumulateCurrentState(untilMs) {
        const delta = this.clippedDuration(this.stateEnteredAtMs, untilMs);
        if (this.state === exports.BREAKER_STATE_OPEN) {
            this.timeOpenMs += delta;
        }
        else if (this.state === exports.BREAKER_STATE_HALF_OPEN) {
            this.timeHalfOpenMs += delta;
        }
        this.stateEnteredAtMs = untilMs;
    }
    clearWindow() {
        this.windowEntries = [];
        this.windowHead = 0;
        this.windowFailures = 0;
    }
    transitionTo(nextState, atMs) {
        this.accumulateCurrentState(atMs);
        this.state = nextState;
        this.currentEpoch++;
        this.clearWindow();
        this.probesDispatchedInEpoch = 0;
        this.probesInFlightInEpoch = 0;
        this.probesSucceededInEpoch = 0;
        if (atMs >= this.warmupMs && atMs < this.end) {
            if (nextState === exports.BREAKER_STATE_OPEN) {
                this.transitionsToOpen++;
            }
            else if (nextState === exports.BREAKER_STATE_HALF_OPEN) {
                this.transitionsToHalfOpen++;
            }
            else {
                this.transitionsToClosed++;
            }
            if (this.stateTimeline.length < scenario_v2_1.M3B_LIMITS.maxTimelineEntries) {
                this.stateTimeline.push([Math.floor(atMs), nextState]);
            }
            else {
                this.timelineTruncated = true;
                this.droppedTimelineEntries++;
            }
        }
        if (nextState === exports.BREAKER_STATE_OPEN) {
            const expectedEpoch = this.currentEpoch;
            const halfOpenAt = atMs + this.config.openDurationMs;
            if (halfOpenAt <= this.stop) {
                this.schedule(halfOpenAt, 2, () => {
                    this.onHalfOpenTimer(expectedEpoch);
                });
            }
        }
    }
    onHalfOpenTimer(expectedEpoch) {
        if (this.state !== exports.BREAKER_STATE_OPEN ||
            this.currentEpoch !== expectedEpoch) {
            return;
        }
        this.transitionTo(exports.BREAKER_STATE_HALF_OPEN, this.now());
    }
    admit(measured) {
        if (!this.enabled) {
            return {
                epoch: 0,
                isProbe: false,
                complete: () => undefined,
                detach: () => undefined,
            };
        }
        if (this.state === exports.BREAKER_STATE_OPEN) {
            if (measured)
                this.rejectedOpenCalls++;
            return null;
        }
        let isProbe = false;
        if (this.state === exports.BREAKER_STATE_HALF_OPEN) {
            if (this.probesDispatchedInEpoch >= this.config.halfOpenMaxProbes) {
                if (measured)
                    this.rejectedOpenCalls++;
                return null;
            }
            this.probesDispatchedInEpoch++;
            this.probesInFlightInEpoch++;
            isProbe = true;
            if (measured) {
                this.admittedCalls++;
                this.probesAdmitted++;
            }
        }
        else if (measured) {
            this.admittedCalls++;
        }
        const epoch = this.currentEpoch;
        let settled = false;
        return {
            epoch,
            isProbe,
            complete: (error) => {
                if (settled)
                    return;
                settled = true;
                this.recordCompletion(epoch, isProbe, measured, error);
            },
            detach: () => {
                if (settled)
                    return;
                settled = true;
                this.cancelBeforeForward(epoch, isProbe);
            },
        };
    }
    cancelBeforeForward(epoch, isProbe) {
        if (epoch !== this.currentEpoch) {
            return;
        }
        if (this.state === exports.BREAKER_STATE_HALF_OPEN && isProbe) {
            this.probesDispatchedInEpoch = Math.max(0, this.probesDispatchedInEpoch - 1);
            this.probesInFlightInEpoch = Math.max(0, this.probesInFlightInEpoch - 1);
        }
    }
    recordCompletion(epoch, isProbe, measured, error) {
        const t = this.now();
        if (epoch !== this.currentEpoch) {
            if (measured)
                this.staleEpochCompletions++;
            return;
        }
        const isFailure = error !== null && this.countedFailures.has(error);
        if (this.state === exports.BREAKER_STATE_CLOSED) {
            this.windowEntries.push({ atMs: t, failed: isFailure });
            if (isFailure)
                this.windowFailures++;
            const cutoff = t - this.config.windowMs;
            while (this.windowHead < this.windowEntries.length &&
                this.windowEntries[this.windowHead].atMs < cutoff) {
                if (this.windowEntries[this.windowHead].failed) {
                    this.windowFailures--;
                }
                this.windowHead++;
            }
            if (this.windowHead >= 256 &&
                this.windowHead * 2 >= this.windowEntries.length) {
                this.windowEntries = this.windowEntries.slice(this.windowHead);
                this.windowHead = 0;
            }
            const sampleCount = this.windowEntries.length - this.windowHead;
            if (sampleCount >= this.config.minimumSamples &&
                this.windowFailures / sampleCount >= this.config.failureRateThreshold) {
                this.transitionTo(exports.BREAKER_STATE_OPEN, t);
            }
            return;
        }
        if (this.state === exports.BREAKER_STATE_HALF_OPEN && isProbe) {
            this.probesInFlightInEpoch = Math.max(0, this.probesInFlightInEpoch - 1);
            if (isFailure) {
                if (measured)
                    this.probesFailed++;
                this.transitionTo(exports.BREAKER_STATE_OPEN, t);
            }
            else if (error === null) {
                if (measured)
                    this.probesSucceeded++;
                this.probesSucceededInEpoch++;
                if (this.probesSucceededInEpoch >= this.config.halfOpenSuccessesToClose) {
                    this.transitionTo(exports.BREAKER_STATE_CLOSED, t);
                }
            }
            else {
                const maxReachableSuccesses = this.probesSucceededInEpoch +
                    this.probesInFlightInEpoch +
                    (this.config.halfOpenMaxProbes - this.probesDispatchedInEpoch);
                if (maxReachableSuccesses < this.config.halfOpenSuccessesToClose) {
                    this.transitionTo(exports.BREAKER_STATE_OPEN, t);
                }
            }
        }
    }
    finalize(stopMs) {
        if (!this.finalized) {
            this.finalized = true;
            if (this.enabled) {
                this.accumulateCurrentState(stopMs);
            }
        }
        const totalTransitions = this.transitionsToOpen +
            this.transitionsToHalfOpen +
            this.transitionsToClosed;
        const durationMs = this.end - this.warmupMs;
        if (totalTransitions !==
            this.stateTimeline.length + this.droppedTimelineEntries ||
            this.probesAdmitted > this.admittedCalls ||
            this.probesSucceeded + this.probesFailed > this.probesAdmitted ||
            this.staleEpochCompletions > this.admittedCalls ||
            this.timeOpenMs < 0 ||
            this.timeHalfOpenMs < 0 ||
            this.timeOpenMs + this.timeHalfOpenMs > durationMs + 1e-9) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", `Circuit breaker conservation violated for ${this.breakerId}`);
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
exports.CircuitBreakerResource = CircuitBreakerResource;
