import { sample } from "@/modules/region-lab/engine/random";
import type { AutoscaleInput } from "@/modules/region-lab/engine/v2/scenario-v2";

export type ReplicaState = "STARTING" | "READY" | "DRAINING" | "TERMINATED";
export interface AutoscaleHooks {
  load(index: number): { busy: number; queued: number };
  spawn(index: number): void;
  ready(index: number): void;
  drain(index: number): void;
  terminate(index: number, force: boolean): number;
}
type Counts = { desired: number; ready: number; starting: number; draining: number };
export interface AutoscaleTelemetry {
  controllerId: string; targetNodeId: string;
  evaluations: number; scaleUpDecisions: number; scaleDownDecisions: number;
  replicasStarted: number; replicasReady: number; replicasDrainedClean: number;
  replicasForceTerminated: number; callsAbortedOnForceDrain: number;
  minReadyReplicas: number; maxReadyReplicas: number; endReplicas: Counts;
  timelineTruncated: boolean; droppedTimelineEntries: number;
  timeline: [number, number, number, number, number][];
  timelineOmittedForBudget?: true;
}

/** Exact piecewise-constant past-only busy-slot integral; no CPU/HPA claim. */
export class AutoscaleController {
  private replicas = new Map<number, ReplicaState>();
  private sequence: number;
  private history: { from: number; to: number; busy: number; slots: number }[] = [];
  private head = 0;
  private lastAt = 0;
  private lastBusy = 0;
  private lastSlots: number;
  private lastAllocatedSlots: number;
  private lastReady: number;
  private lastUp = -Infinity;
  private lastDown = -Infinity;
  private capacityMs = 0;
  private warmupCaptured = false;
  private endSnapshot: Counts | null = null;
  private timeline: AutoscaleTelemetry["timeline"] = [];
  private dropped = 0;
  private evaluations = 0; private up = 0; private down = 0;
  private started = 0; private becameReady = 0; private clean = 0; private forced = 0; private aborted = 0;
  private minReady = Infinity; private maxReady = 0;
  constructor(
    readonly config: AutoscaleInput, initial: number, private slots: number,
    private seed: number, private warmup: number, private end: number, private stop: number,
    private now: () => number, private schedule: (at: number, priority: number, run: () => void) => void,
    private hooks: AutoscaleHooks, private observation: () => void,
  ) {
    for (let i = 0; i < initial; i++) this.replicas.set(i, "READY");
    this.sequence = initial;
    this.lastSlots = initial * slots; this.lastAllocatedSlots = this.lastSlots; this.lastReady = initial;
    if (config.enabled && config.evaluationIntervalMs < end) this.schedule(config.evaluationIntervalMs, 2, () => this.evaluate());
  }
  private measuring() { return this.now() >= this.warmup && this.now() < this.end; }
  private counts(): Counts {
    let ready = 0, starting = 0, draining = 0;
    for (const state of this.replicas.values()) {
      if (state === "READY") ready++; else if (state === "STARTING") starting++; else if (state === "DRAINING") draining++;
    }
    return { desired: ready + starting, ready, starting, draining };
  }
  /** Called AFTER every busy/state mutation; the saved prior rates cover the elapsed interval. */
  observe(at = this.now()): void {
    if (!this.config.enabled) return;
    const t = at;
    if (!this.warmupCaptured && t >= this.warmup) {
      this.warmupCaptured = true; this.minReady = this.lastReady; this.maxReady = this.lastReady;
    }
    if ((this.endSnapshot === null && t >= this.end) || t === this.end) this.endSnapshot = this.counts();
    if (t > this.lastAt) {
      const prev = this.history.at(-1);
      if (prev && prev.to === this.lastAt && prev.busy === this.lastBusy && prev.slots === this.lastSlots) prev.to = t;
      else { this.observation(); this.history.push({ from: this.lastAt, to: t, busy: this.lastBusy, slots: this.lastSlots }); }
      this.capacityMs += Math.max(0, Math.min(t, this.end) - Math.max(this.lastAt, this.warmup)) * this.lastAllocatedSlots;
    }
    this.lastAt = t;
    while (this.head < this.history.length && this.history[this.head].to <= t - this.config.metricWindowMs) this.head++;
    if (this.head > 256 && this.head * 2 > this.history.length) { this.history = this.history.slice(this.head); this.head = 0; }
    this.lastBusy = 0; this.lastSlots = 0; this.lastAllocatedSlots = 0; this.lastReady = 0;
    for (const [id, state] of this.replicas) {
      if (state === "READY") { this.lastBusy += this.hooks.load(id).busy; this.lastSlots += this.slots; this.lastReady++; }
      if (state === "READY" || state === "DRAINING") this.lastAllocatedSlots += this.slots;
    }
    if (this.measuring()) { this.minReady = Math.min(this.minReady, this.lastReady); this.maxReady = Math.max(this.maxReady, this.lastReady); }
  }
  private record(): void {
    if (!this.measuring()) return;
    const c = this.counts(), row: AutoscaleTelemetry["timeline"][number] = [Math.floor(this.now()), c.desired, c.ready, c.starting, c.draining];
    if (this.timeline.length < 32) this.timeline.push(row); else this.dropped++;
  }
  private terminate(id: number, force: boolean): void {
    if (this.replicas.get(id) !== "DRAINING") return;
    this.observe(); this.replicas.set(id, "TERMINATED");
    const aborted = this.hooks.terminate(id, force); this.replicas.delete(id);
    if (this.measuring()) { if (force) { this.forced++; this.aborted += aborted; } else this.clean++; }
    this.observe(); this.record();
  }
  settleIdle(): void {
    for (const [id, state] of [...this.replicas]) {
      const load = this.hooks.load(id);
      if (state === "DRAINING" && load.busy === 0 && load.queued === 0) this.terminate(id, false);
    }
  }
  private evaluate(): void {
    const t = this.now(); if (t >= this.end) return;
    this.observe(); if (this.measuring()) this.evaluations++;
    let busyMs = 0, slotMs = 0;
    for (let i = this.head; i < this.history.length; i++) {
      const h = this.history[i], dt = Math.max(0, Math.min(t, h.to) - Math.max(0, t - this.config.metricWindowMs, h.from));
      busyMs += dt * h.busy; slotMs += dt * h.slots;
    }
    const utilization = slotMs ? busyMs / slotMs : 0, c = this.counts();
    const desired = Math.max(this.config.minReplicas, Math.min(this.config.maxReplicas, Math.ceil(c.ready * utilization / this.config.targetUtilization)));
    if (utilization > this.config.targetUtilization + this.config.toleranceBand && desired > c.desired && t - this.lastUp >= this.config.scaleUpStabilizationMs) {
      const delta = Math.min(this.config.scaleUpStepMax, desired - c.desired, this.config.maxReplicas - this.replicas.size);
      if (delta > 0) {
        this.lastUp = t; if (this.measuring()) this.up++;
        for (let i = 0; i < delta; i++) {
          const index = this.sequence++; this.replicas.set(index, "STARTING"); this.hooks.spawn(index); if (this.measuring()) this.started++;
          const at = t + sample(this.config.startupReadinessMs, this.seed, "v2:autoscale-startup", this.config.id, index);
          if (at <= this.stop) this.schedule(at, 2, () => {
            if (this.replicas.get(index) !== "STARTING") return;
            this.observe(); this.replicas.set(index, "READY"); this.hooks.ready(index); if (this.measuring()) this.becameReady++;
            this.observe(); this.record();
          });
        }
      }
    } else if (utilization < this.config.targetUtilization - this.config.toleranceBand && desired < c.desired && t - Math.max(this.lastUp, this.lastDown) >= this.config.scaleDownStabilizationMs) {
      const delta = Math.min(this.config.scaleDownStepMax, c.desired - desired, c.ready);
      const candidates = [...this.replicas].filter(([, state]) => state === "READY").map(([id]) => id).sort((a, b) => this.hooks.load(a).busy - this.hooks.load(b).busy || b - a).slice(0, delta);
      if (candidates.length) {
        this.lastDown = t; if (this.measuring()) this.down++;
        for (const id of candidates) {
          this.replicas.set(id, "DRAINING"); this.hooks.drain(id);
          const at = t + this.config.drainGraceMs;
          if (at <= this.stop) this.schedule(at, 0, () => this.terminate(id, true));
        }
        this.settleIdle();
      }
    }
    this.observe(); this.record();
    if (t + this.config.evaluationIntervalMs < this.end) this.schedule(t + this.config.evaluationIntervalMs, 2, () => this.evaluate());
  }
  finalize(): AutoscaleTelemetry {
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
  allocatedSlotMs(): number { return this.capacityMs; }
}

import { z } from "zod";
const count = z.number().int().min(0).max(2000000), replicas = z.number().int().min(0).max(200);
export const autoscaleTelemetrySchema = z.strictObject({
 controllerId:z.string(),targetNodeId:z.string(),evaluations:count,scaleUpDecisions:count,scaleDownDecisions:count,replicasStarted:count,replicasReady:count,replicasDrainedClean:count,replicasForceTerminated:count,callsAbortedOnForceDrain:count,minReadyReplicas:replicas,maxReadyReplicas:replicas,
 endReplicas:z.strictObject({desired:replicas,ready:replicas,starting:replicas,draining:replicas}),timelineTruncated:z.boolean(),droppedTimelineEntries:count,timeline:z.array(z.tuple([z.number().int().min(0).max(3780000),replicas,replicas,replicas,replicas])).max(32),timelineOmittedForBudget:z.literal(true).optional(),
});
