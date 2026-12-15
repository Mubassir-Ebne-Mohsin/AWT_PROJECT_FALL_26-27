import { FoundationError } from "@/modules/region-lab/engine/engine";
import { sample } from "@/modules/region-lab/engine/random";
import type { ConnectionPoolProperties } from "@/modules/region-lab/engine/v2/scenario-v2";

export type PoolFailureReason = "POOL_QUEUE_FULL" | "POOL_TIMEOUT" | "DEADLINE";

export interface PoolConnection {
  connId: number;
  idleGen: number;
}

export interface PoolLease {
  readonly poolId: string;
  readonly conn: PoolConnection;
  readonly acquiredAtMs: number;
  readonly measured: boolean;
  released: boolean;
  release: () => void;
}

export interface PoolWaiterHandle {
  readonly waiterId: number;
  readonly poolId: string;
  readonly arrivedMs: number;
  readonly expiresAtMs: number;
  readonly measured: boolean;
  resolved: boolean;
  cancelOnRootDeadline: () => void;
}

export interface PoolWaitSummary {
  meanMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  maxMs: number | null;
}

export interface PoolLeaseDurationSummary {
  meanMs: number | null;
  p95Ms: number | null;
}

export interface PoolStateSnapshot {
  ready: number;
  inUse: number;
  connecting: number;
  waiting: number;
}

export interface PoolPostDrainSnapshot extends PoolStateSnapshot {
  unfinishedLeasesAtStop: number;
  unfinishedSetupsAtStop: number;
}

export interface ConnectionPoolTelemetry {
  poolId: string;
  targetDbNodeId: string;
  calls: number;
  acquiredImmediate: number;
  acquiredAfterWait: number;
  acquireTimeouts: number;
  queueRejections: number;
  cancelledWhileWaiting: number;
  setupsStarted: number;
  setupsCompleted: number;
  evictions: number;
  peakInUse: number;
  peakConnecting: number;
  peakWaiting: number;
  occupancyRatio: number;
  acquireWaitMs: PoolWaitSummary;
  leaseDurationMs: PoolLeaseDurationSummary;
  endState: PoolStateSnapshot;
  postDrainState: PoolPostDrainSnapshot;
}

interface InternalWaiter {
  waiterId: number;
  arrivedMs: number;
  expiresAtMs: number;
  measured: boolean;
  resolved: boolean;
  onGrant: (lease: PoolLease) => void;
  onFail: (reason: PoolFailureReason) => void;
}

