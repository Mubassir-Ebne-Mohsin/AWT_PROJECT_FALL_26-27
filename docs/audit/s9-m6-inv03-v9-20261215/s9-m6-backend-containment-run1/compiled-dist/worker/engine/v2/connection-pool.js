"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectionPoolResource = void 0;
const engine_1 = require("../engine");
const random_1 = require("../random");
function quantile(sorted, p) {
    const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1));
    return sorted[idx];
}
class ConnectionPoolResource {
    poolId;
    targetDbNodeId;
    props;
    seed;
    warmupMs;
    durationMs;
    endMs;
    now;
    schedule;
    trackBackground;
    fault;
    recordObservation;
    readyList = [];
    inUseCount = 0;
    connectingCount = 0;
    waitingQueue = [];
    activeLeases = new Set();
    connSeq = 0;
    setupSeq = 0;
    waiterSeq = 0;
    allCalls = 0;
    allAcquiredImmediate = 0;
    allAcquiredAfterWait = 0;
    allAcquireTimeouts = 0;
    allQueueRejections = 0;
    allCancelledWhileWaiting = 0;
    setupsStarted = 0;
    setupsCompleted = 0;
    evictions = 0;
    measuredCalls = 0;
    measuredAcquiredImmediate = 0;
    measuredAcquiredAfterWait = 0;
    measuredAcquireTimeouts = 0;
    measuredQueueRejections = 0;
    measuredCancelledWhileWaiting = 0;
    peakInUse = 0;
    peakConnecting = 0;
    peakWaiting = 0;
    busyLeaseMs = 0;
    acquireWaitSamples = [];
    leaseDurationSamples = [];
    endSnapshot = null;
    constructor(poolId, targetDbNodeId, props, seed, warmupMs, durationMs, endMs, now, schedule, trackBackground, fault, recordObservation) {
        this.poolId = poolId;
        this.targetDbNodeId = targetDbNodeId;
        this.props = props;
        this.seed = seed;
        this.warmupMs = warmupMs;
        this.durationMs = durationMs;
        this.endMs = endMs;
        this.now = now;
        this.schedule = schedule;
        this.trackBackground = trackBackground;
        this.fault = fault;
        this.recordObservation = recordObservation;
        for (let i = 0; i < props.initialReadyConnections; i++) {
            const conn = { connId: ++this.connSeq, idleGen: 0 };
            this.readyList.push(conn);
            this.armIdleEvictionIfEligible(conn, 0);
        }
        this.assertConservation();
    }
    measuring() {
        const t = this.now();
        return t >= this.warmupMs && t < this.endMs;
    }
    clipped(a, b) {
        return Math.max(0, Math.min(b, this.endMs) - Math.max(a, this.warmupMs));
    }
    liveWaitingCount() {
        let count = 0;
        for (const w of this.waitingQueue) {
            if (!w.resolved)
                count++;
        }
        return count;
    }
    compactWaitingHead() {
        while (this.waitingQueue.length > 0 && this.waitingQueue[0].resolved) {
            this.waitingQueue.shift();
        }
    }
    popFirstLiveWaiter() {
        while (this.waitingQueue.length > 0) {
            const w = this.waitingQueue.shift();
            if (!w.resolved)
                return w;
        }
        return null;
    }
    recordPeaks() {
        if (!this.measuring())
            return;
        this.peakInUse = Math.max(this.peakInUse, this.inUseCount);
        this.peakConnecting = Math.max(this.peakConnecting, this.connectingCount);
        this.peakWaiting = Math.max(this.peakWaiting, this.liveWaitingCount());
    }
    captureEndState() {
        if (this.endSnapshot !== null)
            return;
        this.compactWaitingHead();
        this.endSnapshot = {
            ready: this.readyList.length,
            inUse: this.inUseCount,
            connecting: this.connectingCount,
            waiting: this.liveWaitingCount(),
        };
    }
    armIdleEvictionIfEligible(conn, atMs) {
        const idleMs = this.props.idleEvictionMs;
        if (idleMs === null)
            return;
        const evictAt = atMs + idleMs;
        if (evictAt >= this.endMs)
            return;
        const expectedGen = ++conn.idleGen;
        this.schedule(evictAt, 2, () => {
            const idx = this.readyList.indexOf(conn);
            if (idx < 0)
                return;
            if (!this.fault?.skipIdleEvictGenCheck && conn.idleGen !== expectedGen) {
                return;
            }
            this.readyList.splice(idx, 1);
            this.evictions++;
            this.assertConservation();
        });
    }
    createLease(conn, acquiredAtMs, measured) {
        const lease = {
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
    maybeStartSetup(atMs) {
        const liveWaiters = this.liveWaitingCount();
        if (this.inUseCount + this.connectingCount < this.props.maxConnections &&
            this.connectingCount < liveWaiters) {
            this.connectingCount++;
            this.setupsStarted++;
            this.trackBackground(1);
            const setupId = ++this.setupSeq;
            const setupMs = (0, random_1.sample)(this.props.connectionSetupTime, this.seed, "v2:pool-setup", this.poolId, setupId);
            this.recordPeaks();
            this.assertConservation();
            this.schedule(atMs + setupMs, 1, () => this.completeSetup());
        }
    }
    completeSetup() {
        const t = this.now();
        this.connectingCount--;
        this.setupsCompleted++;
        this.trackBackground(-1);
        const conn = { connId: ++this.connSeq, idleGen: 0 };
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
        }
        else {
            this.readyList.push(conn);
            this.armIdleEvictionIfEligible(conn, t);
            this.recordPeaks();
            this.assertConservation();
        }
    }
    releaseLease(lease) {
        if (lease.released && !this.fault?.allowDoubleRelease) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", `Duplicate pool lease release on ${this.poolId}`);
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
        }
        else {
            this.readyList.push(lease.conn);
            this.armIdleEvictionIfEligible(lease.conn, t);
            this.recordPeaks();
            this.assertConservation();
        }
    }
    acquire(params) {
        const t = this.now();
        this.allCalls++;
        if (params.measured)
            this.measuredCalls++;
        if (this.readyList.length > 0) {
            const conn = this.readyList.shift();
            conn.idleGen++;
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
        if (this.fault?.skipWaiterAdmissionBeforeSetup &&
            this.inUseCount + this.connectingCount < this.props.maxConnections) {
            const w = {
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
        const currentWaiting = this.liveWaitingCount();
        if (!this.fault?.skipZeroQueueReject &&
            currentWaiting >= this.props.maxWaitingRequests) {
            this.allQueueRejections++;
            if (params.measured)
                this.measuredQueueRejections++;
            this.recordPeaks();
            this.assertConservation();
            params.onFail("POOL_QUEUE_FULL");
            return null;
        }
        const poolExpiry = t + this.props.acquireTimeoutMs;
        const expiresAtMs = Math.min(poolExpiry, params.ctxDeadlineMs);
        const waiter = {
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
        if (poolExpiry < params.ctxDeadlineMs) {
            this.schedule(poolExpiry, 0, () => {
                if (waiter.resolved)
                    return;
                waiter.resolved = true;
                const idx = this.waitingQueue.indexOf(waiter);
                if (idx >= 0)
                    this.waitingQueue.splice(idx, 1);
                this.allAcquireTimeouts++;
                if (waiter.measured)
                    this.measuredAcquireTimeouts++;
                this.recordPeaks();
                this.assertConservation();
                waiter.onFail("POOL_TIMEOUT");
            });
        }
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
            set resolved(v) {
                waiter.resolved = v;
            },
            cancelOnRootDeadline: () => {
                if (waiter.resolved)
                    return;
                waiter.resolved = true;
                const idx = this.waitingQueue.indexOf(waiter);
                if (idx >= 0)
                    this.waitingQueue.splice(idx, 1);
                this.allCancelledWhileWaiting++;
                if (waiter.measured)
                    this.measuredCancelledWhileWaiting++;
                this.recordPeaks();
                this.assertConservation();
                waiter.onFail("DEADLINE");
            },
        };
    }
    assertConservation() {
        const totalConn = this.readyList.length + this.inUseCount + this.connectingCount;
        if (this.readyList.length < 0 ||
            this.inUseCount < 0 ||
            this.connectingCount < 0 ||
            totalConn > this.props.maxConnections) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", `Pool ${this.poolId} connection bound violated (${totalConn} > ${this.props.maxConnections})`);
        }
        const expectedConn = this.props.initialReadyConnections + this.setupsStarted - this.evictions;
        if (totalConn !== expectedConn) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", `Pool ${this.poolId} connection conservation violated (${totalConn} !== ${expectedConn})`);
        }
        if (this.setupsStarted !== this.setupsCompleted + this.connectingCount) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", `Pool ${this.poolId} setup conservation violated`);
        }
        const liveWait = this.liveWaitingCount();
        const resolvedAll = this.allAcquiredImmediate +
            this.allAcquiredAfterWait +
            this.allAcquireTimeouts +
            this.allQueueRejections +
            this.allCancelledWhileWaiting +
            liveWait;
        if (this.allCalls !== resolvedAll) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", `Pool ${this.poolId} call conservation violated (${this.allCalls} !== ${resolvedAll})`);
        }
    }
    finalize(stopMs) {
        if (this.endSnapshot === null) {
            this.captureEndState();
        }
        for (const lease of this.activeLeases) {
            this.busyLeaseMs += this.clipped(lease.acquiredAtMs, stopMs);
        }
        this.compactWaitingHead();
        this.assertConservation();
        const waitSamples = this.acquireWaitSamples.sort((a, b) => a - b);
        const leaseSamples = this.leaseDurationSamples.sort((a, b) => a - b);
        const occupancyRatio = this.durationMs > 0 && this.props.maxConnections > 0
            ? this.busyLeaseMs / (this.durationMs * this.props.maxConnections)
            : 0;
        if (!Number.isFinite(occupancyRatio) ||
            occupancyRatio < 0 ||
            occupancyRatio > 1 + 1e-9) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", `Pool ${this.poolId} invalid occupancyRatio: ${occupancyRatio}`);
        }
        const postWaiting = this.liveWaitingCount();
        const postDrainState = {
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
                    meanMs: waitSamples.reduce((a, b) => a + b, 0) / waitSamples.length,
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
                    meanMs: leaseSamples.reduce((a, b) => a + b, 0) / leaseSamples.length,
                    p95Ms: quantile(leaseSamples, 0.95),
                }
                : {
                    meanMs: null,
                    p95Ms: null,
                },
            endState: this.endSnapshot,
            postDrainState,
        };
    }
}
exports.ConnectionPoolResource = ConnectionPoolResource;
