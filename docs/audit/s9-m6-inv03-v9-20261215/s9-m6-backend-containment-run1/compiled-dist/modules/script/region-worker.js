"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const typeorm_1 = require("typeorm");
const database_config_1 = require("../config/database.config");
const region_store_service_1 = require("../modules/region-lab/region-store.service");
const region_jobs_service_1 = require("../modules/region-lab/region-jobs.service");
const region_executor_1 = require("../modules/region-lab/worker/region-executor");
const region_release_containment_1 = require("../modules/region-lab/worker/region-release-containment");
async function main() {
    const containment = (0, region_release_containment_1.inspectReleaseContainment)();
    if (!containment.required || !containment.enforced) {
        console.error(JSON.stringify({
            event: "region_worker_containment_refused",
            mode: containment.mode,
            reason: containment.reason,
            memoryMaxBytes: containment.memoryMaxBytes,
            pidsMax: containment.pidsMax,
        }));
        process.exit(2);
    }
    const ds = new typeorm_1.DataSource(database_config_1.dataSourceOptions);
    await ds.initialize();
    const store = new region_store_service_1.RegionStore(ds);
    const executor = new region_executor_1.RegionExecutor(undefined, undefined, {
        onQuarantine: () => {
            console.error("Region worker quarantined; terminating dedicated container");
            setImmediate(() => process.exit(2));
        },
    });
    const jobs = new region_jobs_service_1.RegionJobs(store, executor);
    let shuttingDown = false;
    const shutdown = async (signal) => {
        if (shuttingDown)
            return;
        shuttingDown = true;
        console.log(JSON.stringify({ event: "region_worker_shutdown", signal }));
        try {
            await jobs.onModuleDestroy();
        }
        finally {
            await ds.destroy();
            process.exit(0);
        }
    };
    process.on("SIGTERM", () => void shutdown("SIGTERM"));
    process.on("SIGINT", () => void shutdown("SIGINT"));
    console.log(JSON.stringify({
        event: "region_worker_ready",
        containmentMode: containment.mode,
        enforced: containment.enforced,
        memoryMaxBytes: containment.memoryMaxBytes,
        pidsMax: containment.pidsMax,
    }));
    jobs.onApplicationBootstrap();
}
main().catch((err) => {
    console.error("Region worker fatal startup error:", err?.message ?? err);
    process.exit(1);
});
