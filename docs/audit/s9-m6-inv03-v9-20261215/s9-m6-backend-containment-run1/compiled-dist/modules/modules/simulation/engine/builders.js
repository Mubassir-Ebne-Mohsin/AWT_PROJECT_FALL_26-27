"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NODE_H = exports.NODE_W = void 0;
exports.clone = clone;
exports.nextId = nextId;
exports.addNode = addNode;
exports.addEdge = addEdge;
exports.layout = layout;
exports.buildFromSpec = buildFromSpec;
const catalog_1 = require("./catalog");
const types_1 = require("./types");
exports.NODE_W = 184, exports.NODE_H = 64;
function clone(d) {
    return JSON.parse(JSON.stringify(d));
}
function nextId(design, prefix = "n") {
    let max = 0;
    [...design.nodes, ...(design.edges || [])].forEach((x) => {
        const m = /(\d+)$/.exec(x.id || "");
        if (m)
            max = Math.max(max, +m[1]);
    });
    return (prefix || "n") + (max + 1);
}
function addNode(design, type, x, y, extra = {}) {
    const id = nextId(design, "n");
    const sameType = design.nodes.filter((n) => n.type === type).length;
    const node = Object.assign({
        id,
        type,
        label: catalog_1.CATALOG[type].label + (sameType ? " " + (sameType + 1) : ""),
        x: Math.round(x),
        y: Math.round(y),
        props: {},
    }, extra || {});
    design.nodes.push(node);
    return node;
}
function addEdge(design, from, to) {
    if (from === to || design.edges.some((e) => e.from === from && e.to === to))
        return null;
    const e = { id: nextId(design, "e"), from, to };
    design.edges.push(e);
    return e;
}
const TIER = {
    client: 0,
    cdn: 1,
    lb: 2,
    gateway: 2,
    app: 3,
    cache: 4,
    queue: 4,
    external: 4,
    storage: 4,
    db: 5,
    worker: 5,
    replica: 6,
};
function layout(design) {
    const cols = (0, types_1.dict)();
    design.nodes.forEach((n) => {
        const t = TIER[n.type];
        (cols[t] = cols[t] || []).push(n);
    });
    const tiers = Object.keys(cols)
        .map(Number)
        .sort((a, b) => a - b);
    tiers.forEach((t, i) => {
        const list = cols[t];
        const h = list.length * (exports.NODE_H + 30) - 30;
        list.forEach((n, j) => {
            n.x = 40 + i * 240;
            n.y = Math.round(260 - h / 2 + j * (exports.NODE_H + 30));
        });
    });
    return design;
}
function buildFromSpec(spec) {
    const region = spec.region || "us-east";
    const d = { nodes: [], edges: [] };
    const reg = { region };
    const client = addNode(d, "client", 0, 0, {
        label: spec.clientLabel || "Users",
        props: { region },
    });
    let front = client;
    if (spec.cdn) {
        const c = addNode(d, "cdn", 0, 0, {
            props: {
                hitRatio: spec.cdn.hitRatio !== undefined ? spec.cdn.hitRatio : 0.6,
            },
        });
        addEdge(d, front.id, c.id);
        front = c;
    }
    if (spec.gateway) {
        const gw = addNode(d, "gateway", 0, 0, { props: Object.assign({}, reg) });
        addEdge(d, front.id, gw.id);
        front = gw;
    }
    if (spec.lb) {
        const lb = addNode(d, "lb", 0, 0, { props: Object.assign({}, reg) });
        addEdge(d, front.id, lb.id);
        front = lb;
    }
    const app = addNode(d, "app", 0, 0, {
        label: spec.appLabel || "App servers",
        props: Object.assign({ replicas: spec.appReplicas || 2 }, reg, spec.appProps || {}),
    });
    addEdge(d, front.id, app.id);
    let db = null;
    if (spec.cache) {
        const c = addNode(d, "cache", 0, 0, {
            label: spec.cache.label || "Cache",
            props: Object.assign({
                hitRatio: spec.cache.hitRatio !== undefined ? spec.cache.hitRatio : 0.8,
            }, reg),
        });
        addEdge(d, app.id, c.id);
    }
    if (spec.db !== false) {
        db = addNode(d, "db", 0, 0, {
            label: spec.dbLabel || "Database",
            props: Object.assign({}, reg, spec.dbProps || {}),
        });
    }
    if (spec.queue) {
        const q = addNode(d, "queue", 0, 0, {
            label: spec.queue.label || "Queue",
            props: Object.assign({}, reg),
        });
        const w = addNode(d, "worker", 0, 0, {
            label: spec.queue.workerLabel || "Workers",
            props: Object.assign({ replicas: spec.queue.workers || 2 }, reg),
        });
        addEdge(d, app.id, q.id);
        addEdge(d, q.id, w.id);
        if (db)
            addEdge(d, w.id, db.id);
        (spec.queue.external || []).forEach((x) => {
            const e = addNode(d, "external", 0, 0, {
                label: x.label,
                props: Object.assign({ share: x.share !== undefined ? x.share : 1 }, reg, x.capacity ? { capacity: x.capacity } : {}),
            });
            addEdge(d, w.id, e.id);
        });
    }
    if (db) {
        addEdge(d, app.id, db.id);
        for (let i = 0; i < (spec.replicas || 0); i++) {
            const r = addNode(d, "replica", 0, 0, {
                label: "Read replica" + (i ? " " + (i + 1) : ""),
                props: Object.assign({}, reg),
            });
            addEdge(d, db.id, r.id);
        }
    }
    (spec.external || []).forEach((x) => {
        const e = addNode(d, "external", 0, 0, {
            label: x.label,
            props: Object.assign({ share: x.share !== undefined ? x.share : 0.1 }, reg, x.capacity ? { capacity: x.capacity } : {}),
        });
        addEdge(d, app.id, e.id);
    });
    if (spec.storage) {
        const s = addNode(d, "storage", 0, 0, {
            props: Object.assign({ share: spec.storage.share !== undefined ? spec.storage.share : 0.15 }, reg),
        });
        addEdge(d, app.id, s.id);
    }
    return layout(d);
}
