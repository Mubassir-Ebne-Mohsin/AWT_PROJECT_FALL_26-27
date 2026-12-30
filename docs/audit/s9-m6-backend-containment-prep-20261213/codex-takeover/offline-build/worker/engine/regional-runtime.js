"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RegionalRuntime = void 0;
const component_resources_1 = require("./component-resources");
const random_1 = require("./random");
class RegionalRuntime {
    input;
    now;
    schedule;
    changed;
    track;
    failed = new Set();
    observedFailed = new Set();
    links = new Map();
    states = new Map();
    stopped = false;
    reroutedRoots = new Set();
    routeCounts = new Map();
    transportSequence = 0;
    phases = [];
    constructor(input, now, schedule, changed, track) {
        this.input = input;
        this.now = now;
        this.schedule = schedule;
        this.changed = changed;
        this.track = track;
        for (const n of input.network)
            this.links.set(n.from + ">" + n.to, {
                pool: new component_resources_1.SharedBandwidth((n.bandwidthMbps * 1000000) / 8 / 1000, now, (at, fn) => schedule(at, 1, fn)),
                transfers: 0,
                bytes: 0,
                pending: 0,
            });
        for (const r of input.routing) {
            const key = this.key(r.originRegion, r.operationId);
            this.states.set(key, {
                entry: this.choose(r),
                initialEntry: this.choose(r),
                epoch: 0,
            });
        }
        this.phases.push({ atMs: 0, phase: "healthy" });
        if (input.outage) {
            const o = input.outage, start = input.workload.warmupMs + o.startMs, end = start + o.durationMs;
            schedule(start, 0, () => {
                this.stopped = true;
                o.affectedNodeIds.forEach((id) => this.failed.add(id));
                this.phases.push({ atMs: o.startMs, phase: "undetected_outage" });
                changed(o.affectedNodeIds, true);
                this.observe(false);
            });
            schedule(end, 0, () => {
                this.stopped = false;
                o.affectedNodeIds.forEach((id) => this.failed.delete(id));
                this.phases.push({
                    atMs: o.startMs + o.durationMs,
                    phase: "recovering",
                });
                changed(o.affectedNodeIds, false);
                this.observe(true);
            });
        }
    }
    key(origin, op) {
        return origin + ">" + op;
    }
    choose(r) {
        const candidates = [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds].filter((id) => !this.observedFailed.has(id));
        if (r.policy === "nearest_healthy")
            candidates.sort((a, b) => this.distance(r.originRegion, a) - this.distance(r.originRegion, b) ||
                (a < b ? -1 : a > b ? 1 : 0));
        return candidates[0] ?? null;
    }
    distance(origin, id) {
        const region = this.input.nodes.find((n) => n.id === id).region;
        const mean = (a, b) => {
            const d = this.input.network.find((n) => n.from === a && n.to === b).oneWayDelay;
            return d.kind === "constant" ? d.valueMs : d.meanMs;
        };
        return mean(origin, region) + mean(region, origin);
    }
    observe(recovered) {
        for (const r of this.input.routing) {
            const key = this.key(r.originRegion, r.operationId), state = this.states.get(key), epoch = ++state.epoch;
            this.schedule(this.now() + r.detectionMs, 2, () => {
                if (state.epoch !== epoch || this.stopped === recovered)
                    return;
                const affected = new Set(this.input.outage.affectedNodeIds);
                const candidates = [r.primaryEntryNodeId, ...r.fallbackEntryNodeIds];
                const observed = new Set(recovered ? [] : [...affected]);
                this.phases.push({
                    atMs: this.now() - this.input.workload.warmupMs,
                    phase: recovered ? "recovery_detected" : "switching",
                    route: key,
                    entry: state.entry,
                });
                this.schedule(this.now() + (recovered ? r.failbackMs : r.switchMs), 2, () => {
                    if (state.epoch !== epoch || this.stopped === recovered)
                        return;
                    const old = this.observedFailed;
                    this.observedFailed = observed;
                    const selected = this.choose(r);
                    this.observedFailed = old;
                    const previous = state.entry;
                    if (!recovered || r.returnOnRecovery || state.entry === null)
                        state.entry = selected;
                    else if (!candidates.includes(state.entry))
                        state.entry = selected;
                    this.phases.push({
                        atMs: this.now() - this.input.workload.warmupMs,
                        phase: recovered
                            ? "recovered"
                            : state.entry === previous
                                ? "route_unchanged"
                                : "rerouted",
                        route: key,
                        entry: state.entry,
                    });
                });
            });
        }
    }
    available(id) {
        return !this.failed.has(id);
    }
    route(origin, operation, root, measured) {
        const key = this.key(origin, operation), state = this.states.get(key);
        if (measured) {
            const counter = key + ">" + String(state.entry);
            this.routeCounts.set(counter, (this.routeCounts.get(counter) ?? 0) + 1);
            if (state.entry && state.entry !== state.initialEntry)
                this.reroutedRoots.add(root);
        }
        return state.entry;
    }
    transfer(from, to, bytes, key, done) {
        const definition = this.input.network.find((n) => n.from === from && n.to === to);
        const link = this.links.get(from + ">" + to);
        const serial = ++this.transportSequence;
        link.transfers++;
        link.bytes += bytes;
        link.pending++;
        this.track(1);
        link.pool.add(bytes, () => {
            const delay = (0, random_1.sample)(definition.oneWayDelay, this.input.seed, "network", key, from, to);
            this.schedule(this.now() + delay, 1, () => {
                link.pending--;
                this.track(-1);
                done();
            });
        });
        return serial;
    }
    result() {
        return {
            phases: this.phases,
            reroutedRoots: this.reroutedRoots.size,
            attemptRoutes: Object.fromEntries([...this.routeCounts].sort()),
            links: [...this.links].map(([pair, l]) => ({
                pair,
                transfers: l.transfers,
                bytes: l.bytes,
                pending: l.pending,
                activeSerializations: l.pool.active,
            })),
        };
    }
}
exports.RegionalRuntime = RegionalRuntime;
