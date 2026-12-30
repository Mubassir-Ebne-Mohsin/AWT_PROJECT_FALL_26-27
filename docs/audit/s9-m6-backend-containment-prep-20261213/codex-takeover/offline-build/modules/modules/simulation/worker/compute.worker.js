"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_worker_threads_1 = require("node:worker_threads");
const zod_1 = require("zod");
const compute_1 = require("../engine/compute");
const budget_1 = require("../engine/budget");
const messageSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    calculation: compute_1.calculationSchema,
});
if (!node_worker_threads_1.parentPort)
    throw new Error("Compute worker requires a parent port");
node_worker_threads_1.parentPort.on("message", (value) => {
    const parsed = messageSchema.safeParse(value);
    if (!parsed.success) {
        node_worker_threads_1.parentPort.postMessage({ id: null, error: { code: "COMPUTE_FAILED" } });
        return;
    }
    const { id, calculation } = parsed.data;
    try {
        const started = performance.now(), result = (0, compute_1.calculate)(calculation);
        node_worker_threads_1.parentPort.postMessage({
            id,
            result,
            diagnostics: {
                elapsedMs: performance.now() - started,
                postCalculationHeapBytes: process.memoryUsage().heapUsed,
            },
        });
    }
    catch (error) {
        node_worker_threads_1.parentPort.postMessage({
            id,
            error: {
                code: error instanceof budget_1.EngineFault ? error.code : "COMPUTE_FAILED",
            },
        });
    }
});