function quantile(sorted: readonly number[], p: number): number {
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

export interface ConnectionPoolFaultHooks {
  skipWaiterAdmissionBeforeSetup?: boolean;
  skipZeroQueueReject?: boolean;
  allowDoubleRelease?: boolean;
  skipIdleEvictGenCheck?: boolean;
}

/**
 * Exact §4.1 R2 Connection-Pool Resource state machine.
 *
 * Simultaneous-event priority contract (§5):
 * - Priority 0: POOL_ACQUIRE_TIMEOUT, root expire(ctx)
 * - Priority 1: POOL_CONN_SETUP_COMPLETE, POOL_LEASE_RELEASE (synchronous on DB return)
 * - Priority 2: POOL_IDLE_EVICT, measurement open / end snapshot
 */
export class ConnectionPoolResource {
  private readyList: PoolConnection[] = [];
  private inUseCount = 0;
  private connectingCount = 0;
  private waitingQueue: InternalWaiter[] = [];
  private activeLeases = new Set<PoolLease>();

  private connSeq = 0;
  private setupSeq = 0;
  private waiterSeq = 0;

  // All-time conservation counters (across warmup + measurement + drain)
  private allCalls = 0;
  private allAcquiredImmediate = 0;
  private allAcquiredAfterWait = 0;
  private allAcquireTimeouts = 0;
  private allQueueRejections = 0;
  private allCancelledWhileWaiting = 0;

  // Lifetime connection-lifecycle counters (Conservation Law 2)
  private setupsStarted = 0;
  private setupsCompleted = 0;
  private evictions = 0;

  // Measurement-window [warmupMs, end) reported counters (UD-05)
  private measuredCalls = 0;
  private measuredAcquiredImmediate = 0;
  private measuredAcquiredAfterWait = 0;
  private measuredAcquireTimeouts = 0;
  private measuredQueueRejections = 0;
  private measuredCancelledWhileWaiting = 0;

  private peakInUse = 0;
  private peakConnecting = 0;
  private peakWaiting = 0;
  private busyLeaseMs = 0;
  private acquireWaitSamples: number[] = [];
  private leaseDurationSamples: number[] = [];
  private endSnapshot: PoolStateSnapshot | null = null;

  constructor(
    readonly poolId: string,
    readonly targetDbNodeId: string,
    readonly props: ConnectionPoolProperties,
    private readonly seed: number,
    private readonly warmupMs: number,
    private readonly durationMs: number,
    private readonly endMs: number,
    private readonly now: () => number,
    private readonly schedule: (at: number, priority: number, run: () => void) => void,
    private readonly trackBackground: (delta: number) => void,
    private readonly fault?: ConnectionPoolFaultHooks,
    private readonly recordObservation?: (delta: number) => void,
  ) {
    // Initialize pre-warmed idle connections at t = 0
    for (let i = 0; i < props.initialReadyConnections; i++) {
      const conn: PoolConnection = { connId: ++this.connSeq, idleGen: 0 };
      this.readyList.push(conn);
      this.armIdleEvictionIfEligible(conn, 0);
    }
    this.assertConservation();
  }

  private measuring(): boolean {
    const t = this.now();
    return t >= this.warmupMs && t < this.endMs;
  }

  private clipped(a: number, b: number): number {
    return Math.max(0, Math.min(b, this.endMs) - Math.max(a, this.warmupMs));
  }

  private liveWaitingCount(): number {
    let count = 0;
    for (const w of this.waitingQueue) {
      if (!w.resolved) count++;
    }
    return count;
  }

  private compactWaitingHead(): void {
    while (this.waitingQueue.length > 0 && this.waitingQueue[0].resolved) {
      this.waitingQueue.shift();
    }
  }

  private popFirstLiveWaiter(): InternalWaiter | null {
    while (this.waitingQueue.length > 0) {
      const w = this.waitingQueue.shift()!;
      if (!w.resolved) return w;
    }
    return null;
  }

  recordPeaks(): void {
    if (!this.measuring()) return;
    this.peakInUse = Math.max(this.peakInUse, this.inUseCount);
    this.peakConnecting = Math.max(this.peakConnecting, this.connectingCount);
    this.peakWaiting = Math.max(this.peakWaiting, this.liveWaitingCount());
  }

  captureEndState(): void {
    if (this.endSnapshot !== null) return;
    this.compactWaitingHead();
    this.endSnapshot = {
      ready: this.readyList.length,
      inUse: this.inUseCount,
      connecting: this.connectingCount,
      waiting: this.liveWaitingCount(),
    };
  }

  private armIdleEvictionIfEligible(conn: PoolConnection, atMs: number): void {
    const idleMs = this.props.idleEvictionMs;
    if (idleMs === null) return;
    const evictAt = atMs + idleMs;
    if (evictAt >= this.endMs) return;
    const expectedGen = ++conn.idleGen;
    this.schedule(evictAt, 2, () => {
      const idx = this.readyList.indexOf(conn);
      if (idx < 0) return;
      if (!this.fault?.skipIdleEvictGenCheck && conn.idleGen !== expectedGen) {
        return;
      }
      this.readyList.splice(idx, 1);
      this.evictions++;
      this.assertConservation();
    });
  }

  private createLease(
    conn: PoolConnection,
    acquiredAtMs: number,
    measured: boolean,
  ): PoolLease {
    const lease: PoolLease = {
      poolId: this.poolId,
      conn,
      acquiredAtMs,
      measured,
      released: false,
      release: () => this.releaseLease(lease),
    };
    this.activeLeases.add(lease);
    return lease;
  }

  private maybeStartSetup(atMs: number): void {
    const liveWaiters = this.liveWaitingCount();
    if (
      this.inUseCount + this.connectingCount < this.props.maxConnections &&
      this.connectingCount < liveWaiters
    ) {
      this.connectingCount++;
      this.setupsStarted++;
      this.trackBackground(1);
      const setupId = ++this.setupSeq;
      const setupMs = sample(
        this.props.connectionSetupTime,
        this.seed,
        "v2:pool-setup",
        this.poolId,
        setupId,
      );
      this.recordPeaks();
      this.assertConservation();
      this.schedule(atMs + setupMs, 1, () => this.completeSetup());
    }
  }

  private completeSetup(): void {
    const t = this.now();
    this.connectingCount--;
    this.setupsCompleted++;
    this.trackBackground(-1);
    const conn: PoolConnection = { connId: ++this.connSeq, idleGen: 0 };

    const nextWaiter = this.popFirstLiveWaiter();
    if (nextWaiter) {
      nextWaiter.resolved = true;
      this.inUseCount++;
      this.allAcquiredAfterWait++;
      if (nextWaiter.measured) {
        this.measuredAcquiredAfterWait++;
        this.recordObservation?.(1);
        this.acquireWaitSamples.push(t - nextWaiter.arrivedMs);
      }
      const lease = this.createLease(conn, t, nextWaiter.measured);
      this.recordPeaks();
      this.assertConservation();
      nextWaiter.onGrant(lease);
    } else {
      this.readyList.push(conn);
      this.armIdleEvictionIfEligible(conn, t);
      this.recordPeaks();
      this.assertConservation();
    }
  }

  private releaseLease(lease: PoolLease): void {
    if (lease.released && !this.fault?.allowDoubleRelease) {
      throw new FoundationError(
        "NUMERICAL_ERROR",
        `Duplicate pool lease release on ${this.poolId}`,
      );
    }
    const t = this.now();
    lease.released = true;
    this.activeLeases.delete(lease);
    this.inUseCount--;
    this.busyLeaseMs += this.clipped(lease.acquiredAtMs, t);
    if (lease.measured) {
      this.recordObservation?.(1);
      this.leaseDurationSamples.push(t - lease.acquiredAtMs);
    }

    const nextWaiter = this.popFirstLiveWaiter();
    if (nextWaiter) {
      nextWaiter.resolved = true;
      this.inUseCount++;
      this.allAcquiredAfterWait++;
      if (nextWaiter.measured) {
        this.measuredAcquiredAfterWait++;
        this.recordObservation?.(1);
        this.acquireWaitSamples.push(t - nextWaiter.arrivedMs);
      }
      const nextLease = this.createLease(lease.conn, t, nextWaiter.measured);
      this.recordPeaks();
      this.assertConservation();
      nextWaiter.onGrant(nextLease);
    } else {
      this.readyList.push(lease.conn);
      this.armIdleEvictionIfEligible(lease.conn, t);
      this.recordPeaks();
      this.assertConservation();
    }
  }

  /**
   * Enters the pool for one synchronous DB-bound call.
   * Returns a waiter handle if queued, or null if immediately granted or rejected.
   */
  acquire(params: {
    ctxDeadlineMs: number;
    measured: boolean;
    onGrant: (lease: PoolLease) => void;
    onFail: (reason: PoolFailureReason) => void;
  }): PoolWaiterHandle | null {
    const t = this.now();
    this.allCalls++;
    if (params.measured) this.measuredCalls++;

    // Case 1: Immediate Ready Lease (succeeds even when maxWaitingRequests === 0)
    if (this.readyList.length > 0) {
      const conn = this.readyList.shift()!;
      conn.idleGen++; // Invalidate any pending POOL_IDLE_EVICT timer
      this.inUseCount++;
      this.allAcquiredImmediate++;
      if (params.measured) {
        this.measuredAcquiredImmediate++;
        this.recordObservation?.(1);
        this.acquireWaitSamples.push(0);
      }
      const lease = this.createLease(conn, t, params.measured);
      this.recordPeaks();
      this.assertConservation();
      params.onGrant(lease);
      return null;
    }

    // Deliberate fault injection path for mutation testing ONLY
    if (
      this.fault?.skipWaiterAdmissionBeforeSetup &&
      this.inUseCount + this.connectingCount < this.props.maxConnections
    ) {
      const w: InternalWaiter = {
        waiterId: ++this.waiterSeq,
        arrivedMs: t,
        expiresAtMs: Math.min(t + this.props.acquireTimeoutMs, params.ctxDeadlineMs),
        measured: params.measured,
        resolved: false,
        onGrant: params.onGrant,
        onFail: params.onFail,
      };
      this.waitingQueue.push(w);
      this.maybeStartSetup(t);
      return null;
    }

    // Case 2a: Waiter admission FIRST — queue full or zero-queue fail-fast
    const currentWaiting = this.liveWaitingCount();
    if (
      !this.fault?.skipZeroQueueReject &&
      currentWaiting >= this.props.maxWaitingRequests
    ) {
      this.allQueueRejections++;
      if (params.measured) this.measuredQueueRejections++;
      this.recordPeaks();
      this.assertConservation();
      params.onFail("POOL_QUEUE_FULL");
      return null;
    }

    // Case 2b: Admitted to FIFO wait queue
    const poolExpiry = t + this.props.acquireTimeoutMs;
    const expiresAtMs = Math.min(poolExpiry, params.ctxDeadlineMs);
    const waiter: InternalWaiter = {
      waiterId: ++this.waiterSeq,
      arrivedMs: t,
      expiresAtMs,
      measured: params.measured,
      resolved: false,
      onGrant: params.onGrant,
      onFail: params.onFail,
    };
    this.waitingQueue.push(waiter);
    this.recordPeaks();

    // Unconditionally bind ONE priority-0 expiry mechanism:
    // If t + acquireTimeoutMs < ctx.deadline -> POOL_ACQUIRE_TIMEOUT owns expiry;
    // Else (ctx.deadline <= t + acquireTimeoutMs) -> root expire(ctx) owns expiry (DEADLINE wins ties).
    if (poolExpiry < params.ctxDeadlineMs) {
      this.schedule(poolExpiry, 0, () => {
        if (waiter.resolved) return;
        waiter.resolved = true;
        const idx = this.waitingQueue.indexOf(waiter);
        if (idx >= 0) this.waitingQueue.splice(idx, 1);
        this.allAcquireTimeouts++;
        if (waiter.measured) this.measuredAcquireTimeouts++;
        this.recordPeaks();
        this.assertConservation();
        waiter.onFail("POOL_TIMEOUT");
      });
    }

    // Now trigger bounded connection setup if permitted
    this.maybeStartSetup(t);
    this.assertConservation();

    return {
      waiterId: waiter.waiterId,
      poolId: this.poolId,
      arrivedMs: waiter.arrivedMs,
      expiresAtMs: waiter.expiresAtMs,
      measured: waiter.measured,
      get resolved() {
        return waiter.resolved;
      },
      set resolved(v: boolean) {
        waiter.resolved = v;
      },
      cancelOnRootDeadline: () => {
        if (waiter.resolved) return;
        waiter.resolved = true;
        const idx = this.waitingQueue.indexOf(waiter);
        if (idx >= 0) this.waitingQueue.splice(idx, 1);
        this.allCancelledWhileWaiting++;
        if (waiter.measured) this.measuredCancelledWhileWaiting++;
        this.recordPeaks();
        this.assertConservation();
        waiter.onFail("DEADLINE");
      },
    };
  }

  assertConservation(): void {
    const totalConn =
      this.readyList.length + this.inUseCount + this.connectingCount;
    if (
      this.readyList.length < 0 ||
      this.inUseCount < 0 ||
      this.connectingCount < 0 ||
      totalConn > this.props.maxConnections
    ) {
      throw new FoundationError(
        "NUMERICAL_ERROR",
        `Pool ${this.poolId} connection bound violated (${totalConn} > ${this.props.maxConnections})`,
      );
    }
    const expectedConn =
      this.props.initialReadyConnections + this.setupsStarted - this.evictions;
    if (totalConn !== expectedConn) {
      throw new FoundationError(
        "NUMERICAL_ERROR",
        `Pool ${this.poolId} connection conservation violated (${totalConn} !== ${expectedConn})`,
      );
    }
    if (this.setupsStarted !== this.setupsCompleted + this.connectingCount) {
      throw new FoundationError(
        "NUMERICAL_ERROR",
        `Pool ${this.poolId} setup conservation violated`,
      );
    }
    const liveWait = this.liveWaitingCount();
    const resolvedAll =
      this.allAcquiredImmediate +
      this.allAcquiredAfterWait +
      this.allAcquireTimeouts +
      this.allQueueRejections +
      this.allCancelledWhileWaiting +
      liveWait;
    if (this.allCalls !== resolvedAll) {
      throw new FoundationError(
        "NUMERICAL_ERROR",
        `Pool ${this.poolId} call conservation violated (${this.allCalls} !== ${resolvedAll})`,
      );
    }
  }

  finalize(stopMs: number): ConnectionPoolTelemetry {
    if (this.endSnapshot === null) {
      this.captureEndState();
    }
    // Account for any still-active leases over [acquiredAtMs, stopMs] clipped to [warmupMs, endMs]
    for (const lease of this.activeLeases) {
      this.busyLeaseMs += this.clipped(lease.acquiredAtMs, stopMs);
    }
    this.compactWaitingHead();
    this.assertConservation();

    // Sort in place during terminal finalization to avoid transient copy allocation
    const waitSamples = this.acquireWaitSamples.sort((a, b) => a - b);
    const leaseSamples = this.leaseDurationSamples.sort((a, b) => a - b);

    const occupancyRatio =
      this.durationMs > 0 && this.props.maxConnections > 0
        ? this.busyLeaseMs / (this.durationMs * this.props.maxConnections)
        : 0;
    if (
      !Number.isFinite(occupancyRatio) ||
      occupancyRatio < 0 ||
      occupancyRatio > 1 + 1e-9
    ) {
      throw new FoundationError(
        "NUMERICAL_ERROR",
        `Pool ${this.poolId} invalid occupancyRatio: ${occupancyRatio}`,
      );
    }

    const postWaiting = this.liveWaitingCount();
    const postDrainState: PoolPostDrainSnapshot = {
      ready: this.readyList.length,
      inUse: this.inUseCount,
      connecting: this.connectingCount,
      waiting: postWaiting,
      unfinishedLeasesAtStop: this.inUseCount,
      unfinishedSetupsAtStop: this.connectingCount,
    };

    return {
      poolId: this.poolId,
      targetDbNodeId: this.targetDbNodeId,
      calls: this.measuredCalls,
      acquiredImmediate: this.measuredAcquiredImmediate,
      acquiredAfterWait: this.measuredAcquiredAfterWait,
      acquireTimeouts: this.measuredAcquireTimeouts,
      queueRejections: this.measuredQueueRejections,
      cancelledWhileWaiting: this.measuredCancelledWhileWaiting,
      setupsStarted: this.setupsStarted,
      setupsCompleted: this.setupsCompleted,
      evictions: this.evictions,
      peakInUse: this.peakInUse,
      peakConnecting: this.peakConnecting,
      peakWaiting: this.peakWaiting,
      occupancyRatio: Math.min(1, occupancyRatio),
      acquireWaitMs: waitSamples.length
        ? {
            meanMs:
              waitSamples.reduce((a, b) => a + b, 0) / waitSamples.length,
            p50Ms: quantile(waitSamples, 0.5),
            p95Ms: quantile(waitSamples, 0.95),
            p99Ms: quantile(waitSamples, 0.99),
            maxMs: waitSamples[waitSamples.length - 1],
          }
        : {
            meanMs: null,
            p50Ms: null,
            p95Ms: null,
            p99Ms: null,
            maxMs: null,
          },
      leaseDurationMs: leaseSamples.length
        ? {
            meanMs:
              leaseSamples.reduce((a, b) => a + b, 0) / leaseSamples.length,
            p95Ms: quantile(leaseSamples, 0.95),
          }
        : {
            meanMs: null,
            p95Ms: null,
          },
      endState: this.endSnapshot!,
      postDrainState,
    };
  }
}
