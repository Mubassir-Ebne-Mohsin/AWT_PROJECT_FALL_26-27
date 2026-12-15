"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ladder = ladder;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_perf_hooks_1 = require("node:perf_hooks");
const templates_1 = require("../modules/simulation/engine/templates");
const simulation_executor_1 = require("../modules/simulation/worker/simulation-executor");
const executor_error_1 = require("../modules/simulation/worker/executor-error");
const budget_1 = require("../modules/simulation/engine/budget");
const worker_factory_1 = require("../modules/simulation/worker/worker-factory");
const graph_schema_1 = require("../common/contracts/phase2/graph.schema");
function ladder(layers, width) {
    const nodes = [
        { id: "client", type: "client", label: "Users", x: 0, y: 0, props: {} },
    ];
    const edges = [];
    let previous = ["client"];
    for (let layer = 0; layer < layers; layer++) {
        const next = Array.from({ length: width }, (_, i) => "a" + layer + "_" + i);
        for (const id of next)
            nodes.push({
                id,
                type: "app",
                label: id,
                x: layer * 240,
                y: 0,
                props: { capacity: 1e9, latency: 1 },
            });
        for (const from of previous)
            for (const to of next)
                edges.push({ id: "e" + edges.length, from, to });
        previous = next;
    }
    return graph_schema_1.snapshotSchema.parse({
        schemaVersion: 1,
        graph: { nodes, edges },
        traffic: graph_schema_1.TRAFFIC_DEFAULTS,
    });
}
async function main() {
    const executor = new simulation_executor_1.SimulationExecutor(), records = [];
    let ticks = 0, maxTickGapMs = 0, last = node_perf_hooks_1.performance.now();
    const heartbeat = setInterval(() => {
        const now = node_perf_hooks_1.performance.now();
        maxTickGapMs = Math.max(maxTickGapMs, now - last);
        last = now;
        ticks++;
    }, 10);
    try {
        const cases = [];
        for (const template of (0, templates_1.getTemplates)())
            for (const kind of ["simulation", "limits"])
                cases.push({
                    name: template.id,
                    kind,
                    snapshot: {
                        schemaVersion: template.schemaVersion,
                        graph: template.graph,
                        traffic: template.traffic,
                    },
                });
        cases.push({
            name: "50-node-chain",
            kind: "simulation",
            snapshot: ladder(49, 1),
        });
        cases.push({
            name: "49-node-chain-limits",
            kind: "limits",
            snapshot: ladder(48, 1),
        });
        cases.push({
            name: "13-node-branching",
            kind: "simulation",
            snapshot: ladder(4, 3),
        });
        cases.push({
            name: "49-node-dense-branching",
            kind: "simulation",
            snapshot: ladder(16, 3),
            expectedError: "COMPLEXITY_LIMIT",
        });
        for (const item of cases) {
            const started = node_perf_hooks_1.performance.now();
            try {
                const result = await executor.submit("profile", {
                    kind: item.kind,
                    snapshot: item.snapshot,
                });
                if (item.expectedError)
                    throw new Error("Expected complexity rejection for " + item.name);
                records.push({
                    name: item.name,
                    kind: item.kind,
                    status: "completed",
                    elapsedMs: node_perf_hooks_1.performance.now() - started,
                    nodes: item.snapshot.graph.nodes.length,
                    edges: item.snapshot.graph.edges.length,
                    resultBytes: Buffer.byteLength(JSON.stringify(result)),
                    ...result.stats,
                    worker: executor.diagnostics,
                });
            }
            catch (error) {
                if (!(error instanceof executor_error_1.ExecutionError) ||
                    error.code !== item.expectedError)
                    throw error;
                records.push({
                    name: item.name,
                    kind: item.kind,
                    status: error.code,
                    elapsedMs: node_perf_hooks_1.performance.now() - started,
                    nodes: item.snapshot.graph.nodes.length,
                    edges: item.snapshot.graph.edges.length,
                });
            }
        }
        const mode = __filename.endsWith(".js") ? "compiled" : "source";
        const output = {
            date: new Date().toISOString(),
            node: process.version,
            platform: process.platform,
            arch: process.arch,
            mode,
            engineBounds: budget_1.ENGINE_BOUNDS,
            workerResources: worker_factory_1.WORKER_RESOURCES,
            note: "Local measurements, not portable guarantees. Worker heap is post-calculation, not peak/RSS. First case includes startup. Dense valid drafts may exceed supported compute complexity.",
            heartbeat: { ticks, maxTickGapMs },
            records,
        };
        const evidenceName = process.env.SF_PROFILE_OUTPUT ?? `m2-profile-${mode}.json`;
        if (!/^[a-z0-9][a-z0-9-]*\.json$/.test(evidenceName))
            throw new Error("SF_PROFILE_OUTPUT must be a JSON basename inside docs/audit");
        (0, node_fs_1.writeFileSync)((0, node_path_1.resolve)(__dirname, "../../../../docs/audit/", evidenceName), JSON.stringify(output, null, 2) + "\n");
        console.log(JSON.stringify({
            mode,
            cases: records.length,
            completed: records.filter((r) => r.status === "completed").length,
            rejected: records.filter((r) => r.status === "COMPLEXITY_LIMIT").length,
            heartbeat: output.heartbeat,
        }));
    }
    finally {
        clearInterval(heartbeat);
        await executor.close();
    }
}
if (require.main === module)
    void main().catch((error) => {
        console.error(error instanceof Error ? error.message : "Profile failed");
        process.exitCode = 1;
    });
