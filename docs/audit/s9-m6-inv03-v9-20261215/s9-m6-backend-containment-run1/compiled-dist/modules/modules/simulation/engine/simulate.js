"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.queueStats = queueStats;
exports.simulate = simulate;
exports.paths = paths;
const types_1 = require("./types");
const catalog_1 = require("./catalog");
const graph_1 = require("./graph");
const routing_1 = require("./routing");
const distributions_1 = require("./distributions");
const budget_1 = require("./budget");
function queueStats(design, g, P, traffic) {
    const D = traffic.durationMin * 60;
    return design.nodes
        .filter((n) => n.type === "queue")
        .map((q) => {
        const l = P.L[q.id], s = P.st[q.id].s;
        const arrival = (l.w + l.a) * s, peakArrival = (l.w * P.B + l.a) * s;
        const workers = g.out[q.id]
            .map((id) => g.byId[id])
            .filter((k) => k.type === "worker");
        const drain = workers.reduce((t, w) => t + (0, catalog_1.capacityOf)(w), 0);
        const maxDepth = (0, catalog_1.num)((0, catalog_1.propsOf)(q).maxDepth, 500000);
        let backlog = 0, lag = 0, overflow = 0, state = "clear";
        if (!(arrival > 0))
            state = "idle";
        else if (drain < arrival) {
            backlog = (arrival - drain) * D;
            lag = drain > 0 ? backlog / drain : Infinity;
            state = "growing";
            overflow = Math.max(0, backlog - maxDepth) / (arrival * D);
        }
        else if (drain < peakArrival) {
            backlog = (peakArrival - drain) * catalog_1.BURST_SECONDS;
            lag = backlog / drain;
            state = "absorbing";
        }
        return {
            id: q.id,
            label: q.label,
            arrival,
            peakArrival,
            drain,
            backlog,
            lag,
            overflow: Math.min(1, overflow),
            maxDepth,
            state,
            syncShare: 0,
        };
    });
}
function simulate(design, trafficIn, opts = {}) {
    opts = opts || {};
    const traffic = (0, catalog_1.normTraffic)(trafficIn || design.traffic);
    const R = opts.rps !== undefined ? Math.max(0, opts.rps) : traffic.rps;
    const shedding = opts.shedding !== false;
    const validation = (0, graph_1.validate)(design);
    if (!validation.ok)
        return { ok: false, validation, rps: R, traffic };
    const g = (0, graph_1.graph)(design);
    const order = (0, graph_1.topoOrder)(design.nodes, g.out, g.inn);
    const tables = (0, routing_1.routingTables)(design, g);
    const P = (0, routing_1.propagate)(design, g, tables, order, traffic, R, shedding);
    const model = (0, types_1.dict)();
    design.nodes.forEach((n) => {
        model[n.id] = (0, distributions_1.nodeModel)(n, P.st[n.id]);
    });
    const clients = design.nodes.filter((n) => n.type === "client");
    const shareTot = clients.reduce((s, c) => s + Math.max(0, (0, catalog_1.num)((0, catalog_1.propsOf)(c).share, 1)), 0) || 1;
    const walk = (0, distributions_1.makeWalker)(g, tables, model, false, opts.budget ?? new budget_1.WorkBudget());
    const rawComps = [];
    clients.forEach((c) => {
        const sh = Math.max(0, (0, catalog_1.num)((0, catalog_1.propsOf)(c).share, 1)) / shareTot;
        [
            ["r", traffic.readRatio],
            ["w", 1 - traffic.readRatio],
        ].forEach(([kind, kp]) => {
            if (kp <= 0)
                return;
            walk(c.id, kind, null).forEach((o) => rawComps.push({ p: sh * kp * o.p, m: o.m, v: o.v, ok: o.ok }));
        });
    });
    const ptot = rawComps.reduce((s, c) => s + c.p, 0) || 1;
    const comps = rawComps.map((c) => (0, distributions_1.toLogn)(Object.assign({}, c, { p: c.p / ptot })));
    const mean = comps.length
        ? comps.reduce((s, c) => s + c.p * Math.exp(c.mu + (c.s * c.s) / 2), 0)
        : 0;
    const p50 = comps.length ? (0, distributions_1.quantile)(comps, 0.5) : 0;
    const p95 = comps.length ? (0, distributions_1.quantile)(comps, 0.95) : 0;
    const p99 = comps.length ? (0, distributions_1.quantile)(comps, 0.99) : 0;
    let okWithinTimeout = 0;
    comps.forEach((c) => {
        okWithinTimeout += c.p * c.ok * (0, distributions_1.phi)((Math.log(catalog_1.TIMEOUT_MS) - c.mu) / c.s);
    });
    let errorRate = 1 - okWithinTimeout;
    const queues = queueStats(design, g, P, traffic);
    queues.forEach((q) => {
        q.syncShare = R > 0 ? P.L[q.id].w / R : 0;
        errorRate += q.syncShare * q.overflow;
    });
    errorRate = Math.max(0, Math.min(1, errorRate));
    const eff = (0, types_1.dict)();
    order.forEach((id) => {
        const n = g.byId[id];
        if (n.type === "cdn") {
            const par = g.inn[id][0];
            eff[id] = par ? eff[par] : "us-east";
        }
        else
            eff[id] = (0, catalog_1.regionOf)(n, null);
    });
    const nodes = design.nodes.map((n) => {
        const s = P.st[n.id], m = model[n.id], l = s.load;
        const visit = R > 0 ? (l.r + l.w) / R : 0;
        const status = n.type === "client" ? "idle" : (0, catalog_1.statusOf)(s.rho, s.peak);
        return {
            id: n.id,
            type: n.type,
            label: n.label,
            region: eff[n.id],
            reads: l.r,
            writes: l.w,
            async: l.a,
            peak: s.peak,
            cap: s.cap,
            rho: s.rho,
            status,
            background: n.type !== "client" && l.r + l.w === 0 && l.a > 0,
            T: m.T,
            S: m.S,
            Wq: m.Wq,
            servers: n.type === "client" ? null : m.c,
            errors: n.type === "replica" && l.w > 0 ? Math.max(m.e, 1) : m.e,
            visit,
            contribution: visit * m.T,
            satRps: s.rho > 0 ? R / s.rho : Infinity,
        };
    });
    const byRho = (a, b) => b.rho - a.rho;
    const live = nodes.filter((n) => n.type !== "client" && n.peak > 0);
    const syncTop = live.filter((n) => !n.background).sort(byRho)[0] || null;
    const bgTop = live.filter((n) => n.background).sort(byRho)[0] || null;
    const bottleneck = syncTop && syncTop.rho >= 0.5
        ? syncTop
        : bgTop && bgTop.rho >= 1
            ? bgTop
            : null;
    const maxRho = live.reduce((m, n) => Math.max(m, n.rho), 0);
    const backgroundIssues = live
        .filter((n) => n.background && n.rho >= 1)
        .map((n) => ({
        id: n.id,
        label: n.label,
        rho: n.rho,
        dropped: 1 - 1 / n.rho,
    }));
    const sloMet = p95 <= traffic.sloP95 && errorRate <= traffic.errorBudget;
    let verdict = "pass";
    if (!sloMet)
        verdict = "fail";
    else if (maxRho >= catalog_1.STATUS.ok ||
        p95 > traffic.sloP95 * 0.8 ||
        queues.some((q) => q.state === "growing"))
        verdict = "strained";
    const crossRegion = [];
    (design.edges || []).forEach((e) => {
        const a = g.byId[e.from], b = g.byId[e.to];
        if (!a || !b || b.type === "cdn")
            return;
        const ra = eff[e.from], rb = eff[e.to];
        if (ra !== rb && (P.F[e.from + ">" + e.to] || 0) > 0)
            crossRegion.push({
                from: e.from,
                to: e.to,
                fromRegion: ra,
                toRegion: rb,
                rtt: (0, catalog_1.rtt)(ra, rb),
                flow: P.F[e.from + ">" + e.to],
            });
    });
    return {
        ok: true,
        validation,
        traffic,
        rps: R,
        peakRps: R * traffic.burst,
        p50,
        p95,
        p99,
        mean,
        errorRate,
        throughput: R * (1 - errorRate),
        sloMet,
        verdict,
        nodes,
        byId: nodes.reduce((acc, n) => {
            acc[n.id] = n;
            return acc;
        }, (0, types_1.dict)()),
        bottleneck,
        maxRho,
        queues,
        backgroundIssues,
        flows: P.F,
        crossRegion,
    };
}
function paths(design, trafficIn, opts = {}) {
    opts = opts || {};
    const traffic = (0, catalog_1.normTraffic)(trafficIn || design.traffic);
    const v = (0, graph_1.validate)(design);
    if (!v.ok)
        return [];
    const R = opts.rps !== undefined ? opts.rps : traffic.rps;
    const g = (0, graph_1.graph)(design);
    const order = (0, graph_1.topoOrder)(design.nodes, g.out, g.inn);
    const tables = (0, routing_1.routingTables)(design, g);
    const P = (0, routing_1.propagate)(design, g, tables, order, traffic, R, true);
    const model = (0, types_1.dict)();
    design.nodes.forEach((n) => {
        model[n.id] = (0, distributions_1.nodeModel)(n, P.st[n.id]);
    });
    const walk = (0, distributions_1.makeWalker)(g, tables, model, true, opts.budget ?? new budget_1.WorkBudget());
    const clients = design.nodes.filter((n) => n.type === "client");
    const shareTot = clients.reduce((s, c) => s + Math.max(0, (0, catalog_1.num)((0, catalog_1.propsOf)(c).share, 1)), 0) || 1;
    const out = [];
    clients.forEach((c) => {
        const sh = Math.max(0, (0, catalog_1.num)((0, catalog_1.propsOf)(c).share, 1)) / shareTot;
        [
            ["r", traffic.readRatio, "Read"],
            ["w", 1 - traffic.readRatio, "Write"],
        ].forEach(([kind, kp, kindLabel]) => {
            if (kp <= 0)
                return;
            walk(c.id, kind, null).forEach((o) => out.push({
                kind: kindLabel,
                p: sh * kp * o.p,
                mean: o.m,
                p95: Math.exp((0, distributions_1.toLogn)(o).mu + 1.645 * (0, distributions_1.toLogn)(o).s),
                ok: o.ok,
                seq: o.seq,
            }));
        });
    });
    const merged = new Map();
    out.forEach((o) => {
        const key = o.kind + ":" + o.seq.map((x) => x.id).join(">");
        const cur = merged.get(key);
        if (!cur)
            merged.set(key, Object.assign({}, o));
        else {
            const p = cur.p + o.p;
            cur.mean = (cur.mean * cur.p + o.mean * o.p) / p;
            cur.p95 = Math.max(cur.p95, o.p95);
            cur.p = p;
        }
    });
    return Array.from(merged.values())
        .sort((a, b) => b.p - a.p)
        .slice(0, opts.limit || 6)
        .map((o) => Object.assign(o, {
        steps: o.seq.map((x) => ({
            id: x.id,
            label: g.byId[x.id].label,
            type: g.byId[x.id].type,
            hop: x.hop,
            T: model[x.id].T,
        })),
    }));
}
