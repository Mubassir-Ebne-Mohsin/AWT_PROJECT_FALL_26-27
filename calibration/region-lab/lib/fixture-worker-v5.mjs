/** Additive V5 fixture worker:
 *  - CPU mode: fixed workMs spin returning exact worker-local processing span (parent wraps full occupied slot span).
 *  - PG-CPU1 mode (pool family): replaces pg_sleep with deterministic 200,000-row generate_series bigint aggregation
 *    (expected checksum 202810434377360, jit=off, max_parallel_workers_per_gather=0) over an explicit FIFO allocator
 *    of `slots` persistent pre-warmed pg.Client connections, recording acquire/query/release boundaries and
 *    conservative full leaseUpperMs = releaseEndMs - acquireEndMs as the db demand. */
import { parentPort, workerData } from "node:worker_threads";
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";

const PG_CPU1_SQL =
  "SELECT sum((g * 48271::bigint) % 2147483647::bigint)::text AS checksum " +
  "FROM pg_catalog.generate_series(1::bigint, $1::bigint) AS series(g)";
const PG_CPU1_SESSION_SQL =
  "SET jit = 'off'; SET max_parallel_workers_per_gather = '0'; SET work_mem = '16MB'; SET statement_timeout = '2000ms';";

const seriesN = String(workerData.pgCpu1SeriesN ?? 200000);
const expectedChecksum = String(workerData.pgCpu1ExpectedChecksum ?? "202810434377360");

class ExplicitFifoClientPool {
  constructor(clients) {
    this.all = clients;
    this.free = clients.map((client, index) => ({ client, index }));
    this.waiters = [];
    this.closed = false;
  }
  acquire() {
    if (this.closed) return Promise.reject(new Error("POOL_CLOSED"));
    if (this.free.length > 0) return Promise.resolve(this.free.shift());
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }
  release(entry) {
    if (this.closed) return;
    if (this.waiters.length > 0) {
      const next = this.waiters.shift();
      next.resolve(entry);
    } else {
      this.free.push(entry);
    }
  }
  async close() {
    this.closed = true;
    for (const w of this.waiters.splice(0)) w.reject(new Error("POOL_CLOSED"));
    await Promise.all(this.all.map((c) => c.end().catch(() => {})));
  }
}

let pgPool = null;
try {
  if (workerData.kind === "postgres") {
    const require = createRequire(
      new URL(
        "../../../nest-boilerplate/nest-boilerplate/package.json",
        import.meta.url,
      ),
    );
    const Client = require("pg/lib/client");
    const slots = workerData.slots;
    if (!Number.isInteger(slots) || slots < 1 || slots > 8) {
      throw new Error("INVALID_SLOTS");
    }
    const clients = [];
    for (let i = 0; i < slots; i++) {
      const client = new Client({
        ...workerData.postgres,
        password: "",
        ssl: false,
        connectionTimeoutMillis: 2000,
        query_timeout: 3000,
        statement_timeout: 2000,
        application_name: `stressforge-region-v5-pgcpu1-${i + 1}`,
      });
      client.on("error", () => parentPort.postMessage({ type: "pool-error" }));
      await client.connect();
      await client.query(PG_CPU1_SESSION_SQL);
      // Warmup verification query against the deterministic oracle before declaring ready
      const check = await client.query(PG_CPU1_SQL, [seriesN]);
      if (check.rows?.[0]?.checksum !== expectedChecksum) {
        throw new Error("PG_CPU1_CHECKSUM_MISMATCH");
      }
      clients.push(client);
    }
    pgPool = new ExplicitFifoClientPool(clients);
  }
  parentPort.postMessage({ type: "ready" });
} catch (err) {
  parentPort.postMessage({
    type: "startup-error",
    code: err?.message === "PG_CPU1_CHECKSUM_MISMATCH" ? "PG_CPU1_CHECKSUM_MISMATCH" : "POSTGRES_UNAVAILABLE",
  });
  if (pgPool) await pgPool.close().catch(() => {});
  parentPort.close();
}

parentPort.on("message", async (message) => {
  if (message.type === "ping") {
    parentPort.postMessage({ type: "pong", id: message.id });
    return;
  }
  if (message.type === "close") {
    if (pgPool) await pgPool.close().catch(() => {});
    parentPort.close();
    return;
  }
  if (message.type !== "work") return;

  const stages = [];
  let entry = null;
  let released = false;
  try {
    if (pgPool) {
      const acquireStartMs = performance.now();
      entry = await pgPool.acquire();
      const acquireEndMs = performance.now();
      const queryStartMs = performance.now();
      const res = await entry.client.query(PG_CPU1_SQL, [seriesN]);
      const queryEndMs = performance.now();
      const checksum = res.rows?.[0]?.checksum ?? null;
      const checksumValid = checksum === expectedChecksum;
      const releaseStartMs = performance.now();
      pgPool.release(entry);
      released = true;
      const releaseEndMs = performance.now();

      if (!checksumValid) {
        parentPort.postMessage({
          type: "failed",
          id: message.id,
          code: "PG_CPU1_CHECKSUM_MISMATCH",
        });
        return;
      }

      const queryElapsedMs = queryEndMs - queryStartMs;
      const leaseLowerMs = releaseStartMs - acquireEndMs;
      const leaseUpperMs = releaseEndMs - acquireEndMs;
      stages.push({
        nodeId: "db",
        started: acquireEndMs,
        ended: releaseEndMs,
        processingMs: leaseUpperMs,
        queueWaitMs: acquireEndMs - acquireStartMs,
        kind: "pg-cpu1-lease",
        clientIndex: entry.index,
        acquireStartMs,
        acquireEndMs,
        queryStartMs,
        queryEndMs,
        releaseStartMs,
        releaseEndMs,
        queryElapsedMs,
        leaseLowerMs,
        leaseUpperMs,
        checksum,
        checksumValid,
      });
    } else {
      const started = performance.now();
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
    if (entry && !released && pgPool) {
      pgPool.release(entry);
      released = true;
    }
    parentPort.postMessage({
      type: "failed",
      id: message.id,
      code: "WORK_FAILED",
    });
  }
});
