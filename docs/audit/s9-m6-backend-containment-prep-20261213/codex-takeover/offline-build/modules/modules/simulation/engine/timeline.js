"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.successful = successful;
exports.shapeFactor = shapeFactor;
exports.timeline = timeline;
const catalog_1 = require("./catalog");
const graph_1 = require("./graph");
const simulate_1 = require("./simulate");
const budget_1 = require("./budget");
function successful(s) {
    if (!s.ok)
        throw new budget_1.EngineFault("COMPUTE_FAILED", "Design is not runnable");
    return s;
}
function shapeFactor(shape, t, B) {
    if (shape === "ramp")
        return 0.15 + (B - 0.15) * t;
    if (shape === "spike") {
        const spike = (c) => Math.max(0, 1 - Math.abs(t - c) / 0.05);
        return (Math.min(1, t / 0.08) * (1 + (B - 1) * Math.max(spike(0.32), spike(0.7))));
    }
    const bump = Math.max(0, 1 - Math.abs(t - 0.5) / 0.07);
    return Math.min(1, t / 0.1) * (1 + (B - 1) * bump);
}
function timeline(design, trafficIn, budget = new budget_1.WorkBudget()) {
    const traffic = (0, catalog_1.normTraffic)(trafficIn || design.traffic);
    if (!(0, graph_1.validate)(design).ok)
        return [];
    const rnd = (0, catalog_1.mulberry32)((0, catalog_1.hashStr)((0, catalog_1.designKey)(design, traffic)));
    const N = 48, pts = [];
    const flat = Object.assign({}, traffic, { burst: 1 });
    for (let i = 0; i < N; i++) {
        const t = i / (N - 1);
        const rps = traffic.rps *
            shapeFactor(traffic.shape, t, traffic.burst) *
            (1 + (rnd() - 0.5) * 0.05);
        const s = successful((0, simulate_1.simulate)(design, flat, { rps: Math.max(0, rps), budget }));
        pts.push({
            t: t * traffic.durationMin,
            rps,
            p95: s.p95 * (1 + (rnd() - 0.5) * 0.07),
            err: s.errorRate,
        });
    }
    return pts;
}
