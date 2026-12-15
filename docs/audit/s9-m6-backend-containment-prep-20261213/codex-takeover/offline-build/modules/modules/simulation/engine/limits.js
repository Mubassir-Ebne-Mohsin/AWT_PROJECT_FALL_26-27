"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findLimits = findLimits;
const result_schema_1 = require("../../../common/contracts/phase2/result.schema");
const simulate_1 = require("./simulate");
const catalog_1 = require("./catalog");
const timeline_1 = require("./timeline");
const wire_1 = require("./wire");
const budget_1 = require("./budget");
function findLimits(design, input, budget = new budget_1.WorkBudget()) {
    const traffic = (0, catalog_1.normTraffic)(input || design.traffic);
    let maximumTestedRps = 1;
    const run = (rps, shedding = true) => {
        if (shedding)
            maximumTestedRps = Math.max(maximumTestedRps, rps);
        return (0, timeline_1.successful)((0, simulate_1.simulate)(design, traffic, { rps, shedding, budget }));
    };
    const broken = (rps) => {
        const s = run(rps);
        return { b: !s.sloMet, s };
    };
    const demand = run(100, false);
    const order = demand.nodes
        .filter((n) => n.type !== "client" && n.rho > 0)
        .map((n) => ({
        id: n.id,
        label: n.label,
        type: n.type,
        satRps: 100 / n.rho,
    }))
        .sort((a, b) => a.satRps - b.satRps);
    const wireOrder = order.map((n) => ({ ...n, satRps: (0, wire_1.bounded)(n.satRps) }));
    const current = run(traffic.rps);
    const curve = (maximum) => Array.from({ length: 45 }, (_, i) => {
        const rps = Math.max(1, Math.min(budget_1.ENGINE_BOUNDS.maximumRps, (maximum * i) / 44));
        const s = run(rps);
        return {
            rps,
            p50: s.p50,
            p95: s.p95,
            p99: s.p99,
            err: s.errorRate,
            maxRho: s.maxRho,
        };
    });
    const base = {
        kind: "limits",
        minimumTestedRps: 1,
        current: (0, wire_1.toSummary)(current),
        order: wireOrder,
        orderLabel: "predicted saturation under unshed demand",
    };
    const floor = broken(1);
    if (floor.b) {
        const points = curve(Math.max(traffic.rps * 1.3, 100));
        return result_schema_1.limitsOutputSchema.parse({
            ...base,
            state: "failsAtMinimumLoad",
            lowerThreshold: "unknown",
            headroom: null,
            maximumTestedRps,
            searchIterations: 0,
            cause: floor.s.p95 > traffic.sloP95 ? "latency" : "errors",
            at: (0, wire_1.toSummary)(floor.s),
            firstId: floor.s.bottleneck?.id ?? null,
            curve: points,
        });
    }
    let lo = 1, hi = Math.min(budget_1.ENGINE_BOUNDS.maximumRps, Math.max(traffic.rps, 50));
    let high = broken(hi);
    while (!high.b && hi < budget_1.ENGINE_BOUNDS.maximumRps) {
        lo = hi;
        hi = Math.min(budget_1.ENGINE_BOUNDS.maximumRps, hi * 2);
        high = broken(hi);
    }
    if (!high.b) {
        const points = curve(Math.min(budget_1.ENGINE_BOUNDS.maximumRps, traffic.rps * 4));
        return result_schema_1.limitsOutputSchema.parse({
            ...base,
            state: "notReachedWithinRange",
            maximumTestedRps,
            searchIterations: 0,
            cause: null,
            at: null,
            firstId: order[0]?.id ?? null,
            headroom: traffic.rps > 0 ? hi / traffic.rps : null,
            headroomIsLowerBound: true,
            curve: points,
        });
    }
    for (let i = 0; i < budget_1.ENGINE_BOUNDS.searchIterations; i++) {
        const mid = Math.sqrt(lo * hi);
        if (broken(mid).b)
            hi = mid;
        else
            lo = mid;
    }
    const at = run(hi);
    const latencyBad = at.p95 > traffic.sloP95, errorsBad = at.errorRate > traffic.errorBudget;
    const points = curve(Math.max(hi * 1.6, traffic.rps * 1.25));
    return result_schema_1.limitsOutputSchema.parse({
        ...base,
        state: "found",
        maximumTestedRps,
        searchIterations: budget_1.ENGINE_BOUNDS.searchIterations,
        passingRps: lo,
        failingRps: hi,
        cause: latencyBad && errorsBad ? "both" : latencyBad ? "latency" : "errors",
        at: (0, wire_1.toSummary)(at),
        firstId: at.bottleneck?.id ?? order[0]?.id ?? null,
        curve: points,
        headroom: (0, wire_1.bounded)(traffic.rps > 0 ? hi / traffic.rps : Infinity),
    });
}
