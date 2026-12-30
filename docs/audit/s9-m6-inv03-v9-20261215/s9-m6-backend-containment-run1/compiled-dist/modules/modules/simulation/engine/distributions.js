"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.nodeModel = nodeModel;
exports.compress = compress;
exports.combine = combine;
exports.makeWalker = makeWalker;
exports.phi = phi;
exports.toLogn = toLogn;
exports.cdf = cdf;
exports.quantile = quantile;
const catalog_1 = require("./catalog");
const routing_1 = require("./routing");
function nodeModel(n, st) {
    const S = (0, catalog_1.baseLatencyOf)(n), c = (0, catalog_1.serversOf)(n), rho = st.rho;
    let Wq = 0;
    if (n.type !== "client" && rho > 0 && S > 0) {
        const rc = Math.min(rho, 0.985);
        Wq = (S * Math.pow(rc, Math.sqrt(2 * (c + 1)) - 1)) / (c * (1 - rc));
        if (rho > 0.985)
            Wq += S * 25 * Math.min(1, (rho - 0.985) / 0.15);
    }
    const T = S + Wq;
    const sd = Math.sqrt(Math.pow(0.35 * S, 2) + Math.pow(1.25 * Wq, 2));
    return { S, Wq, T, sd, c, e: 1 - st.s };
}
function compress(list, max) {
    if (list.length <= max)
        return list;
    let lo = Infinity, hi = -Infinity;
    list.forEach((o) => {
        const v = Math.log(Math.max(0.1, o.m));
        if (v < lo)
            lo = v;
        if (v > hi)
            hi = v;
    });
    hi += 1e-9;
    const buckets = new Map();
    list.forEach((o) => {
        const b = Math.floor(((Math.log(Math.max(0.1, o.m)) - lo) / (hi - lo)) * (max - 1));
        const cur = buckets.get(b);
        const m2 = (o.v + o.m * o.m) * o.p;
        if (!cur)
            buckets.set(b, { p: o.p, mp: o.m * o.p, m2, okp: o.ok * o.p });
        else {
            cur.p += o.p;
            cur.mp += o.m * o.p;
            cur.m2 += m2;
            cur.okp += o.ok * o.p;
        }
    });
    const res = [];
    buckets.forEach((b) => {
        const m = b.mp / b.p;
        res.push({
            p: b.p,
            m,
            v: Math.max(0, b.m2 / b.p - m * m),
            ok: b.okp / b.p,
            seq: null,
        });
    });
    return res;
}
function combine(A, Bd, keepSeq, budget) {
    const res = [];
    const minP = keepSeq ? 0.002 : 1e-7;
    for (const a of A)
        for (const b of Bd) {
            budget.pair();
            const p = a.p * b.p;
            if (p < minP)
                continue;
            budget.list(res.length + 1);
            res.push({
                p,
                m: a.m + b.m,
                v: a.v + b.v,
                ok: a.ok * b.ok,
                seq: keepSeq ? a.seq.concat(b.seq) : null,
            });
        }
    budget.list(res.length);
    return keepSeq ? res : compress(res, 90);
}
function makeWalker(g, tables, model, keepSeq, budget) {
    const memo = new Map();
    function walk(id, kind, fromRegion) {
        budget.walk();
        const key = id + "|" + kind + "|" + fromRegion;
        if (!keepSeq && memo.has(key))
            return memo.get(key);
        const n = g.byId[id], reg = (0, catalog_1.regionOf)(n, fromRegion), m = model[id];
        const hop = fromRegion ? (0, catalog_1.rtt)(fromRegion, reg) : 0;
        const err = n.type === "replica" && kind === "w" ? 1 : m.e;
        let outs = [
            {
                p: 1,
                m: m.T + hop,
                v: m.sd * m.sd + Math.pow(0.08 * hop, 2),
                ok: 1 - err,
                seq: keepSeq ? [{ id, hop }] : null,
            },
        ];
        (tables[id][kind] || []).forEach((call) => {
            const dist = [];
            let pc = 0;
            call.forEach(({ to, p }) => {
                if (p <= 0)
                    return;
                pc += p;
                walk(to, (0, routing_1.leafKind)(g.byId[to], kind), reg).forEach((o) => {
                    budget.list(dist.length + 1);
                    dist.push({ p: p * o.p, m: o.m, v: o.v, ok: o.ok, seq: o.seq });
                });
            });
            if (pc < 1 - 1e-9)
                dist.push({ p: 1 - pc, m: 0, v: 0, ok: 1, seq: keepSeq ? [] : null });
            budget.list(dist.length);
            outs = combine(outs, dist, keepSeq, budget);
        });
        if (!keepSeq)
            memo.set(key, outs);
        return outs;
    }
    return walk;
}
function phi(z) {
    const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
    const y = 1 -
        ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
            t +
            0.254829592) *
            t *
            Math.exp(-x * x);
    return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
function toLogn(o) {
    const m = Math.max(o.m, 0.05);
    const s2 = Math.log(1 + Math.max(o.v, 1e-6) / (m * m));
    return {
        p: o.p,
        ok: o.ok,
        mu: Math.log(m) - s2 / 2,
        s: Math.sqrt(Math.max(s2, 1e-6)),
    };
}
function cdf(comps, x) {
    const lx = Math.log(x);
    let F = 0;
    for (const c of comps)
        F += c.p * phi((lx - c.mu) / c.s);
    return F;
}
function quantile(comps, q) {
    let lo = Math.log(0.05), hi = Math.log(1e7);
    for (let i = 0; i < 48; i++) {
        const mid = (lo + hi) / 2;
        if (cdf(comps, Math.exp(mid)) < q)
            lo = mid;
        else
            hi = mid;
    }
    return Math.exp((lo + hi) / 2);
}
