"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.examplesDataText = void 0;
exports.buildExamplesData = buildExamplesData;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const templates_1 = require("../modules/simulation/engine/templates");
const limits_1 = require("../modules/simulation/engine/limits");
const simulate_1 = require("../modules/simulation/engine/simulate");
const learn_fixtures_1 = require("./learn-fixtures");
const bounded = (v) => (v.kind === "finite" ? v.value : null);
function buildExamplesData() {
    const catalog = (0, templates_1.getCatalog)();
    const templates = (0, templates_1.getTemplates)().map((t) => {
        const design = { nodes: t.graph.nodes, edges: t.graph.edges };
        const sim = (0, simulate_1.simulate)(design, t.traffic);
        if (!sim.ok)
            throw new Error("Example template is invalid: " + t.id);
        const limits = (0, limits_1.findLimits)(design, t.traffic);
        const label = (id) => (id ? (t.graph.nodes.find((n) => n.id === id)?.label ?? null) : null);
        return {
            id: t.id,
            name: t.name,
            blurb: t.blurb,
            graph: t.graph,
            traffic: t.traffic,
            result: {
                p50: sim.p50,
                p95: sim.p95,
                p99: sim.p99,
                errorRate: sim.errorRate,
                verdict: sim.verdict,
                sloMet: sim.sloMet,
                bottleneckId: sim.bottleneck?.id ?? null,
                bottleneckLabel: label(sim.bottleneck?.id ?? null),
                maxRho: sim.maxRho,
                nodes: sim.nodes.map((n) => ({ id: n.id, label: n.label, type: n.type, rho: n.rho, status: n.status })),
            },
            limits: {
                state: limits.state,
                passingRps: limits.state === "found" ? limits.passingRps : null,
                failingRps: limits.state === "found" ? limits.failingRps : null,
                headroom: limits.headroom === null ? null : bounded(limits.headroom),
                firstId: limits.firstId,
                firstLabel: label(limits.firstId),
                cause: limits.cause,
                order: limits.order.map((o) => ({ id: o.id, label: o.label, type: o.type, satRps: bounded(o.satRps) })),
                curve: limits.curve,
            },
        };
    });
    return {
        note: "Generated from the real engine by `pnpm fixtures:examples`. Do not edit by hand.",
        engineVersion: catalog.engineVersion,
        templates,
        catalog,
    };
}
const destination = (0, node_path_1.resolve)(__dirname, "../../../../web/src/lib/examples-data.json");
const examplesDataText = () => JSON.stringify(buildExamplesData(), null, 2) + "\n";
exports.examplesDataText = examplesDataText;
if (require.main === module) {
    const output = (0, exports.examplesDataText)();
    if (process.argv.includes("--check")) {
        if (!(0, learn_fixtures_1.fixturesMatch)(JSON.parse((0, node_fs_1.readFileSync)(destination, "utf8")), JSON.parse(output)))
            throw new Error("Examples data is stale: run pnpm fixtures:examples");
        console.log("Examples data matches the engine");
    }
    else {
        (0, node_fs_1.writeFileSync)(destination, output);
        console.log("Wrote examples data");
    }
}
