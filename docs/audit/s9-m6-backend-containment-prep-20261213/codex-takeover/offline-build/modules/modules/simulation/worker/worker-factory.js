"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WORKER_RESOURCES = void 0;
exports.createComputeWorker = createComputeWorker;
const node_os_1 = require("node:os");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_worker_threads_1 = require("node:worker_threads");
exports.WORKER_RESOURCES = Object.freeze({
    maxOldGenerationSizeMb: 128,
    maxYoungGenerationSizeMb: 16,
    stackSizeMb: 4,
});
function createComputeWorker() {
    const runtimeEnv = {
        NODE_ENV: process.env.NODE_ENV ?? "development",
        TEMP: (0, node_os_1.tmpdir)(),
        TMP: (0, node_os_1.tmpdir)(),
    };
    const compiled = (0, node_path_1.resolve)(__dirname, "compute.worker.js");
    if ((0, node_fs_1.existsSync)(compiled))
        return new node_worker_threads_1.Worker(compiled, {
            resourceLimits: exports.WORKER_RESOURCES,
            env: runtimeEnv,
        });
    return new node_worker_threads_1.Worker((0, node_path_1.resolve)(__dirname, "compute.worker.ts"), {
        execArgv: ["-r", (0, node_path_1.resolve)(__dirname, "register-source.cjs")],
        env: {
            ...runtimeEnv,
            TS_NODE_PROJECT: (0, node_path_1.resolve)(__dirname, "../../../../tsconfig.json"),
        },
        resourceLimits: exports.WORKER_RESOURCES,
    });
}
