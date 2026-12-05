import { parentPort, workerData } from "node:worker_threads";
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";

// Fixed workload only. No URL, file, command, or environment-driven execution.
let pool;
try {
  if (workerData.kind === "postgres") {
    const require = createRequire(
      new URL(
        "../../../nest-boilerplate/nest-boilerplate/package.json",
        import.meta.url,
      ),
    );
    const { Pool } = require("pg");
    pool = new Pool({
      ...workerData.postgres,
      password: "",
      ssl: false,
      max: workerData.slots,
      connectionTimeoutMillis: 1500,
      idleTimeoutMillis: 1000,
      query_timeout: 3000,
      statement_timeout: 3000,
      application_name: "stressforge-region-stage8-fixture",
      options: "",
    });
    pool.on("error", () => parentPort.postMessage({ type: "pool-error" }));
    await pool.query("SELECT 1");
  }
  parentPort.postMessage({ type: "ready" });
} catch {
  parentPort.postMessage({
    type: "startup-error",
    code: "POSTGRES_UNAVAILABLE",
  });
  if (pool) await pool.end().catch(() => {});
  parentPort.close();
}

parentPort.on("message", async (message) => {
  if (message.type === "ping") {
    parentPort.postMessage({ type: "pong", id: message.id });
    return;
  }
  if (message.type === "close") {
    if (pool) await pool.end().catch(() => {});
    parentPort.close();
    return;
  }
  if (message.type !== "work") return;
  const stages = [];
  let client;
  try {
    if (pool) {
      const queued = performance.now();
      client = await pool.connect();
      const started = performance.now();
      await client.query("SELECT pg_sleep($1::double precision)", [
        workerData.workMs / 1000,
      ]);
      const ended = performance.now();
      stages.push({
        nodeId: "db",
        started,
        ended,
        processingMs: ended - started,
        queueWaitMs: started - queued,
        kind: "synthetic-postgres-pg_sleep",
      });
    } else {
      const started = performance.now();
      // Deliberately timer-bounded CPU processing, not a predicted service time.
      let checksum = 0;
      do {
        for (let i = 0; i < 256; i++)
          checksum = (checksum + Math.imul(i + checksum, 31)) | 0;
      } while (performance.now() - started < workerData.workMs);
      const ended = performance.now();
      stages.push({
        nodeId: message.nodeId,
        started,
        ended,
        processingMs: ended - started,
        queueWaitMs: 0,
        kind: "worker-cpu",
        checksum,
      });
    }
    parentPort.postMessage({ type: "done", id: message.id, stages });
  } catch {
    parentPort.postMessage({
      type: "failed",
      id: message.id,
      code: "WORK_FAILED",
    });
  } finally {
    client?.release();
  }
});
