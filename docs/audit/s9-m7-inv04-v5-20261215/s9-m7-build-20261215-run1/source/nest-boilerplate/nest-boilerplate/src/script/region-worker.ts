import { writeFileSync, renameSync, unlinkSync } from 'node:fs';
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
import { inspectReleaseContainment } from "@/modules/region-lab/worker/region-release-containment";

async function main() {
  const containment = inspectReleaseContainment();
  if (!containment.required || !containment.enforced) {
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
  const executor = new RegionExecutor(undefined, undefined, {
    onQuarantine: () => {
      console.error(
        "Region worker quarantined; terminating dedicated container",
      );
      setImmediate(() => process.exit(2));
    },
  });
  const jobs = new RegionJobs(store, executor);

  const heartbeatPath = '/tmp/region-lab-worker-health.json';
  const heartbeat = () => {
    try {
      writeFileSync(heartbeatPath + '.tmp', JSON.stringify({ format: 'SF_WORKER_HEARTBEAT_V1', observedAt: Date.now(), dispatchEnabled: process.env.REGION_LAB_DISPATCH_ENABLED !== 'false', state: jobs.operationalState() }), { mode: 0o600 });
      renameSync(heartbeatPath + '.tmp', heartbeatPath);
    } catch { /* Missing evidence makes private diagnostics unready. */ }
  };
  const heartbeatTimer = setInterval(heartbeat, 5000);
  heartbeatTimer.unref();
  heartbeat();
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(heartbeatTimer);
    try { unlinkSync(heartbeatPath); } catch {}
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
