import { z } from "zod";
import { choose, sample, uniform } from "@/modules/region-lab/engine/random";
import type { RegionalInputV2 } from "@/modules/region-lab/engine/v2/scenario-v2";
import type {
  DnsConfig,
  DnsCohort,
} from "@/modules/region-lab/engine/v2/dns-contract";
type Counter = {
  cohortId: string;
  region: string;
  hits: number;
  misses: number;
  staleRequests: number;
  answerChanges: number;
  avgLookupMs: number;
};
export interface DnsTelemetry {
  totalResolutions: number;
  cacheHits: number;
  cacheMisses: number;
  coalescedWaiters: number;
  lookupDeadlineExpiries: number;
  requestsSentToStaleAnswer: number;
  authoritativeAnswerChanges: number;
  perCohort: Counter[];
  timelineTruncated: boolean;
  droppedTimelineEntries: number;
  timeline: [number, number, number, number][];
  timelineOmittedForBudget?: true;
}
type Waiter = {
  measured: boolean;
  arrived: number;
  deadline: number;
  done: (entry: string | null) => void;
  active: boolean;
  root: string;
};
type Cache = {
  entry: string | null;
  expires: number;
  serial: number;
  waiters: Set<Waiter>;
  pending: boolean;
};
export class DnsFailover {
  private health = new Map<
    string,
    { healthy: boolean; bad: number; good: number }
  >();
  private answers = new Map<string, string | null>();
  private caches = new Map<string, Cache>();
  private counters: Counter[];
  private lookupSums: number[];
  private total = 0;
  private hits = 0;
  private misses = 0;
  private coalesced = 0;
  private expired = 0;
  private stale = 0;
  private changes = 0;
  private timeline: DnsTelemetry["timeline"] = [];
  private dropped = 0;
  private routes = new Map<string, number>();
  private rerouted = new Set<string>();
  constructor(
    private config: DnsConfig,
    private input: RegionalInputV2,
    private now: () => number,
    private schedule: (at: number, priority: number, fn: () => void) => void,
    private available: (id: string) => boolean,
    private applicationRoute: (
      region: string,
      op: string,
      root: string,
      measured: boolean,
    ) => string | null,
    private track: (delta: number) => void,
  ) {
    this.counters = config.cohorts.map((c) => ({
      cohortId: c.id,
      region: c.region,
      hits: 0,
      misses: 0,
      staleRequests: 0,
      answerChanges: 0,
      avgLookupMs: 0,
    }));
    this.lookupSums = config.cohorts.map(() => 0);
    for (const r of input.routing)
      for (const id of [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds])
        this.health.set(id, { healthy: true, bad: 0, good: 0 });
    for (const r of input.routing)
      this.answers.set(this.key(r.originRegion, r.operationId), this.select(r));
    for (const [index, c] of config.cohorts.entries())
      for (const op of input.workload.operations) {
        const entry = this.answers.get(this.key(c.region, op.id)) ?? null;
        this.caches.set(this.key(c.id, op.id), {
          entry: c.initialCacheState === "warm" ? entry : null,
          expires: c.initialCacheState === "warm" ? c.initialRemainingTtlMs : 0,
          serial: 0,
          waiters: new Set(),
          pending: false,
        });
        this.record(index, entry, 0);
      }
    if (config.authoritativeHealthCheckMs < this.end)
      this.schedule(config.authoritativeHealthCheckMs, 2, () => this.probe());
  }
  private get end() {
    return this.input.workload.warmupMs + this.input.workload.durationMs;
  }
  private get stop() {
    return this.end + this.input.workload.drainMs;
  }
  private measuring() {
    return this.now() >= this.input.workload.warmupMs && this.now() < this.end;
  }
  private key(a: string, b: string) {
    return a + ">" + b;
  }
  private select(r: RegionalInputV2["routing"][number]): string | null {
    const candidates = [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds].filter(
      (id) => this.health.get(id)?.healthy,
    );
    if (r.policy === "nearest_healthy") {
      const distance = (id: string) => {
        const region = this.input.nodes.find((n) => n.id === id)!.region;
        const mean = (from: string, to: string) => {
          const d = this.input.network.find(
            (l) => l.from === from && l.to === to,
          )!.oneWayDelay;
          return d.kind === "constant" ? d.valueMs : d.meanMs;
        };
        return mean(r.originRegion, region) + mean(region, r.originRegion);
      };
      candidates.sort(
        (a, b) => distance(a) - distance(b) || (a < b ? -1 : a > b ? 1 : 0),
      );
    }
    return candidates[0] ?? null;
  }
  private record(scope: number, entry: string | null, reason: number) {
    if (!this.measuring()) return;
    const row: [number, number, number, number] = [
      Math.floor(this.now()),
      scope,
      entry === null ? -1 : this.input.nodes.findIndex((n) => n.id === entry),
      reason,
    ];
    if (this.timeline.length < 64) this.timeline.push(row);
    else this.dropped++;
  }
  private probe() {
    for (const [id, h] of this.health) {
      if (this.available(id)) {
        h.bad = 0;
        h.good++;
        if (h.good >= this.config.healthyThreshold) h.healthy = true;
      } else {
        h.good = 0;
        h.bad++;
        if (h.bad >= this.config.unhealthyThreshold) h.healthy = false;
      }
    }
    for (const r of this.input.routing) {
      const key = this.key(r.originRegion, r.operationId),
        old = this.answers.get(key) ?? null,
        next = this.select(r);
      if (old !== next) {
        this.answers.set(key, next);
        if (this.measuring()) this.changes++;
        this.record(
          -1,
          next,
          old !== null && !this.health.get(old)?.healthy ? 1 : 2,
        );
      }
    }
    if (this.now() + this.config.authoritativeHealthCheckMs < this.end)
      this.schedule(
        this.now() + this.config.authoritativeHealthCheckMs,
        2,
        () => this.probe(),
      );
  }
  resolve(
    region: string,
    operation: string,
    root: string,
    deadline: number,
    measured: boolean,
    done: (entry: string | null) => void,
  ): ((expired: boolean) => void) | undefined {
    const cohort = choose(
        this.config.cohorts.filter((c) => c.region === region),
        (c) => c.shareBps,
        uniform(this.input.seed, "v2:dns-cohort", root),
      ),
      index = this.config.cohorts.indexOf(cohort),
      cache = this.caches.get(this.key(cohort.id, operation))!;
    const deliver = (entry: string | null) => {
      let selected = entry;
      if (selected !== null && !this.available(selected)) {
        if (measured) {
          this.stale++;
          this.counters[index].staleRequests++;
        }
        if (cohort.respectsApplicationFallback)
          selected = this.applicationRoute(region, operation, root, measured);
      }
      if (measured) {
        const key = this.key(region, operation) + ">" + String(selected);
        this.routes.set(key, (this.routes.get(key) ?? 0) + 1);
        const route = this.input.routing.find(
          (r) => r.originRegion === region && r.operationId === operation,
        )!;
        if (selected !== null && selected !== route.primaryEntryNodeId)
          this.rerouted.add(root);
      }
      done(selected);
    };
    if (measured) this.total++;
    if (this.now() < cache.expires) {
      if (measured) {
        this.hits++;
        this.counters[index].hits++;
      }
      deliver(cache.entry);
      return;
    }
    if (measured) {
      this.misses++;
      this.counters[index].misses++;
      if (cache.pending) this.coalesced++;
    }
    const waiter: Waiter = {
      measured,
      arrived: this.now(),
      deadline,
      done: deliver,
      active: true,
      root,
    };
    cache.waiters.add(waiter);
    this.track(1);
    if (!cache.pending) {
      cache.pending = true;
      const serial = ++cache.serial;
      const at =
        this.now() +
        sample(
          this.config.lookupDelay,
          this.input.seed,
          "v2:dns-lookup",
          cohort.id,
          operation,
          serial,
        );
      if (at <= this.stop)
        this.schedule(at, 2, () =>
          this.complete(cohort, index, operation, cache),
        );
    }
    return (expired) => {
      if (!waiter.active) return;
      waiter.active = false;
      cache.waiters.delete(waiter);
      this.track(-1);
      if (measured) {
        this.lookupSums[index] += this.now() - waiter.arrived;
        if (expired) this.expired++;
      }
    };
  }
  private complete(
    cohort: DnsCohort,
    index: number,
    operation: string,
    cache: Cache,
  ) {
    cache.pending = false;
    const next = this.answers.get(this.key(cohort.region, operation)) ?? null;
    if (next !== cache.entry && this.measuring())
      this.counters[index].answerChanges++;
    cache.entry = next;
    cache.expires =
      this.now() +
      Math.max(
        cohort.ttlClampMinMs,
        Math.min(cohort.ttlClampMaxMs, this.config.answerTtlMs),
      );
    this.record(index, next, 3);
    const waiters = [...cache.waiters];
    cache.waiters.clear();
    for (const w of waiters) {
      if (!w.active) continue;
      w.active = false;
      this.track(-1);
      if (w.measured) this.lookupSums[index] += this.now() - w.arrived;
      if (this.now() < w.deadline) w.done(next);
      else if (w.measured) this.expired++;
    }
  }
  routingResult() {
    return {
      attemptRoutes: Object.fromEntries([...this.routes].sort()),
      reroutedRoots: this.rerouted.size,
    };
  }
  result(): DnsTelemetry {
    return {
      totalResolutions: this.total,
      cacheHits: this.hits,
      cacheMisses: this.misses,
      coalescedWaiters: this.coalesced,
      lookupDeadlineExpiries: this.expired,
      requestsSentToStaleAnswer: this.stale,
      authoritativeAnswerChanges: this.changes,
      perCohort: this.counters.map((c, i) => ({
        ...c,
        avgLookupMs: c.misses ? this.lookupSums[i] / c.misses : 0,
      })),
      timelineTruncated: this.dropped > 0,
      droppedTimelineEntries: this.dropped,
      timeline: this.timeline.map((r) => [...r]),
    };
  }
}
const count = z.number().int().min(0).max(2000000);
export const dnsTelemetrySchema = z.strictObject({
  totalResolutions: count,
  cacheHits: count,
  cacheMisses: count,
  coalescedWaiters: count,
  lookupDeadlineExpiries: count,
  requestsSentToStaleAnswer: count,
  authoritativeAnswerChanges: count,
  perCohort: z
    .array(
      z.strictObject({
        cohortId: z.string(),
        region: z.string(),
        hits: count,
        misses: count,
        staleRequests: count,
        answerChanges: count,
        avgLookupMs: z.number().finite().min(0).max(3780000),
      }),
    )
    .max(18),
  timelineTruncated: z.boolean(),
  droppedTimelineEntries: count,
  timeline: z
    .array(
      z.tuple([
        z.number().int().min(0).max(3780000),
        z.number().int().min(-1).max(17),
        z.number().int().min(-1).max(35),
        z.number().int().min(0).max(3),
      ]),
    )
    .max(64),
  timelineOmittedForBudget: z.literal(true).optional(),
});
