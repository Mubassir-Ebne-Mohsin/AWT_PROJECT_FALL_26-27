"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.autoscaleTelemetrySchema = exports.AutoscaleController = void 0;
const random_1 = require("../random");
class AutoscaleController {
    config;
    slots;
    seed;
    warmup;
    end;
    stop;
    now;
    schedule;
    hooks;
    observation;
    replicas = new Map();
    sequence;
    history = [];
    head = 0;
    lastAt = 0;
    lastBusy = 0;
    lastSlots;
    lastAllocatedSlots;
    lastReady;
    lastUp = -Infinity;
    lastDown = -Infinity;
    capacityMs = 0;
    warmupCaptured = false;
    endSnapshot = null;
    timeline = [];
    dropped = 0;
    evaluations = 0;
    up = 0;
    down = 0;
    started = 0;
    becameReady = 0;
    clean = 0;
    forced = 0;
    aborted = 0;
    minReady = Infinity;
    maxReady = 0;
    constructor(config, initial, slots, seed, warmup, end, stop, now, schedule, hooks, observation) {
        this.config = config;
        this.slots = slots;
        this.seed = seed;
        this.warmup = warmup;
        this.end = end;
        this.stop = stop;
        this.now = now;
        this.schedule = schedule;
        this.hooks = hooks;
        this.observation = observation;
        for (let i = 0; i < initial; i++)
            this.replicas.set(i, "READY");
        this.sequence = initial;
        this.lastSlots = initial * slots;
        this.lastAllocatedSlots = this.lastSlots;
        this.lastReady = initial;
        if (config.enabled && config.evaluationIntervalMs < end)
            this.schedule(config.evaluationIntervalMs, 2, () => this.evaluate());
    }
    measuring() { return this.now() >= this.warmup && this.now() < this.end; }
    counts() {
        let ready = 0, starting = 0, draining = 0;
        for (const state of this.replicas.values()) {
            if (state === "READY")
                ready++;
            else if (state === "STARTING")
                starting++;
            else if (state === "DRAINING")
                draining++;
        }
        return { desired: ready + starting, ready, starting, draining };
    }
    observe(at = this.now()) {
        if (!this.config.enabled)
            return;
        const t = at;
        if (!this.warmupCaptured && t >= this.warmup) {
            this.warmupCaptured = true;
            this.minReady = this.lastReady;
            this.maxReady = this.lastReady;
        }
        if ((this.endSnapshot === null && t >= this.end) || t === this.end)
            this.endSnapshot = this.counts();
        if (t > this.lastAt) {
            const prev = this.history.at(-1);
            if (prev && prev.to === this.lastAt && prev.busy === this.lastBusy && prev.slots === this.lastSlots)
                prev.to = t;
            else {
                this.observation();
                this.history.push({ from: this.lastAt, to: t, busy: this.lastBusy, slots: this.lastSlots });
            }
            this.capacityMs += Math.max(0, Math.min(t, this.end) - Math.max(this.lastAt, this.warmup)) * this.lastAllocatedSlots;
        }
        this.lastAt = t;
        while (this.head < this.history.length && this.history[this.head].to <= t - this.config.metricWindowMs)
            this.head++;
        if (this.head > 256 && this.head * 2 > this.history.length) {
            this.history = this.history.slice(this.head);
            this.head = 0;
        }
        this.lastBusy = 0;
        this.lastSlots = 0;
        this.lastAllocatedSlots = 0;
        this.lastReady = 0;
        for (const [id, state] of this.replicas) {
            if (state === "READY") {
                this.lastBusy += this.hooks.load(id).busy;
                this.lastSlots += this.slots;
                this.lastReady++;
            }
            if (state === "READY" || state === "DRAINING")
                this.lastAllocatedSlots += this.slots;
        }
        if (this.measuring()) {
            this.minReady = Math.min(this.minReady, this.lastReady);
            this.maxReady = Math.max(this.maxReady, this.lastReady);
        }
    }
    record() {
        if (!this.measuring())
            return;
        const c = this.counts(), row = [Math.floor(this.now()), c.desired, c.ready, c.starting, c.draining];
        if (this.timeline.length < 32)
            this.timeline.push(row);
        else
            this.dropped++;
    }
    terminate(id, force) {
        if (this.replicas.get(id) !== "DRAINING")
            return;
        this.observe();
        this.replicas.set(id, "TERMINATED");
        const aborted = this.hooks.terminate(id, force);
        this.replicas.delete(id);
        if (this.measuring()) {
            if (force) {
                this.forced++;
                this.aborted += aborted;
            }
            else
                this.clean++;
        }
        this.observe();
        this.record();
    }
    settleIdle() {
        for (const [id, state] of [...this.replicas]) {
            const load = this.hooks.load(id);
            if (state === "DRAINING" && load.busy === 0 && load.queued === 0)
                this.terminate(id, false);
        }
    }
    evaluate() {
        const t = this.now();
        if (t >= this.end)
            return;
        this.observe();
        if (this.measuring())
            this.evaluations++;
        let busyMs = 0, slotMs = 0;
        for (let i = this.head; i < this.history.length; i++) {
            const h = this.history[i], dt = Math.max(0, Math.min(t, h.to) - Math.max(0, t - this.config.metricWindowMs, h.from));
            busyMs += dt * h.busy;
            slotMs += dt * h.slots;
        }
        const utilization = slotMs ? busyMs / slotMs : 0, c = this.counts();
        const desired = Math.max(this.config.minReplicas, Math.min(this.config.maxReplicas, Math.ceil(c.ready * utilization / this.config.targetUtilization)));
        if (utilization > this.config.targetUtilization + this.config.toleranceBand && desired > c.desired && t - this.lastUp >= this.config.scaleUpStabilizationMs) {
            const delta = Math.min(this.config.scaleUpStepMax, desired - c.desired, this.config.maxReplicas - this.replicas.size);
            if (delta > 0) {
                this.lastUp = t;
                if (this.measuring())
                    this.up++;
                for (let i = 0; i < delta; i++) {
                    const index = this.sequence++;
                    this.replicas.set(index, "STARTING");
                    this.hooks.spawn(index);
                    if (this.measuring())
                        this.started++;
                    const at = t + (0, random_1.sample)(this.config.startupReadinessMs, this.seed, "v2:autoscale-startup", this.config.id, index);
                    if (at <= this.stop)
                        this.schedule(at, 2, () => {
                            if (this.replicas.get(index) !== "STARTING")
                                return;
                            this.observe();
                            this.replicas.set(index, "READY");
                            this.hooks.ready(index);
                            if (this.measuring())
                                this.becameReady++;
                            this.observe();
                            this.record();
                        });
                }
            }
        }
        else if (utilization < this.config.targetUtilization - this.config.toleranceBand && desired < c.desired && t - Math.max(this.lastUp, this.lastDown) >= this.config.scaleDownStabilizationMs) {
            const delta = Math.min(this.config.scaleDownStepMax, c.desired - desired, c.ready);
            const candidates = [...this.replicas].filter(([, state]) => state === "READY").map(([id]) => id).sort((a, b) => this.hooks.load(a).busy - this.hooks.load(b).busy || b - a).slice(0, delta);
            if (candidates.length) {
                this.lastDown = t;
                if (this.measuring())
                    this.down++;
                for (const id of candidates) {
                    this.replicas.set(id, "DRAINING");
                    this.hooks.drain(id);
                    const at = t + this.config.drainGraceMs;
                    if (at <= this.stop)
                        this.schedule(at, 0, () => this.terminate(id, true));
                }
                this.settleIdle();
            }
        }
        this.observe();
        this.record();
        if (t + this.config.evaluationIntervalMs < this.end)
            this.schedule(t + this.config.evaluationIntervalMs, 2, () => this.evaluate());
    }
    finalize() {
        this.observe(this.stop);
        const c = this.endSnapshot ?? this.counts();
        const initial = this.config.enabled ? (Number.isFinite(this.minReady) ? this.minReady : c.ready) : c.ready;
        return { controllerId: this.config.id, targetNodeId: this.config.targetNodeId,
            evaluations: this.evaluations, scaleUpDecisions: this.up, scaleDownDecisions: this.down,
            replicasStarted: this.started, replicasReady: this.becameReady, replicasDrainedClean: this.clean,
            replicasForceTerminated: this.forced, callsAbortedOnForceDrain: this.aborted,
            minReadyReplicas: initial, maxReadyReplicas: Math.max(this.maxReady, initial), endReplicas: c,
            timelineTruncated: this.dropped > 0, droppedTimelineEntries: this.dropped, timeline: this.timeline.map(r => [...r]), };
    }
    allocatedSlotMs() { return this.capacityMs; }
}
exports.AutoscaleController = AutoscaleController;
const zod_1 = require("zod");
const count = zod_1.z.number().int().min(0).max(2000000), replicas = zod_1.z.number().int().min(0).max(200);
exports.autoscaleTelemetrySchema = zod_1.z.strictObject({
    controllerId: zod_1.z.string(), targetNodeId: zod_1.z.string(), evaluations: count, scaleUpDecisions: count, scaleDownDecisions: count, replicasStarted: count, replicasReady: count, replicasDrainedClean: count, replicasForceTerminated: count, callsAbortedOnForceDrain: count, minReadyReplicas: replicas, maxReadyReplicas: replicas,
    endReplicas: zod_1.z.strictObject({ desired: replicas, ready: replicas, starting: replicas, draining: replicas }), timelineTruncated: zod_1.z.boolean(), droppedTimelineEntries: count, timeline: zod_1.z.array(zod_1.z.tuple([zod_1.z.number().int().min(0).max(3780000), replicas, replicas, replicas, replicas])).max(32), timelineOmittedForBudget: zod_1.z.literal(true).optional(),
});
