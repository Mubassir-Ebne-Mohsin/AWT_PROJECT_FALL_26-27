"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.allowedCandidates = exports.NO_FILTER = exports.FIX_PREFERENCES = exports.MAX_SUGGESTIONS = exports.MAX_CANDIDATES = exports.FIX_KINDS = void 0;
exports.candidateFixes = candidateFixes;
exports.improves = improves;
exports.rank = rank;
exports.rankFor = rankFor;
const graph_schema_1 = require("../../../common/contracts/phase2/graph.schema");
const catalog_1 = require("./catalog");
exports.FIX_KINDS = ["replicas", "capacity", "cache", "readReplica"];
const SCALABLE = new Set(["cdn", "lb", "gateway", "app", "worker", "cache", "db", "replica", "queue", "storage"]);
exports.MAX_CANDIDATES = 6;
exports.MAX_SUGGESTIONS = 3;
const MAX_READ_REPLICAS = 5;
const CACHE_HIT_RATIO = catalog_1.CATALOG.cache.defaults?.hitRatio ?? 0.8;
const clone = (graph) => JSON.parse(JSON.stringify(graph));
const count = (n) => n.toLocaleString("en-US");
function nextId(graph, prefix) {
    const used = new Set([...graph.nodes.map((n) => n.id), ...graph.edges.map((e) => e.id)]);
    let i = 1;
    while (used.has(prefix + i))
        i++;
    return prefix + i;
}
function freeSpot(graph, x, y) {
    const taken = (py) => graph.nodes.some((n) => Math.abs(n.x - x) < 200 && Math.abs(n.y - py) < 80);
    let py = y;
    for (let i = 0; i < 12 && taken(py); i++)
        py += 94;
    return { x: Math.round(x), y: Math.round(py) };
}
const labelCount = (graph, type) => graph.nodes.filter((n) => n.type === type).length;
function withProps(node, change) {
    node.props = { ...node.props, ...change };
}
const regionOf = (node) => ("region" in node.props && node.props.region ? { region: node.props.region } : {});
function candidateFixes(graph, traffic, limiterId) {
    const limiter = graph.nodes.find((n) => n.id === limiterId);
    if (!limiter || !SCALABLE.has(limiter.type))
        return [];
    const out = [];
    const name = '"' + limiter.label + '"';
    const props = limiter.props;
    const replicas = props.replicas ?? 1;
    const edit = (change) => {
        const g = clone(graph);
        change(g, g.nodes.find((n) => n.id === limiter.id));
        return g;
    };
    const oneMore = replicas + 1;
    if (oneMore <= graph_schema_1.BOUNDS.replicas)
        out.push({
            id: `${limiter.id}:replicas:${oneMore}`,
            kind: "replicas",
            title: `Add one more copy of ${name} (${count(replicas)} to ${count(oneMore)})`,
            detail: "Another copy shares the load, so each copy works less hard.",
            assumption: null,
            graph: edit((_g, n) => withProps(n, { replicas: oneMore })),
            effort: 1,
        });
    const doubled = Math.min(replicas * 2, graph_schema_1.BOUNDS.replicas);
    if (replicas >= 2 && doubled > oneMore)
        out.push({
            id: `${limiter.id}:replicas:${doubled}`,
            kind: "replicas",
            title: `Double the copies of ${name} (${count(replicas)} to ${count(doubled)})`,
            detail: "Twice as many copies share the load.",
            assumption: null,
            graph: edit((_g, n) => withProps(n, { replicas: doubled })),
            effort: 3,
        });
    const capacity = props.capacity ?? catalog_1.CATALOG[limiter.type].capacity;
    if (Number.isFinite(capacity) && capacity * 2 <= 1e9)
        out.push({
            id: `${limiter.id}:capacity:${capacity * 2}`,
            kind: "capacity",
            title: `Use a bigger size for ${name} (${count(capacity)} to ${count(capacity * 2)} requests per second each)`,
            detail: "Each copy can take twice the requests before it is full.",
            assumption: "Assumes a size with twice the capacity exists and that latency stays the same.",
            graph: edit((_g, n) => withProps(n, { capacity: capacity * 2 })),
            effort: 2,
        });
    if (limiter.type === "db") {
        const feeders = graph.edges
            .filter((e) => e.to === limiter.id)
            .map((e) => graph.nodes.find((n) => n.id === e.from))
            .filter((n) => !!n && (n.type === "app" || n.type === "worker"));
        if (!graph.nodes.some((n) => n.type === "cache") && traffic.readRatio >= 0.3 && feeders.length)
            out.push({
                id: `${limiter.id}:cache`,
                kind: "cache",
                title: `Add a cache in front of ${name}`,
                detail: "Repeated reads are answered from memory instead of reaching the database.",
                assumption: `Assumes the cache answers ${Math.round(CACHE_HIT_RATIO * 100)}% of reads.`,
                graph: edit((g) => {
                    const id = nextId(g, "n");
                    const spot = freeSpot(g, feeders[0].x + 240, feeders[0].y - 110);
                    g.nodes.push({ id, type: "cache", label: "Cache", ...spot, props: { hitRatio: CACHE_HIT_RATIO, ...regionOf(feeders[0]) } });
                    for (const f of feeders)
                        g.edges.push({ id: nextId(g, "e"), from: f.id, to: id });
                }),
                effort: 4,
            });
        const replicasNow = labelCount(graph, "replica");
        if (traffic.readRatio >= 0.5 && replicasNow < MAX_READ_REPLICAS)
            out.push({
                id: `${limiter.id}:readReplica:${replicasNow + 1}`,
                kind: "readReplica",
                title: `Add a read replica to ${name}`,
                detail: "Reads can be answered by the copy, leaving the primary for writes.",
                assumption: "Assumes reads can be served slightly behind the primary.",
                graph: edit((g, n) => {
                    const id = nextId(g, "n");
                    const spot = freeSpot(g, n.x + 240, n.y);
                    g.nodes.push({ id, type: "replica", label: "Read replica" + (replicasNow ? " " + (replicasNow + 1) : ""), ...spot, props: { ...regionOf(n) } });
                    g.edges.push({ id: nextId(g, "e"), from: n.id, to: id });
                }),
                effort: 5,
            });
    }
    return out.slice(0, exports.MAX_CANDIDATES);
}
const RANK = { pass: 0, strained: 1, fail: 2 };
function improves(before, after) {
    if (RANK[after.verdict] > RANK[before.verdict])
        return false;
    if (after.p95 > before.p95 * 1.001 + 1e-9)
        return false;
    if (after.errorRate > before.errorRate + 1e-9)
        return false;
    return RANK[after.verdict] < RANK[before.verdict] || after.p95 < before.p95 * 0.99 || after.errorRate < before.errorRate - 0.0005;
}
exports.FIX_PREFERENCES = ["default", "simplest", "lowest_latency", "fewest_errors"];
exports.NO_FILTER = { exclude: [], preference: "default" };
const allowedCandidates = (candidates, filter) => candidates.filter((c) => !filter.exclude.includes(c.kind));
exports.allowedCandidates = allowedCandidates;
function rank(items) {
    return [...items].sort((a, b) => RANK[a.after.verdict] - RANK[b.after.verdict] ||
        Math.round(a.after.errorRate * 10_000) - Math.round(b.after.errorRate * 10_000) ||
        a.after.p95 - b.after.p95 ||
        a.effort - b.effort ||
        a.id.localeCompare(b.id));
}
function rankFor(items, preference) {
    if (preference === "default")
        return rank(items);
    const errors = (x) => Math.round(x.after.errorRate * 10_000);
    const order = {
        simplest: (a, b) => a.effort - b.effort || RANK[a.after.verdict] - RANK[b.after.verdict] || errors(a) - errors(b) || a.after.p95 - b.after.p95,
        lowest_latency: (a, b) => a.after.p95 - b.after.p95 || errors(a) - errors(b) || a.effort - b.effort,
        fewest_errors: (a, b) => errors(a) - errors(b) || a.after.p95 - b.after.p95 || a.effort - b.effort,
    }[preference];
    return [...items].sort((a, b) => order(a, b) || a.id.localeCompare(b.id));
}
