"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dnsTelemetrySchema = exports.DnsFailover = void 0;
const zod_1 = require("zod");
const random_1 = require("../random");
class DnsFailover {
    config;
    input;
    now;
    schedule;
    available;
    applicationRoute;
    track;
    health = new Map();
    answers = new Map();
    caches = new Map();
    counters;
    lookupSums;
    total = 0;
    hits = 0;
    misses = 0;
    coalesced = 0;
    expired = 0;
    stale = 0;
    changes = 0;
    timeline = [];
    dropped = 0;
    routes = new Map();
    rerouted = new Set();
    constructor(config, input, now, schedule, available, applicationRoute, track) {
        this.config = config;
        this.input = input;
        this.now = now;
        this.schedule = schedule;
        this.available = available;
        this.applicationRoute = applicationRoute;
        this.track = track;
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
    get end() {
        return this.input.workload.warmupMs + this.input.workload.durationMs;
    }
    get stop() {
        return this.end + this.input.workload.drainMs;
    }
    measuring() {
        return this.now() >= this.input.workload.warmupMs && this.now() < this.end;
    }
    key(a, b) {
        return a + ">" + b;
    }
    select(r) {
        const candidates = [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds].filter((id) => this.health.get(id)?.healthy);
        if (r.policy === "nearest_healthy") {
            const distance = (id) => {
                const region = this.input.nodes.find((n) => n.id === id).region;
                const mean = (from, to) => {
                    const d = this.input.network.find((l) => l.from === from && l.to === to).oneWayDelay;
                    return d.kind === "constant" ? d.valueMs : d.meanMs;
                };
                return mean(r.originRegion, region) + mean(region, r.originRegion);
            };
            candidates.sort((a, b) => distance(a) - distance(b) || (a < b ? -1 : a > b ? 1 : 0));
        }
        return candidates[0] ?? null;
    }
    record(scope, entry, reason) {
        if (!this.measuring())
            return;
        const row = [
            Math.floor(this.now()),
            scope,
            entry === null ? -1 : this.input.nodes.findIndex((n) => n.id === entry),
            reason,
        ];
        if (this.timeline.length < 64)
            this.timeline.push(row);
        else
            this.dropped++;
    }
    probe() {
        for (const [id, h] of this.health) {
            if (this.available(id)) {
                h.bad = 0;
                h.good++;
                if (h.good >= this.config.healthyThreshold)
                    h.healthy = true;
            }
            else {
                h.good = 0;
                h.bad++;
                if (h.bad >= this.config.unhealthyThreshold)
                    h.healthy = false;
            }
        }
        for (const r of this.input.routing) {
            const key = this.key(r.originRegion, r.operationId), old = this.answers.get(key) ?? null, next = this.select(r);
            if (old !== next) {
                this.answers.set(key, next);
                if (this.measuring())
                    this.changes++;
                this.record(-1, next, old !== null && !this.health.get(old)?.healthy ? 1 : 2);
            }
        }
        if (this.now() + this.config.authoritativeHealthCheckMs < this.end)
            this.schedule(this.now() + this.config.authoritativeHealthCheckMs, 2, () => this.probe());
    }
    resolve(region, operation, root, deadline, measured, done) {
        const cohort = (0, random_1.choose)(this.config.cohorts.filter((c) => c.region === region), (c) => c.shareBps, (0, random_1.uniform)(this.input.seed, "v2:dns-cohort", root)), index = this.config.cohorts.indexOf(cohort), cache = this.caches.get(this.key(cohort.id, operation));
        const deliver = (entry) => {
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
                const route = this.input.routing.find((r) => r.originRegion === region && r.operationId === operation);
                if (selected !== null && selected !== route.primaryEntryNodeId)
                    this.rerouted.add(root);
            }
            done(selected);
        };
        if (measured)
            this.total++;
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
            if (cache.pending)
                this.coalesced++;
        }
        const waiter = {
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
            const at = this.now() +
                (0, random_1.sample)(this.config.lookupDelay, this.input.seed, "v2:dns-lookup", cohort.id, operation, serial);
            if (at <= this.stop)
                this.schedule(at, 2, () => this.complete(cohort, index, operation, cache));
        }
        return (expired) => {
            if (!waiter.active)
                return;
            waiter.active = false;
            cache.waiters.delete(waiter);
            this.track(-1);
            if (measured) {
                this.lookupSums[index] += this.now() - waiter.arrived;
                if (expired)
                    this.expired++;
            }
        };
    }
    complete(cohort, index, operation, cache) {
        cache.pending = false;
        const next = this.answers.get(this.key(cohort.region, operation)) ?? null;
        if (next !== cache.entry && this.measuring())
            this.counters[index].answerChanges++;
        cache.entry = next;
        cache.expires =
            this.now() +
                Math.max(cohort.ttlClampMinMs, Math.min(cohort.ttlClampMaxMs, this.config.answerTtlMs));
        this.record(index, next, 3);
        const waiters = [...cache.waiters];
        cache.waiters.clear();
        for (const w of waiters) {
            if (!w.active)
                continue;
            w.active = false;
            this.track(-1);
            if (w.measured)
                this.lookupSums[index] += this.now() - w.arrived;
            if (this.now() < w.deadline)
                w.done(next);
            else if (w.measured)
                this.expired++;
        }
    }
    routingResult() {
        return {
            attemptRoutes: Object.fromEntries([...this.routes].sort()),
            reroutedRoots: this.rerouted.size,
        };
    }
    result() {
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
exports.DnsFailover = DnsFailover;
const count = zod_1.z.number().int().min(0).max(2000000);
exports.dnsTelemetrySchema = zod_1.z.strictObject({
    totalResolutions: count,
    cacheHits: count,
    cacheMisses: count,
    coalescedWaiters: count,
    lookupDeadlineExpiries: count,
    requestsSentToStaleAnswer: count,
    authoritativeAnswerChanges: count,
    perCohort: zod_1.z
        .array(zod_1.z.strictObject({
        cohortId: zod_1.z.string(),
        region: zod_1.z.string(),
        hits: count,
        misses: count,
        staleRequests: count,
        answerChanges: count,
        avgLookupMs: zod_1.z.number().finite().min(0).max(3780000),
    }))
        .max(18),
    timelineTruncated: zod_1.z.boolean(),
    droppedTimelineEntries: count,
    timeline: zod_1.z
        .array(zod_1.z.tuple([
        zod_1.z.number().int().min(0).max(3780000),
        zod_1.z.number().int().min(-1).max(17),
        zod_1.z.number().int().min(-1).max(35),
        zod_1.z.number().int().min(0).max(3),
    ]))
        .max(64),
    timelineOmittedForBudget: zod_1.z.literal(true).optional(),
});
