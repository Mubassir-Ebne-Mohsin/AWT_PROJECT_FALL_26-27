"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.learnFixturesText = void 0;
exports.buildLearnFixtures = buildLearnFixtures;
exports.fixturesMatch = fixturesMatch;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const simulate_1 = require("../modules/simulation/engine/simulate");
const distributions_1 = require("../modules/simulation/engine/distributions");
const catalog_1 = require("../modules/simulation/engine/catalog");
const traffic = (t) => ({ preset: "custom", rps: 500, burst: 1.5, readRatio: 1, sloP95: 300, errorBudget: 0.01, durationMin: 10, shape: "steady", ...t });
const node = (id, type, props = {}) => ({ id, type, label: id, x: 0, y: 0, props: props });
const chain = (nodes, edges) => ({ nodes, edges: edges.map(([from, to], i) => ({ id: "e" + i, from, to })) });
const run = (design, t) => {
    const s = (0, simulate_1.simulate)(design, t);
    if (!s.ok)
        throw new Error("Learn fixture design is invalid: " + JSON.stringify(s.validation));
    return s;
};
const pick = (s, id) => {
    const n = s.nodes.find((x) => x.id === id);
    return { peak: n.peak, cap: n.cap, rho: n.rho, status: n.status, S: n.S, Wq: n.Wq, T: n.T, servers: n.servers, reads: n.reads, writes: n.writes, async: n.async };
};
function buildLearnFixtures() {
    const cases = {
        utilization: [],
        queues: [],
        percentiles: [],
        caching: [],
        replicas: [],
        loadBalancing: [],
        cdn: [],
        regions: [],
    };
    for (const rps of [0, 50, 300, 500, 800, 1000, 3000])
        for (const burst of [1, 1.5, 3])
            for (const replicas of [1, 2, 4])
                for (const [capacity, latency] of [[600, 22]]) {
                    const s = run(chain([node("c", "client"), node("a", "app", { replicas, capacity, latency })], [["c", "a"]]), traffic({ rps, burst }));
                    cases.utilization.push({ input: { rps, burst, replicas, capacity, latency }, expected: pick(s, "a") });
                }
    for (const rps of [100, 500, 2000])
        for (const burst of [1, 2, 4])
            for (const workers of [1, 2, 8])
                for (const maxDepth of [1000, 500000]) {
                    const s = run(chain([node("c", "client"), node("a", "app", { replicas: 30 }), node("q", "queue", { maxDepth }), node("w", "worker", { replicas: workers })], [["c", "a"], ["a", "q"], ["q", "w"]]), traffic({ rps, burst, readRatio: 0 }));
                    const q = s.queues.find((x) => x.id === "q");
                    cases.queues.push({ input: { rps, burst, workers, maxDepth, durationMin: 10 }, expected: { arrival: q.arrival, peakArrival: q.peakArrival, drain: q.drain, backlog: q.backlog, lag: q.lag === Infinity ? "Infinity" : q.lag, overflow: q.overflow, state: q.state } });
                }
    for (const [fast, slow] of [[20, 400], [20, 200], [50, 1000]])
        for (const share of [0, 0.01, 0.03, 0.05, 0.1, 0.2, 0.5, 1]) {
            const part = (p, m) => (0, distributions_1.toLogn)({ p, m, v: Math.pow(0.35 * m, 2), ok: 1 });
            const comps = [part(1 - share, fast), part(share, slow)].filter((c) => c.p > 0);
            cases.percentiles.push({ input: { fast, slow, share }, expected: { p50: (0, distributions_1.quantile)(comps, 0.5), p95: (0, distributions_1.quantile)(comps, 0.95), p99: (0, distributions_1.quantile)(comps, 0.99) } });
        }
    for (const rps of [200, 1000])
        for (const readRatio of [0.8, 1])
            for (const hit of [0, 0.5, 0.8, 0.95, 1]) {
                const s = run(chain([node("c", "client"), node("a", "app", { replicas: 8 }), node("k", "cache", { hitRatio: hit }), node("d", "db")], [["c", "a"], ["a", "k"], ["a", "d"]]), traffic({ rps, readRatio, burst: 1.5 }));
                cases.caching.push({ input: { rps, readRatio, hit, burst: 1.5 }, expected: { db: pick(s, "d"), cache: pick(s, "k") } });
            }
    for (const rps of [200, 1000, 3000])
        for (const readRatio of [0.8, 0.95])
            for (const n of [0, 1, 2, 4]) {
                const nodes = [node("c", "client"), node("a", "app", { replicas: 8 }), node("d", "db")];
                const edges = [["c", "a"], ["a", "d"]];
                for (let i = 0; i < n; i++) {
                    nodes.push(node("r" + i, "replica"));
                    edges.push(["d", "r" + i]);
                }
                const s = run(chain(nodes, edges), traffic({ rps, readRatio, burst: 1.5 }));
                cases.replicas.push({ input: { rps, readRatio, replicas: n, burst: 1.5 }, expected: { primary: pick(s, "d"), replica: n > 0 ? pick(s, "r0") : null } });
            }
    for (const rps of [300, 1200])
        for (const n of [1, 2, 3, 6]) {
            const nodes = [node("c", "client"), node("l", "lb")];
            const edges = [["c", "l"]];
            for (let i = 0; i < n; i++) {
                nodes.push(node("s" + i, "app", { replicas: 1 }));
                edges.push(["l", "s" + i]);
            }
            const s = run(chain(nodes, edges), traffic({ rps, burst: 1.5 }));
            cases.loadBalancing.push({ input: { rps, servers: n, burst: 1.5 }, expected: { server: pick(s, "s0"), lb: pick(s, "l") } });
        }
    for (const rps of [500, 2000])
        for (const readRatio of [0.8, 1])
            for (const hit of [0, 0.3, 0.6, 0.9, 1]) {
                const s = run(chain([node("c", "client"), node("e", "cdn", { hitRatio: hit }), node("o", "app", { replicas: 8 })], [["c", "e"], ["e", "o"]]), traffic({ rps, readRatio, burst: 1.5 }));
                cases.cdn.push({ input: { rps, readRatio, hit, burst: 1.5 }, expected: { origin: pick(s, "o"), edge: pick(s, "e") } });
            }
    const regions = ["us-east", "eu-west", "ap-south"];
    for (const a of regions)
        for (const b of regions)
            cases.regions.push({ input: { from: a, to: b }, expected: { rtt: (0, catalog_1.rtt)(a, b) } });
    return {
        note: "Generated from the real simulator by `pnpm fixtures:learn`. Do not edit by hand.",
        constants: { statusOk: catalog_1.STATUS.ok, statusFail: catalog_1.STATUS.fail, replicationCost: catalog_1.REPLICATION_COST, burstSeconds: catalog_1.BURST_SECONDS, rtt: catalog_1.RTT },
        cases,
    };
}
function fixturesMatch(a, b, rel = 1e-9) {
    if (typeof a === "number" && typeof b === "number")
        return a === b || Math.abs(a - b) <= rel * Math.max(1, Math.abs(a), Math.abs(b));
    if (Array.isArray(a) || Array.isArray(b))
        return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => fixturesMatch(x, b[i], rel));
    if (a && b && typeof a === "object" && typeof b === "object") {
        const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
        return ka.length === kb.length && ka.every((k, i) => k === kb[i] && fixturesMatch(a[k], b[k], rel));
    }
    return a === b;
}
const destination = (0, node_path_1.resolve)(__dirname, "../../../../docs/contracts/learn-fixtures.json");
const learnFixturesText = () => JSON.stringify(buildLearnFixtures(), null, 2) + "\n";
exports.learnFixturesText = learnFixturesText;
if (require.main === module) {
    const output = (0, exports.learnFixturesText)();
    if (process.argv.includes("--check")) {
        if (!fixturesMatch(JSON.parse((0, node_fs_1.readFileSync)(destination, "utf8")), JSON.parse(output)))
            throw new Error("Learn fixtures are stale: run pnpm fixtures:learn");
        console.log("Learn fixtures match the simulator");
    }
    else {
        (0, node_fs_1.writeFileSync)(destination, output);
        console.log("Wrote learn fixtures");
    }
}
