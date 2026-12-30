import http from "node:http";
import { createHash } from "node:crypto";
import { Worker } from "node:worker_threads";
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";

const FAMILIES = [
  "single",
  "replicas",
  "pool",
  "cache",
  "queue",
  "external",
  "failover",
];
const LIMITS = Object.freeze({
  workers: 8,
  requests: 50000,
  records: 400000,
  lifetimeMs: 120000,
  connections: 1024,
});
const clock = () => performance.now();
const problem = (code) => Object.assign(new Error(code), { code });

function options(input) {
  const o = {
    replicas: 1,
    slots: 1,
    workMs: 10,
    waitingCapacity: 128,
    hitRatio: 0.8,
    quotaRps: 50,
    quotaBurst: 10,
    outageStartMs: 5000,
    outageDurationMs: 3000,
    detectionMs: 500,
    switchMs: 250,
    failbackMs: 250,
    networkDelayMs: 20,
    smoke: false,
    forceEntry: "primary",
    pgCpu1SeriesN: 200000,
    pgCpu1ExpectedChecksum: "202810434377360",
    ...input,
  };
  // Explicit allowlist; unsupported execution/configuration knobs must not disappear silently.
  const allowed = [
    "family",
    "replicas",
    "slots",
    "workMs",
    "waitingCapacity",
    "hitRatio",
    "quotaRps",
    "quotaBurst",
    "outageStartMs",
    "outageDurationMs",
    "detectionMs",
    "switchMs",
    "failbackMs",
    "networkDelayMs",
    "postgres",
    "smoke",
    "forceEntry",
    "pgCpu1SeriesN",
    "pgCpu1ExpectedChecksum",
  ];
  if (
    Object.keys(input).some((k) => !allowed.includes(k)) ||
    !FAMILIES.includes(o.family)
  )
    throw problem("INVALID_FIXTURE_OPTIONS");
  for (const [key, min, max, integer] of [
    ["replicas", 1, 8, true],
    ["slots", 1, 8, true],
    ["workMs", 0.01, 100, false],
    ["waitingCapacity", 0, 1000, true],
    ["hitRatio", 0, 1, false],
    ["quotaRps", 0.001, 10000, false],
    ["quotaBurst", 1, 1000, true],
    ["outageStartMs", 0, 60000, false],
    ["outageDurationMs", 0, 30000, false],
    ["detectionMs", 0, 10000, false],
    ["switchMs", 0, 10000, false],
    ["failbackMs", 0, 10000, false],
    ["networkDelayMs", 0, 1000, false],
  ]) {
    if (
      !Number.isFinite(o[key]) ||
      o[key] < min ||
      o[key] > max ||
      (integer && !Number.isInteger(o[key]))
    )
      throw problem(`INVALID_${key}`);
  }
  if (
    typeof o.smoke !== "boolean" ||
    !["primary", "fallback"].includes(o.forceEntry)
  ) {
    throw problem("INVALID_FIXTURE_OPTIONS");
  }
  if (
    o.forceEntry === "fallback" &&
    (o.family !== "failover" || o.outageDurationMs !== 0)
  ) {
    throw problem("FORCED_FALLBACK_REQUIRES_OUTAGE_DISABLED");
  }
  if (o.family !== "replicas" && o.family !== "queue" && o.replicas !== 1) {
    throw problem("UNSUPPORTED_REPLICA_CONFIGURATION");
  }
  const workers =
    o.family === "failover"
      ? 2 * o.slots
      : o.family === "pool"
        ? 1
        : o.replicas * o.slots;
  if (workers > LIMITS.workers) throw problem("WORKER_BOUND_EXCEEDED");
  if (o.family === "pool") {
    const p = o.postgres;
    if (
      !p ||
      Object.keys(p).some(
        (k) => !["host", "port", "database", "user"].includes(k),
      ) ||
      p.host !== "127.0.0.1" ||
      !Number.isInteger(p.port) ||
      p.port < 1024 ||
      p.port > 65535 ||
      !/^sf_[a-z0-9_]+$/.test(p.database ?? "") ||
      !/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(p.user ?? "")
    ) {
      throw problem("EXPLICIT_ISOLATED_POSTGRES_REQUIRED");
    }
    // Resolve only: loading pg happens in a worker with env:{} to prevent PG* defaults.
    try {
      createRequire(
        new URL(
          "../../../nest-boilerplate/nest-boilerplate/package.json",
          import.meta.url,
        ),
      ).resolve("pg");
    } catch {
      throw problem("BACKEND_PG_MODULE_MISSING");
    }
  } else if (o.postgres !== undefined)
    throw problem("POSTGRES_ONLY_SUPPORTED_FOR_POOL");
  return o;
}

