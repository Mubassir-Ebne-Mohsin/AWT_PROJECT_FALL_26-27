"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_perf_hooks_1 = require("node:perf_hooks");
const region_policy_1 = require("../region-policy");
const regional_scenario_1 = require("../engine/regional-scenario");
const regional_engine_v2_1 = require("../engine/v2/regional-engine-v2");
const engine_1 = require("../engine/engine");
const result_codec_1 = require("../results/result-codec");
process.once("message", (raw) => {
    const send = (message) => process.send?.(message);
    const final = (message) => {
        if (!process.send)
            return;
        process.send(message, (error) => {
            if (error)
                process.exitCode = 1;
            process.disconnect();
        });
    };
    try {
        const { id, token, snapshot, snapshotHash, deadline } = raw;
        const { metadata: _metadata, ...executionSnapshot } = snapshot;
        if ((0, region_policy_1.hash)(snapshot) !== snapshotHash ||
            (0, region_policy_1.hash)((0, region_policy_1.frozenSnapshot)(snapshot.scenario)) !== (0, region_policy_1.hash)(executionSnapshot))
            throw new Error("Snapshot or engine changed");
        let heartbeat = 0;
        const parent = process.ppid;
        const guard = () => {
            if (Date.now() > deadline)
                throw new engine_1.FoundationError("DEADLINE_EXCEEDED", "Wall deadline exceeded");
            const memory = process.memoryUsage();
            if (memory.rss > region_policy_1.REGION_POLICY.rssBytes)
                throw new engine_1.FoundationError("BUDGET_EXCEEDED", "RSS ceiling exceeded");
            if (Date.now() - heartbeat > 250) {
                try {
                    process.kill(parent, 0);
                }
                catch {
                    throw new engine_1.FoundationError("CANCELLED", "Parent exited");
                }
                heartbeat = Date.now();
                send({ type: "heartbeat", id, token, rssBytes: memory.rss });
            }
            return memory.heapUsed;
        };
        guard();
        const isV2 = snapshot.scenario.schemaVersion === 2;
        const wireVersion = isV2 ? result_codec_1.RESULT_FORMAT_V3 : result_codec_1.RESULT_FORMAT;
        const capture = (0, result_codec_1.createCapture)(snapshot.scenario.workload.durationSeconds * 1000, wireVersion);
        const runOpts = {
            onSamples: capture.onSamples,
            onRootEvent: capture.onRootEvent,
            limits: snapshot.budgets,
            heapUsed: guard,
            clock: () => {
                guard();
                return node_perf_hooks_1.performance.now();
            },
        };
        const native = isV2
            ? (0, regional_engine_v2_1.simulateRegionLabScenarioV2)(snapshot.scenario, runOpts)
            : (0, regional_scenario_1.simulateRegionLabScenario)(snapshot.scenario, runOpts);
        for (const rep of native.repetitions)
            for (const side of [rep.baseline, rep.outage])
                if (side)
                    side.limitations = side.limitations.map((note) => note.startsWith("No real-system calibration, HDR")
                        ? "No real-system calibration or hosted release acceptance; profiles remain explicit assumptions"
                        : note);
        const result = {
            ...native,
            wireVersion,
            telemetry: { executions: capture.executions },
        };
        if (Buffer.byteLength(JSON.stringify(result)) >
            snapshot.budgets.maxResultBytes)
            throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Recorded result exceeds size limit");
        final({ type: "result", id, token, snapshotHash, result });
    }
    catch (error) {
        final({
            type: "failure",
            id: raw?.id,
            token: raw?.token,
            code: error instanceof engine_1.FoundationError ? error.code : "WORKER_INTERRUPTED",
        });
    }
});
