/**
 * Dedicated OS-contained Region Lab compute worker dispatcher entrypoint.
 * Runs headless (no HTTP/Express/Swagger/Bull overhead) inside the release
 * 256 MiB / 32-PID Linux container (`deploy/compose.yml` service `region-worker`).
 */
import { DataSource } from "typeorm";
import { dataSourceOptions } from "@/config/database.config";
import { RegionStore } from "@/modules/region-lab/region-store.service";
import { RegionJobs } from "@/modules/region-lab/region-jobs.service";
import { RegionExecutor } from "@/modules/region-lab/worker/region-executor";
import { inspectLinuxOsContainment } from "@/modules/region-lab/worker/region-containment";

async function main() {
  const containment = inspectLinuxOsContainment();
  if (containment.required && !containment.enforced) {
    console.error(
      JSON.stringify({
        event: "region_worker_containment_refused",
        mode: containment.mode,
        reason: containment.reason,
        memoryMaxBytes: containment.memoryMaxBytes,
        pidsMax: containment.pidsMax,
      }),
    );
    process.exit(2);
  }

  const ds = new DataSource(dataSourceOptions);
  await ds.initialize();
  const store = new RegionStore(ds);
  const executor = new RegionExecutor();
  const jobs = new RegionJobs(store, executor);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ event: "region_worker_shutdown", signal }));
    try {
      await jobs.onModuleDestroy();
    } finally {
      await ds.destroy();
      process.exit(0);
    }
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  console.log(
    JSON.stringify({
      event: "region_worker_ready",
      containmentMode: containment.mode,
      enforced: containment.enforced,
      memoryMaxBytes: containment.memoryMaxBytes,
      pidsMax: containment.pidsMax,
    }),
  );
  jobs.onApplicationBootstrap();
}

main().catch((err) => {
  console.error("Region worker fatal startup error:", err?.message ?? err);
  process.exit(1);
});