export class WorkerFleetV5 {
  constructor(o, nodeIds, onStage, onEvent, postgres = false) {
    this.o = o;
    this.nodeIds = nodeIds;
    this.onStage = onStage;
    this.onEvent = onEvent;
    this.postgres = postgres;
    this.workers = [];
    this.waiting = [];
    this.running = new Map();
    this.next = 0;
    this.cursor = 0;
    this.probes = new Set();
    this.closed = false;
    this.available = false;
  }
  async start() {
    this.closed = false;
    try {
      for (const nodeId of this.nodeIds) await this.spawn(nodeId);
      this.available = true;
    } catch (error) {
      await this.close();
      throw error;
    }
  }
  async spawn(nodeId) {
    const worker = new Worker(
      new URL("./fixture-worker-v5.mjs", import.meta.url),
      {
        env: {},
        execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: 24, stackSizeMb: 1 },
        workerData: {
          kind: this.postgres ? "postgres" : "cpu",
          workMs: this.o.workMs,
          slots: this.o.slots,
          postgres: this.o.postgres,
          pgCpu1SeriesN: this.o.pgCpu1SeriesN,
          pgCpu1ExpectedChecksum: this.o.pgCpu1ExpectedChecksum,
        },
      },
    );
    const slotId = `${nodeId}-slot-${this.workers.length + 1}`;
    const item = { worker, nodeId, slotId, active: 0, alive: true, ready: false };
    this.workers.push(item);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(problem("WORKER_START_TIMEOUT")),
        5000,
      );
      const fail = () => {
        clearTimeout(timer);
        reject(problem("WORKER_START_FAILED"));
      };
      worker.once("error", fail);
      worker.once("exit", () => {
        item.alive = false;
        this.available = this.workers.some((w) => w.alive && w.ready);
        fail();
        for (const [id, job] of this.running)
          if (job.item === item) {
            this.running.delete(id);
            item.active--;
            job.reject(problem("WORKER_UNAVAILABLE"));
          }
        this.dispatch();
      });
      worker.on("message", (message) => {
        if (message.type === "ready") {
          clearTimeout(timer);
          item.ready = true;
          resolve();
        } else if (message.type === "startup-error") {
          clearTimeout(timer);
          reject(problem(message.code));
        } else if (message.type === "pool-error") {
          this.onEvent("pool-error", {});
        } else if (message.type === "done" || message.type === "failed") {
          const completionReceived = clock();
          const job = this.running.get(message.id);
          if (!job) return;
          this.running.delete(message.id);
          item.active--;
          const slotReleased = clock();
          if (message.type === "done") {
            const occupiedMs = slotReleased - job.started;
            for (const stage of message.stages) {
              if (!this.postgres && stage.kind === "worker-cpu") {
                // M4 V5: record the complete parent-clock occupied worker-slot span (slotReleased - reserved)
                // as the resource demand; preserve workerProcessingMs & ipcOverheadMs as diagnostic partitions only.
                this.onStage(job.rootId, {
                  nodeId: stage.nodeId,
                  slotId: item.slotId,
                  started: job.started,
                  ended: slotReleased,
                  processingMs: occupiedMs,
                  queueWaitMs: job.started - job.enqueued,
                  enqueuedMs: job.enqueued,
                  reservedMs: job.started,
                  completionReceivedMs: completionReceived,
                  slotReleasedMs: slotReleased,
                  workerProcessingMs: stage.processingMs,
                  ipcOverheadMs: occupiedMs - stage.processingMs,
                  kind: "worker-occupied",
                  checksum: stage.checksum,
                });
              } else {
                this.onStage(job.rootId, stage);
              }
            }
            this.onStage(job.rootId, {
              nodeId: "ipc",
              started: job.started,
              ended: slotReleased,
              processingMs: null,
              queueWaitMs: null,
              kind: "worker-roundtrip",
              workerProcessingMs: message.stages.reduce(
                (sum, s) => sum + s.processingMs,
                0,
              ),
            });
            job.resolve();
          } else job.reject(problem(message.code));
          this.dispatch();
        }
      });
    });
  }
  enqueue(rootId) {
    const capacity = this.postgres
      ? this.o.slots
      : this.workers.filter((w) => w.alive).length;
    if (this.closed || !this.available) return null;
    if (
      this.running.size + this.waiting.length >=
      capacity + this.o.waitingCapacity
    )
      return null;
    let resolve, reject;
    const promise = new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    });
    // Detached queue jobs attach their handler synchronously at the caller.
    this.waiting.push({
      id: ++this.next,
      rootId,
      enqueued: clock(),
      resolve,
      reject,
    });
    this.dispatch();
    return promise;
  }
  dispatch() {
    if (this.closed) return;
    while (this.waiting.length) {
      let item;
      for (let offset = 0; offset < this.workers.length; offset++) {
        const index = (this.cursor + offset) % this.workers.length;
        const candidate = this.workers[index];
        const capacity = this.postgres
          ? this.o.slots + this.o.waitingCapacity
          : 1;
        if (candidate.alive && candidate.ready && candidate.active < capacity) {
          item = candidate;
          this.cursor = (index + 1) % this.workers.length;
          break;
        }
      }
      if (!item) return;
      const job = this.waiting.shift();
      job.item = item;
      job.started = clock();
      item.active++;
      this.running.set(job.id, job);
      item.worker.postMessage({
        type: "work",
        id: job.id,
        nodeId: item.nodeId,
      });
    }
  }
  async probe() {
    const item = this.workers.find((w) => w.alive && w.ready);
    if (!item || this.closed) return false;
    const id = `probe-${++this.next}`;
    return new Promise((resolve) => {
      const finish = (value) => {
        clearTimeout(timer);
        item.worker.off("message", onMessage);
        this.probes.delete(finish);
        resolve(value);
      };
      const onMessage = (m) => {
        if (m.type === "pong" && m.id === id) finish(true);
      };
      const timer = setTimeout(() => finish(false), 1000);
      this.probes.add(finish);
      item.worker.on("message", onMessage);
      item.worker.postMessage({ type: "ping", id });
    });
  }
  async close() {
    this.closed = true;
    this.available = false;
    for (const finish of this.probes) finish(false);
    for (const job of this.waiting.splice(0))
      job.reject(problem("FIXTURE_STOPPED"));
    for (const job of this.running.values())
      job.reject(problem("FIXTURE_STOPPED"));
    this.running.clear();
    await Promise.all(
      this.workers.map(async (item) => {
        if (!item.alive) return;
        if (this.postgres) {
          const exit = new Promise((resolve) =>
            item.worker.once("exit", resolve),
          );
          item.worker.postMessage({ type: "close" });
          let timeout;
          await Promise.race([
            exit,
            new Promise((resolve) => {
              timeout = setTimeout(resolve, 500);
            }),
          ]);
          clearTimeout(timeout);
        }
        await item.worker.terminate();
        item.alive = false;
        item.active = 0;
      }),
    );
    this.workers = [];
  }
}

