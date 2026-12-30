"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_worker_threads_1 = require("node:worker_threads");
const node_path_1 = require("node:path");
const node_fs_1 = require("node:fs");
const testing_1 = require("@nestjs/testing");
const redis_cache_service_1 = require("../providers/cache/redis/redis-cache.service");
const app_module_1 = require("../app.module");
const app_setup_1 = require("../app.setup");
const simulation_executor_1 = require("../modules/simulation/worker/simulation-executor");
const simulation_service_1 = require("../modules/simulation/simulation.service");
const worker_factory_1 = require("../modules/simulation/worker/worker-factory");
const templates_1 = require("../modules/simulation/engine/templates");
async function main() {
    const flag = new SharedArrayBuffer(4);
    let spawned = 0;
    const executor = new simulation_executor_1.SimulationExecutor(() => {
        if (++spawned <= 2)
            return new node_worker_threads_1.Worker((0, node_path_1.resolve)(__dirname, "../../test/fixtures/compute-fault.cjs"), {
                workerData: { mode: spawned === 1 ? "hang" : "crash", signal: flag },
            });
        return (0, worker_factory_1.createComputeWorker)();
    });
    const module = await testing_1.Test.createTestingModule({ imports: [app_module_1.AppModule] })
        .overrideProvider(simulation_executor_1.SimulationExecutor)
        .useValue(executor)
        .compile();
    const app = module.createNestApplication({
        logger: false,
    });
    (0, app_setup_1.configureApp)(app);
    const results = [];
    try {
        await app.listen(0, "127.0.0.1");
        const readyUntil = Date.now() + 10000;
        while (!app.get(redis_cache_service_1.RedisCacheService).getClient().isReady) {
            if (Date.now() > readyUntil)
                throw new Error("Audit Redis did not become ready");
            await new Promise((r) => setTimeout(r, 20));
        }
        const url = "http://127.0.0.1:" +
            app.getHttpServer().address().port +
            "/v1/health";
        const service = app.get(simulation_service_1.SimulationService), template = (0, templates_1.getTemplates)().find((t) => t.id === "mvp");
        const snapshot = {
            schemaVersion: template.schemaVersion,
            graph: template.graph,
            traffic: template.traffic,
        };
        const health = async (label) => {
            const start = performance.now(), response = await fetch(url), body = await response.json();
            if (response.status !== 200 ||
                body.data?.postgres !== "up" ||
                body.data?.redis !== "up")
                throw new Error("Real-service health failed: " + label);
            const elapsedMs = performance.now() - start;
            if (elapsedMs > 1000)
                throw new Error("Health response exceeded 1000ms during " + label);
            results.push({
                label,
                status: response.status,
                postgres: "up",
                redis: "up",
                elapsedMs,
            });
        };
        await health("before");
        const hung = service
            .run("health-audit", { kind: "simulation", snapshot })
            .then(() => {
            throw new Error("Hanging worker unexpectedly completed");
        }, (error) => {
            if (error.code !== "TIMEOUT")
                throw error;
            results.push({
                label: "CPU-bound worker terminated",
                code: error.code,
            });
        });
        const until = Date.now() + 3000;
        while (!Atomics.load(new Int32Array(flag), 0)) {
            if (Date.now() > until)
                throw new Error("Worker did not begin CPU loop");
            await new Promise((r) => setTimeout(r, 10));
        }
        for (let i = 0; i < 5; i++)
            await health("CPU loop " + i);
        await hung;
        await health("after timeout");
        await service.run("health-audit", { kind: "simulation", snapshot }).then(() => {
            throw new Error("Crashing worker completed");
        }, (error) => {
            if (error.code !== "WORKER_CRASH")
                throw error;
            results.push({ label: "crashed worker detected", code: error.code });
        });
        await health("after crash");
        const recovered = await service.run("health-audit", {
            kind: "simulation",
            snapshot,
        });
        if (recovered.output?.kind !== "simulation")
            throw new Error("Replacement worker did not recover");
        await health("after recovery");
        const output = {
            date: new Date().toISOString(),
            node: process.version,
            note: "Actual AppModule/HealthController with configured Postgres and Redis. Fault entry is test-only, never an HTTP calculation option. No account/DDL changes.",
            results,
        };
        (0, node_fs_1.writeFileSync)((0, node_path_1.resolve)(__dirname, "../../../../docs/audit/m2-worker-health.json"), JSON.stringify(output, null, 2) + "\n");
        console.log(JSON.stringify({ passed: true, checks: results.length }));
    }
    finally {
        await app.close();
        await executor.close();
    }
}
void main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Health verification failed");
    process.exitCode = 1;
});
