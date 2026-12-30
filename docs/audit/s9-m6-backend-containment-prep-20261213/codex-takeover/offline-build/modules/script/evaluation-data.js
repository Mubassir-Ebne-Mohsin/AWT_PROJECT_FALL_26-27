"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.evaluationDataText = exports.utilizationDidNotRise = exports.curveNeverImproves = exports.exactWait = void 0;
exports.erlangB = erlangB;
exports.erlangC = erlangC;
exports.modelWait = modelWait;
exports.buildEvaluationData = buildEvaluationData;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const compute_1 = require("../modules/simulation/engine/compute");
const distributions_1 = require("../modules/simulation/engine/distributions");
const simulate_1 = require("../modules/simulation/engine/simulate");
const timeline_1 = require("../modules/simulation/engine/timeline");
const templates_1 = require("../modules/simulation/engine/templates");
const learn_fixtures_1 = require("./learn-fixtures");
function erlangB(servers, offered) {
    let b = 1;
    for (let k = 1; k <= servers; k++)
        b = (offered * b) / (k + offered * b);
    return b;
}
function erlangC(servers, rho) {
    const b = erlangB(servers, servers * rho);
    return b / (1 - rho * (1 - b));
}
const exactWait = (servers, rho) => erlangC(servers, rho) / (servers * (1 - rho));
exports.exactWait = exactWait;
function modelWait(servers, rho, serviceMs = 10) {
    const node = { id: "n", type: "app", label: "n", x: 0, y: 0, props: { capacity: (servers * 1000) / serviceMs, latency: serviceMs } };
    const m = (0, distributions_1.nodeModel)(node, { load: { r: 0, w: 0, a: 0 }, peak: 0, cap: 0, rho, s: 1 });
    if (m.c !== servers)
        throw new Error(`Engine inferred ${m.c} servers, expected ${servers}`);
    return m.Wq / serviceMs;
}
const SERVERS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 50, 75, 100, 150, 200, 480];
const GRID_RHO = Array.from({ length: 19 }, (_, i) => Math.round((i + 1) * 5) / 100);
const DENSE_RHO = Array.from({ length: 94 }, (_, i) => Math.round((i + 5) * 1) / 100);
function erlangEvidence() {
    const grid = SERVERS.flatMap((servers) => GRID_RHO.map((rho) => {
        const exact = (0, exports.exactWait)(servers, rho), model = modelWait(servers, rho);
        return { servers, rho, exact, model, gap: model - exact, relativeError: exact > 0 ? (model - exact) / exact : null };
    }));
    let maxAbs = { value: 0, servers: 1, rho: 0.05, exact: 0, model: 0 };
    const bands = [0.01, 0.05, 0.2].map((minWaitShare) => ({ minWaitShare, points: 0, worstRelativeError: 0 }));
    let oneServerWorst = 0;
    for (const servers of SERVERS)
        for (const rho of DENSE_RHO) {
            const exact = (0, exports.exactWait)(servers, rho), model = modelWait(servers, rho);
            const gap = Math.abs(model - exact);
            if (gap > maxAbs.value)
                maxAbs = { value: gap, servers, rho, exact, model };
            for (const band of bands)
                if (exact >= band.minWaitShare) {
                    band.points += 1;
                    band.worstRelativeError = Math.max(band.worstRelativeError, gap / exact);
                }
            if (servers === 1)
                oneServerWorst = Math.max(oneServerWorst, exact > 0 ? gap / exact : gap);
        }
    const catalog = (0, templates_1.getCatalog)();
    const typical = catalog.components
        .filter((c) => c.capacity.kind === "finite" && c.latency > 0)
        .map((c) => {
        const capacity = c.capacity.value;
        const servers = Math.max(1, Math.round((capacity * c.latency) / 1000));
        return {
            type: c.type,
            label: c.label,
            serviceMs: c.latency,
            servers,
            rows: [0.5, 0.7, 0.8, 0.9, 0.95].map((rho) => {
                const exactMs = (0, exports.exactWait)(servers, rho) * c.latency, modelMs = modelWait(servers, rho, c.latency) * c.latency;
                return { rho, exactMs, modelMs, gapMs: modelMs - exactMs };
            }),
        };
    });
    return { servers: SERVERS, loads: GRID_RHO, grid, maxAbsoluteGap: maxAbs, bands, oneServerWorstRelativeError: oneServerWorst, typical };
}
function walk(actual, expected, path, acc) {
    const tagged = expected;
    if (tagged && typeof tagged === "object" && "$number" in tagged)
        return;
    if (typeof expected === "number") {
        if (typeof actual !== "number" || !Number.isFinite(actual))
            throw new Error("Port differs from the prototype at " + path);
        const abs = Math.abs(actual - expected);
        const rel = abs / Math.max(1e-12, Math.abs(expected));
        acc.values += 1;
        if (abs > acc.maxAbs) {
            acc.maxAbs = abs;
            acc.where = path;
        }
        if (rel > acc.maxRel && Math.abs(expected) > 1e-9)
            acc.maxRel = rel;
    }
    else if (Array.isArray(expected)) {
        if (!Array.isArray(actual) || actual.length !== expected.length)
            throw new Error("Port differs in length at " + path);
        expected.forEach((e, i) => walk(actual[i], e, `${path}[${i}]`, acc));
    }
    else if (expected && typeof expected === "object") {
        const a = actual;
        for (const key of Object.keys(expected))
            walk(a?.[key], expected[key], `${path}.${key}`, acc);
    }
}
function fidelityEvidence() {
    const reference = JSON.parse((0, node_fs_1.readFileSync)((0, node_path_1.resolve)(__dirname, "../../../../docs/contracts/reference-fixtures.json"), "utf8"));
    const acc = { values: 0, maxAbs: 0, maxRel: 0, where: "" };
    const perFixture = [];
    for (const fixture of reference.templates) {
        const before = acc.values;
        const { graph, traffic } = fixture.input;
        const plain = (v) => JSON.parse(JSON.stringify(v));
        walk(plain((0, simulate_1.simulate)(graph, traffic)), fixture.expected.simulation, fixture.id + ".simulation", acc);
        walk(plain((0, simulate_1.paths)(graph, traffic)), fixture.expected.paths, fixture.id + ".paths", acc);
        walk(plain((0, timeline_1.timeline)(graph, traffic)), fixture.expected.timeline, fixture.id + ".timeline", acc);
        const limits = (0, compute_1.calculate)({ kind: "limits", snapshot: { schemaVersion: 1, graph, traffic } }).output;
        if (limits?.kind !== "limits" || limits.state !== "found")
            throw new Error("Expected a found breaking point for " + fixture.id);
        walk(limits.failingRps, fixture.expected.limits.breakRps, fixture.id + ".limits.breakRps", acc);
        walk(plain(limits.curve), fixture.expected.limits.curve, fixture.id + ".limits.curve", acc);
        perFixture.push({ id: fixture.id, values: acc.values - before });
    }
    return { fixtures: reference.templates.length, valuesCompared: acc.values, largestAbsoluteDifference: acc.maxAbs, largestRelativeDifference: acc.maxRel, tolerance: { absolute: 1e-6, relative: 1e-6 }, perFixture };
}
const curveNeverImproves = (curve) => curve.every((p, i) => i === 0 || (p.p95 >= curve[i - 1].p95 - 1e-9 && p.err >= curve[i - 1].err - 1e-9 && p.maxRho >= curve[i - 1].maxRho - 1e-9));
exports.curveNeverImproves = curveNeverImproves;
const utilizationDidNotRise = (before, after) => after <= before + 1e-9;
exports.utilizationDidNotRise = utilizationDidNotRise;
function consistencyEvidence() {
    const checks = [
        { id: "deterministic", text: "The same design and traffic always give exactly the same result", results: [] },
        { id: "zero-load", text: "With no traffic every component is idle and every time stays finite", results: [] },
        { id: "monotone-load", text: "Along the load curve, p95, errors and the busiest component's utilization never fall as load rises", results: [] },
        { id: "breaking-point", text: "Just under the breaking point the goal is met; at the breaking point it is not", results: [] },
        { id: "more-replicas", text: "Doubling a component's replicas never raises its utilization", results: [] },
    ];
    const by = (id) => checks.find((c) => c.id === id);
    for (const t of (0, templates_1.getTemplates)()) {
        const design = { nodes: t.graph.nodes, edges: t.graph.edges };
        const record = (id, passed, detail) => by(id).results.push({ template: t.id, passed, detail });
        const a = (0, simulate_1.simulate)(design, t.traffic), b = (0, simulate_1.simulate)(design, t.traffic);
        record("deterministic", JSON.stringify(a) === JSON.stringify(b), "two runs compared field by field");
        const zero = (0, simulate_1.simulate)(design, t.traffic, { rps: 0 });
        const idle = zero.ok && zero.nodes.every((n) => n.status === "idle" && Number.isFinite(n.T) && n.rho === 0);
        record("zero-load", idle, zero.ok ? `${zero.nodes.length} components checked` : "invalid");
        const limits = (0, compute_1.calculate)({ kind: "limits", snapshot: { schemaVersion: 1, graph: t.graph, traffic: t.traffic } }).output;
        if (limits?.kind !== "limits" || limits.state !== "found")
            throw new Error("Expected a found breaking point for " + t.id);
        const curve = limits.curve;
        record("monotone-load", (0, exports.curveNeverImproves)(curve), `${curve.length} load levels checked`);
        const under = (0, simulate_1.simulate)(design, t.traffic, { rps: limits.passingRps }), over = (0, simulate_1.simulate)(design, t.traffic, { rps: limits.failingRps });
        record("breaking-point", under.ok && over.ok && under.sloMet === true && over.sloMet === false, `goal met at ${Math.round(limits.passingRps)} requests a second, not at ${Math.round(limits.failingRps)}`);
        let checked = 0, ok = true;
        for (const node of t.graph.nodes) {
            if (node.type === "client" || node.type === "worker")
                continue;
            const doubled = structuredClone(t.graph);
            const target = doubled.nodes.find((n) => n.id === node.id);
            const replicas = Number(target.props.replicas ?? 1);
            target.props.replicas = replicas * 2;
            const before = a.ok ? a.nodes.find((n) => n.id === node.id) : undefined;
            const after = (0, simulate_1.simulate)({ nodes: doubled.nodes, edges: doubled.edges }, t.traffic);
            const next = after.ok ? after.nodes.find((n) => n.id === node.id) : undefined;
            if (before && next) {
                checked += 1;
                if (!(0, exports.utilizationDidNotRise)(before.rho, next.rho))
                    ok = false;
            }
        }
        record("more-replicas", ok && checked > 0, `${checked} components checked`);
    }
    return checks.map((c) => ({ ...c, passed: c.results.every((r) => r.passed) }));
}
function buildEvaluationData() {
    return {
        note: "Generated from the real engine by `pnpm fixtures:evaluation`. Do not edit by hand.",
        engineVersion: (0, templates_1.getCatalog)().engineVersion,
        erlang: erlangEvidence(),
        fidelity: fidelityEvidence(),
        consistency: consistencyEvidence(),
    };
}
const destination = (0, node_path_1.resolve)(__dirname, "../../../../web/src/lib/evaluation-data.json");
const evaluationDataText = () => JSON.stringify(buildEvaluationData(), null, 2) + "\n";
exports.evaluationDataText = evaluationDataText;
if (require.main === module) {
    const output = (0, exports.evaluationDataText)();
    if (process.argv.includes("--check")) {
        if (!(0, learn_fixtures_1.fixturesMatch)(JSON.parse((0, node_fs_1.readFileSync)(destination, "utf8")), JSON.parse(output)))
            throw new Error("Evaluation data is stale: run pnpm fixtures:evaluation");
        console.log("Evaluation data matches the engine");
    }
    else {
        (0, node_fs_1.writeFileSync)(destination, output);
        console.log("Wrote evaluation data");
    }
}