/**
 * Controlled physical fixture. Run in the parent's fixed child wrapper, separately
 * from its load generator. begin() returns fixture clock anchors for the IPC ACK;
 * handshake uncertainty must be recorded/validated by the parent.
 *
 * All times in stages/events/completions are ms relative to begin(). Worker times
 * use the same process performance clock. processingSamples/serviceSamples alias
 * measured processing only; queueWaitSamples exclude processing. `ipc` spans and
 * `proxy` delays are stageRecords only, never fitted processing samples.
 *
 * Topology: single app -> db; replicas app-N -> db; pool app -> db (pg_sleep);
 * cache app -> cache [hit terminal / miss backend -> db]; queue app -> db and
 * queue ACK (202), detached worker -> queue-ack; external app -> db and quota ->
 * external; failover proxy -> primary|fallback -> db. Non-PG db is a fixed Map
 * lookup, controller-local in all non-PG families, shared by the physical CPU workers. It is not a production DB or a shared serialized DB server.
 */
export async function startFixtureV5(input = {}) {
  const o = options(input);
  let anchor = clock(),
    started = false,
    stopped = false,
    stopPromise,
    failureEpoch = 0;
  let route = o.forceEntry,
    observed = true,
    nextInternalRootId = 1;
  const seenRootIds = new Set();
  // Admission caps this map at LIMITS.requests; disconnected work retains no boundary.
  const handlerReceived = new Map();
  const serviceSamples = {},
    queueWaitSamples = {},
    stageRecords = [],
    events = [],
    completions = [];
  const counters = {
    received: 0,
    accepted: 0,
    rejected: 0,
    succeeded: 0,
    failed: 0,
    invalidRootIds: 0,
    duplicateRootIds: 0,
    cacheHits: 0,
    cacheMisses: 0,
    quotaRejected: 0,
    enqueued: 0,
    acknowledged: 0,
    jobFailed: 0,
    abandoned: 0,
    httpCompleted: 0,
    recordingOverflow: 0,
  };
  const timers = new Map(),
    fleets = [],
    pending = new Set(),
    jobs = new Map();
  const db = new Map([["fixed-record", 17]]);
  const cache = new Map(
    Array.from({ length: 1024 }, (_, i) => [`hit-${i}`, 17]),
  );
  let tokens = o.quotaBurst,
    tokenTime = clock();
  const relative = (time) => time - anchor;
  function event(type, detail = {}) {
    if (events.length >= LIMITS.records) {
      counters.recordingOverflow++;
      return;
    }
    const now = clock();
    events.push({ type, atMs: relative(now), monotonicMs: now, ...detail });
    return events.at(-1);
  }
  function record(rootId, stage) {
    if (stageRecords.length >= LIMITS.records) {
      counters.recordingOverflow++;
      return;
    }
    const { started: from, ended: to, ...rest } = stage;
    stageRecords.push({
      rootId,
      ...rest,
      startedMs: relative(from),
      completedMs: relative(to),
    });
    if (stage.processingMs !== null) {
      (serviceSamples[stage.nodeId] ??= []).push(stage.processingMs);
      (queueWaitSamples[stage.nodeId] ??= []).push(stage.queueWaitMs ?? 0);
    }
  }
  function local(rootId, nodeId, kind, operation) {
    const from = clock();
    const value = operation();
    const to = clock();
    record(rootId, {
      nodeId,
      kind,
      started: from,
      ended: to,
      processingMs: to - from,
      queueWaitMs: 0,
    });
    return value;
  }
  function later(ms, fn) {
    if (stopped) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!stopped) {
        const task = Promise.resolve()
          .then(fn)
          .catch(() => event("transition-error"));
        pending.add(task);
        task.finally(() => pending.delete(task));
      }
    }, ms);
    timers.set(timer, null);
    return timer;
  }
  function delay(ms) {
    return new Promise((resolve) => {
      if (stopped || ms === 0) return resolve();
      const timer = setTimeout(() => {
        timers.delete(timer);
        resolve();
      }, ms);
      timers.set(timer, resolve);
    });
  }
  const makeFleet = (ids, postgres = false) => {
    const fleet = new WorkerFleetV5(o, ids, record, event, postgres);
    fleets.push(fleet);
    return fleet;
  };
  let main, primary, fallback;
  const deployments = [];
  const server = http.createServer();
  server.maxConnections = LIMITS.connections;
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  // Leave a positive reusable lifetime after Node's default 1000ms agent safety buffer.
  // This is idle time after a response; request deadlines and work retention stay unchanged.
  server.keepAliveTimeout = 5000;
  server.maxHeadersCount = 32;
  const sockets = new Set();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  async function stop() {
    if (stopPromise) return stopPromise;
    stopped = true;
    handlerReceived.clear();
    event("stopped");
    stopPromise = (async () => {
      for (const [timer, resolve] of timers) {
        clearTimeout(timer);
        resolve?.();
      }
      timers.clear();
      const closed = new Promise((resolve) => {
        if (server.listening) server.close(resolve);
        else resolve();
      });
      for (const socket of sockets) socket.destroy();
      await Promise.all(fleets.map((fleet) => fleet.close()));
      await Promise.allSettled([...pending]);
      await closed;
    })();
    return stopPromise;
  }
  try {
    if (o.family === "failover") {
      primary = makeFleet(Array.from({ length: o.slots }, () => "primary"));
      fallback = makeFleet(Array.from({ length: o.slots }, () => "fallback"));
      await primary.start();
      await fallback.start();
    } else if (o.family === "replicas") {
      for (let i = 0; i < o.replicas; i++) {
        const fleet = makeFleet(
          Array.from({ length: o.slots }, () => `app-${i + 1}`),
        );
        deployments.push(fleet);
        await fleet.start();
      }
    } else {
      const ids =
        o.family === "pool"
          ? ["db"]
          : Array.from({ length: o.replicas * o.slots }, (_, i) =>
              o.family === "replicas"
                ? `app-${Math.floor(i / o.slots) + 1}`
                : ({ queue: "worker", external: "external", cache: "backend" }[
                    o.family
                  ] ?? "app"),
            );
      main = makeFleet(ids, o.family === "pool");
      await main.start();
    }
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  } catch (error) {
    await stop();
    throw error;
  }

  function finish(rootId, response, status, detail = {}) {
    if (status < 400) counters.succeeded++;
    else if (status === 429 || status === 503) counters.rejected++;
    else counters.failed++;
    const at = clock();
    completions.push({
      rootId,
      kind: "service",
      status,
      completedMs: relative(at),
      ...detail,
    });
    // This is server response-finish observation, not client receipt.
    response.once("finish", () => {
      counters.httpCompleted++;
      completions.push({
        rootId,
        kind: "http",
        status,
        completedMs: relative(clock()),
        ...detail,
      });
      event("http-response-finished", { rootId, status });
    });
    if (!response.destroyed && !response.writableEnded) {
      const encodedPayload = JSON.stringify({ rootId, ...detail });
      response.writeHead(status, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      const received = handlerReceived.get(rootId);
      handlerReceived.delete(rootId);
      if (received !== undefined)
        record(rootId, {
          nodeId: "http-boundary",
          kind: "server-pre-end",
          started: received,
          ended: clock(),
          processingMs: null,
          queueWaitMs: null,
          statusCode: status,
        });
      response.end(encodedPayload);
    } else handlerReceived.delete(rootId);
  }
  async function handle(request, response) {
    const handlerEntry = clock();
    request.resume();
    if (request.method !== "GET" || request.url !== "/") {
      response.writeHead(404);
      response.end();
      return;
    }
    if (
      stopped ||
      !started ||
      counters.received >= LIMITS.requests ||
      stageRecords.length > LIMITS.records - 16
    ) {
      response.writeHead(503);
      response.end();
      return;
    }
    const headerCount = request.rawHeaders.reduce(
      (count, value, index) =>
        count +
        (index % 2 === 0 && value.toLowerCase() === "x-sf-root-id" ? 1 : 0),
      0,
    );
    const supplied = request.headers["x-sf-root-id"];
    let rootId;
    if (headerCount > 0) {
      if (
        headerCount !== 1 ||
        typeof supplied !== "string" ||
        !/^(0|[1-9][0-9]{0,4})$/.test(supplied) ||
        !Number.isSafeInteger(Number(supplied)) ||
        Number(supplied) > LIMITS.requests
      ) {
        counters.invalidRootIds++;
        response.writeHead(400);
        response.end();
        return;
      }
      rootId = Number(supplied);
    } else {
      while (seenRootIds.has(nextInternalRootId)) nextInternalRootId++;
      rootId = nextInternalRootId++;
    }
    if (seenRootIds.has(rootId)) {
      counters.duplicateRootIds++;
      response.writeHead(409);
      response.end();
      return;
    }
    seenRootIds.add(rootId);
    handlerReceived.set(rootId, handlerEntry);
    response.once("close", () => handlerReceived.delete(rootId));
    const arrivalIndex = counters.received++;
    const received = clock();
    const decisions = local(
      rootId,
      "controller",
      "http-controller-dispatch",
      () => ({
        replica:
          o.family === "replicas"
            ? createHash("sha256")
                .update("stage8-physical-replica:" + arrivalIndex)
                .digest()
                .readUInt32BE(0) % o.replicas
            : 0,
        cache:
          o.family === "cache"
            ? (createHash("sha256")
                .update("stage8-physical-cache:" + arrivalIndex)
                .digest()
                .readUInt32BE(0) +
                0.5) /
              4294967296
            : 0,
      }),
    );
    try {
      if (["pool", "cache", "queue", "external"].includes(o.family)) {
        local(rootId, "app", "controller-app-front", () =>
          db.has("fixed-record"),
        );
      }
      if (o.family === "queue" || o.family === "external") {
        local(rootId, "db", "synthetic-readonly-map", () =>
          db.get("fixed-record"),
        );
      }
      if (o.family === "cache") {
        const desiredHit = decisions.cache < o.hitRatio;
        const key = `${desiredHit ? "hit" : "miss"}-${rootId % 1024}`;
        const hit = local(rootId, "cache", "prewarmed-map-lookup", () =>
          cache.has(key),
        );
        if (hit) {
          counters.cacheHits++;
          counters.accepted++;
          finish(rootId, response, 200, { cache: "hit" });
          return;
        }
        counters.cacheMisses++;
      }
      if (o.family === "external") {
        const allowed = local(rootId, "quota", "monotonic-token-bucket", () => {
          const now = clock();
          tokens = Math.min(
            o.quotaBurst,
            tokens + ((now - tokenTime) * o.quotaRps) / 1000,
          );
          tokenTime = now;
          if (tokens < 1) return false;
          tokens--;
          return true;
        });
        if (!allowed) {
          counters.quotaRejected++;
          finish(rootId, response, 429);
          return;
        }
      }
      let fleet =
        o.family === "replicas" ? deployments[decisions.replica] : main;
      const deployment =
        o.family === "replicas" ? `app-${decisions.replica + 1}` : undefined;
      let selectedRoute;
      if (o.family === "failover") {
        const from = clock();
        await delay(o.networkDelayMs);
        record(rootId, {
          nodeId: "proxy",
          kind: "application-proxy-request-delay",
          started: from,
          ended: clock(),
          processingMs: null,
          queueWaitMs: null,
        });
        selectedRoute = route;
        fleet = route === "primary" ? primary : fallback;
      }
      if (o.family === "failover")
        event("dispatch-selected", {
          rootId,
          target: selectedRoute,
          route: selectedRoute,
        });
      let work;
      if (o.family === "queue") {
        work = local(rootId, "queue", "fifo-enqueue", () => {
          const promise = fleet.enqueue(rootId);
          if (promise) {
            jobs.set(rootId, received);
            counters.enqueued++;
          }
          return promise;
        });
      } else work = fleet.enqueue(rootId);
      if (!work) {
        finish(rootId, response, 503, {
          reason: "unavailable-or-capacity",
          ...(deployment ? { deployment } : {}),
        });
        return;
      }
      counters.accepted++;
      if (o.family === "queue") {
        const completion = work.then(
          () => {
            local(rootId, "queue-ack", "fifo-job-ack", () => {
              jobs.delete(rootId);
              counters.acknowledged++;
            });
            const completedMs = relative(clock());
            completions.push({
              rootId,
              kind: "job",
              status: "acknowledged",
              completedMs,
            });
            event("job-acknowledged", { rootId });
          },
          () => {
            jobs.delete(rootId);
            if (stopped) counters.abandoned++;
            else counters.jobFailed++;
            completions.push({
              rootId,
              kind: "job",
              status: stopped ? "abandoned" : "failed",
              completedMs: relative(clock()),
            });
            event(stopped ? "job-abandoned" : "job-failed", { rootId });
          },
        );
        pending.add(completion);
        completion.finally(() => pending.delete(completion));
        finish(rootId, response, 202, { enqueued: true });
        return;
      }
      await work;
      if (["single", "replicas", "cache", "failover"].includes(o.family)) {
        local(rootId, "db", "synthetic-readonly-map", () =>
          db.get("fixed-record"),
        );
      }
      if (o.family === "failover") {
        const from = clock();
        await delay(o.networkDelayMs);
        record(rootId, {
          nodeId: "proxy",
          kind: "application-proxy-response-delay",
          started: from,
          ended: clock(),
          processingMs: null,
          queueWaitMs: null,
        });
      }
      finish(
        rootId,
        response,
        200,
        selectedRoute
          ? { route: selectedRoute }
          : deployment
            ? { deployment }
            : {},
      );
    } catch {
      finish(rootId, response, 500, {
        reason: stopped ? "fixture-stopped" : "worker-failed",
      });
    } finally {
      const ended = clock();
      record(rootId, {
        nodeId: "http",
        kind: "server-handler-span",
        started: received,
        ended,
        processingMs: null,
        queueWaitMs: null,
      });
    }
  }
  server.on("request", (request, response) => {
    const task = handle(request, response);
    pending.add(task);
    task.finally(() => pending.delete(task));
  });
  async function begin() {
    if (stopped) throw problem("FIXTURE_STOPPED");
    if (started) return { ...events.find((e) => e.type === "clock-started") };
    anchor = clock();
    tokenTime = anchor;
    tokens = o.quotaBurst;
    started = true;
    const start = event("clock-started", {
      fixturePid: process.pid,
      timeOriginMs: performance.timeOrigin,
      anchorMonotonicMs: anchor,
      anchorEpochMs: performance.timeOrigin + anchor,
      forceEntry: o.forceEntry,
    });
    if (o.family === "failover" && o.outageDurationMs > 0)
      later(o.outageStartMs, async () => {
        await primary.close();
        if (stopped) return;
        const epoch = ++failureEpoch;
        event("primary-failure", { availability: "worker-terminated" });
        later(o.detectionMs, async () => {
          const healthy = await primary.probe();
          if (stopped) return;
          event("health-observation", { healthy, target: "primary" });
          if (stopped || epoch !== failureEpoch || healthy) return;
          observed = false;
          event("observed-failure");
          later(o.switchMs, () => {
            if (!observed && epoch === failureEpoch) {
              route = "fallback";
              event("switch-complete");
            }
          });
        });
        later(o.outageDurationMs, async () => {
          await primary.start();
          if (stopped) {
            await primary.close();
            return;
          }
          event("recovery", { availability: "worker-ready" });
          later(o.detectionMs, async () => {
            const healthy = await primary.probe();
            if (stopped) return;
            event("health-observation", { healthy, target: "primary" });
            if (stopped || epoch !== failureEpoch || !healthy) return;
            observed = true;
            event("observed-recovery");
            later(o.failbackMs, () => {
              if (observed && epoch === failureEpoch) {
                route = "primary";
                event("failback-complete");
              }
            });
          });
        });
      });
    return { ...start };
  }
  later(LIMITS.lifetimeMs, () => {
    void stop();
  });
  const nodeDescriptions = {
    controller: "synchronous HTTP dispatch bookkeeping; excludes async waits",
    app:
      o.family === "single"
        ? "timer-bounded physical worker CPU"
        : "synchronous controller front Map.has",
    db:
      o.family === "pool"
        ? "real PG Pool SELECT pg_sleep; acquire wait excluded from sample; query includes loopback transport"
        : "actual shared controller-local read-only synthetic Map lookup, not PostgreSQL; after worker CPU except queue/external front reads",
    cache:
      "prewarmed immutable Map; deterministic evenly distributed hit/miss key stream; misses never populate",
    backend: "physical worker CPU on cache misses",
    worker: "detached physical FIFO consumer CPU",
    queue: "bounded FIFO enqueue; 202 HTTP ACK before job completion",
    "queue-ack": "remove actual completed job from backlog",
    quota:
      "actual monotonic token bucket check; exhausted requests receive 429",
    external:
      "controlled physical worker CPU behind quota; no commercial provider or scaled quota",
    primary: "terminable physical primary worker CPU",
    fallback: "independent physical fallback worker CPU",
  };
  const nodeIds = [
    "controller",
    "db",
    ...(o.family === "replicas"
      ? Array.from({ length: o.replicas }, (_, i) => `app-${i + 1}`)
      : {
          single: ["app"],
          pool: ["app"],
          cache: ["app", "cache", "backend"],
          queue: ["app", "queue", "worker", "queue-ack"],
          external: ["app", "quota", "external"],
          failover: ["primary", "fallback"],
        }[o.family]),
  ];
  for (const nodeId of nodeIds) {
    serviceSamples[nodeId] = [];
    queueWaitSamples[nodeId] = [];
  }
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    metadata: {
      family: o.family,
      fixturePid: process.pid,
      smoke: o.smoke,
      limits: LIMITS,
      config: {
        ...o,
        postgres: o.postgres
          ? {
              host: o.postgres.host,
              port: o.postgres.port,
              database: o.postgres.database,
              user: o.postgres.user,
            }
          : undefined,
      },
      cacheSelection:
        o.family === "cache"
          ? "independent SHA256 ordinal Bernoulli stream selects prewarmed hit or absent miss key; fixed hit probability, no periodic thinning"
          : undefined,
      replicaRouting:
        o.family === "replicas"
          ? "independent SHA256 ordinal routing stream modulo replicas; equal-weight random partition for registered2 replicas, finite per-deployment FIFO; no first-free reroute; independent of simulator and correlation header"
          : undefined,
      samplePolicy:
        "raw measured durations, including zero; no flooring, padding, distribution choice or sample sufficiency acceptance in fixture; parent must refuse unsupported fits",
      rootIdPolicy:
        "x-sf-root-id is canonical decimal integer 0..50000, unique for fixture lifetime; duplicate409/malformed400; absent header allocates next unused positive integer; at most50000 roots",
      clock:
        "performance.now in fixture process; timestamps relative to begin ACK anchor",
      nodeIds,
      nodes: Object.fromEntries(
        nodeIds.map((id) => [
          id,
          nodeDescriptions[id] ?? "physical replica worker CPU",
        ]),
      ),
      topology: {
        single: "app -> db",
        replicas:
          "independent equal-weight hash partition -> per-app-N finite FIFO/slots -> shared Map db",
        pool: "app -> real PG Pool -> db pg_sleep",
        cache: "app -> cache; miss -> backend -> db; hit terminal",
        queue: "app -> db and queue(202); detached FIFO worker -> queue-ack",
        external: "app -> db and quota -> external; denied quota -> HTTP429",
        failover: "proxy delay -> primary|fallback -> db -> proxy delay",
      }[o.family],
      limitations: [
        "controlled timer-bounded CPU, synthetic Map leaf and/or pg_sleep; not production hardware",
        "parent must isolate fixture HTTP process from load generator",
        "no socket/HTTP overhead subtraction from processing; ipc/http/proxy spans recorded separately",
        "Map processing can be below measurable resolution; parent must reject insufficient or zero samples",
        "all client-disconnected work continues until completion or explicit fixture stop",
        "failover is worker termination/recreation with application-proxy delay, not netem",
        "worker creation contributes actual recovery duration; probes may wait for busy CPU workers",
        "rootId uses validated x-sf-root-id verbatim when supplied; internal ids are used only without that header",
        "pool requires loopback, explicit sf_ disposable database and user; pg worker inherits no environment",
        "queue HTTP202 is enqueue acceptance, not job throughput; use job completion records",
        "finite buffers/record/lifetime caps are validity limits, never silently extrapolate",
      ],
    },
    begin,
    stop,
    async metrics() {
      return structuredClone({
        family: o.family,
        started,
        stopped,
        elapsedMs: relative(clock()),
        serviceSamples,
        processingSamples: serviceSamples,
        queueWaitSamples,
        stageRecords,
        events,
        completions,
        counters,
        remainingJobs: jobs.size,
        route,
        pools: fleets.map((f) => ({
          nodeIds: f.nodeIds,
          active: f.running.size,
          waiting: f.waiting.length,
          waitingCapacity: o.waitingCapacity,
          available: f.available,
        })),
        active: fleets.reduce((sum, f) => sum + f.running.size, 0),
        waiting: fleets.reduce((sum, f) => sum + f.waiting.length, 0),
        validity: {
          recordingComplete: counters.recordingOverflow === 0,
          requestLimitReached: counters.received >= LIMITS.requests,
          rootIdsValid:
            counters.invalidRootIds === 0 && counters.duplicateRootIds === 0,
        },
      });
    },
  };
}
