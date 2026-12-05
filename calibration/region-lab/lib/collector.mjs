import http from "node:http";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import os from "node:os";

export function arrivalOffsets({
  rps,
  durationMs,
  arrival = "poisson",
  seed = 1,
  maxRequests = 100000,
}) {
  if (
    !Number.isFinite(rps) ||
    rps <= 0 ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0 ||
    durationMs > 3600000 ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 4294967295 ||
    !["poisson", "constant_rate"].includes(arrival)
  )
    throw new Error("Invalid bounded arrival input");
  const out = [];
  let t = 0,
    counter = 0;
  while (true) {
    if (arrival === "poisson") {
      const u =
        (createHash("sha256")
          .update(`stage8-arrivals-v1:${seed}:${counter++}`)
          .digest()
          .readUInt32BE(0) +
          0.5) /
        4294967296;
      t += (-Math.log1p(-u) * 1000) / rps;
    }
    if (t >= durationMs) break;
    if (out.length >= maxRequests) throw new Error("Arrival budget exceeded");
    out.push(t);
    if (arrival === "constant_rate") t = (out.length * 1000) / rps;
  }
  return out;
}

export function terminalOutcome({
  nowMs,
  scheduledMs,
  deadlineMs,
  statusCode,
  error = false,
}) {
  if (nowMs - scheduledMs >= deadlineMs) return "timeout";
  if (error) return "error";
  return statusCode >= 200 && statusCode < 300
    ? "success"
    : statusCode === 429 || statusCode === 503
      ? "rejected"
      : "error";
}

/** Physical HTTP collection only. No simulation, fitting or acceptance decisions here. */
export async function collect({
  url,
  rps,
  durationMs,
  warmupMs = 0,
  deadlineMs = 1000,
  drainMs = 3000,
  arrival = "poisson",
  seed = 1,
  maxOutstandingRequests = 1000,
  memoryEveryMs = 1000,
  onProgress = () => {},
  beforeStart = null,
  arrivalPlan = null,
  plannedCell = null,
}) {
  const target = new URL(url);
  if (
    target.protocol !== "http:" ||
    target.hostname !== "127.0.0.1" ||
    target.username ||
    target.password ||
    target.pathname !== "/" ||
    target.search ||
    target.hash ||
    ![durationMs, warmupMs, deadlineMs, drainMs, memoryEveryMs].every(
      Number.isFinite,
    ) ||
    durationMs <= 0 ||
    warmupMs < 0 ||
    warmupMs > 120000 ||
    deadlineMs <= 0 ||
    deadlineMs > 60000 ||
    drainMs < 0 ||
    drainMs > 60000 ||
    memoryEveryMs < 1 ||
    [3000, 5001, 5433, 6379, 55468].includes(Number(target.port)) ||
    !Number.isInteger(maxOutstandingRequests) ||
    maxOutstandingRequests < 1 ||
    maxOutstandingRequests > 1000
  )
    throw new Error(
      "Only bounded task-owned loopback HTTP fixtures are supported",
    );
  let roots, arrivalPlanSha256;
  if (arrivalPlan !== null || plannedCell !== null) {
    if (
      !arrivalPlan ||
      !plannedCell ||
      arrival !== "poisson" ||
      plannedCell.rps !== rps ||
      plannedCell.seed !== seed ||
      plannedCell.timing?.warmupMs !== warmupMs ||
      plannedCell.timing?.durationMs !== durationMs ||
      typeof plannedCell.cellId !== "string" ||
      typeof plannedCell.phase !== "string"
    )
      throw new Error("INVALID_COLLECTION_ARRIVAL_PLAN_CELL");
    // Lazy import preserves legacy collection and avoids import-time cycle calls:
    // v3-method uses this module's arrivalOffsets only inside its functions.
    const { validateArrivalPlan } = await import("./v3-method.mjs");
    validateArrivalPlan(arrivalPlan, plannedCell);
    roots = arrivalPlan.roots.map(({ id, scheduledMs }) => ({ id, scheduledMs }));
    arrivalPlanSha256 = arrivalPlan.sha256;
  } else {
    roots = arrivalOffsets({
      rps,
      durationMs: warmupMs + durationMs,
      arrival,
      seed,
    }).map((scheduledMs, id) => ({ id, scheduledMs }));
  }
  const records = roots.map(({ id, scheduledMs }) => ({
    id,
    scheduledMs,
    sentMs: null,
    completedMs: null,
    status: "unresolved",
    ...(arrivalPlanSha256 === undefined ? {} : { statusCode: null }),
    transportDiagnostic: {
      socketAssigned: false,
      connected: false,
      reusedSocket: false,
      writeFinished: false,
      terminalSource: null,
      errorCode: null,
      errorSyscall: null,
    },
  }));
  const agent = new http.Agent({
    keepAlive: true,
    maxSockets: maxOutstandingRequests,
    maxFreeSockets: maxOutstandingRequests,
  });
  const live = new Map(),
    memory = [];
  const preparedAt = performance.now();
  let anchor;
  try {
    anchor = beforeStart ? await beforeStart() : null;
  } catch (error) {
    agent.destroy();
    throw error;
  }
  const started = anchor?.beginAckMs ?? performance.now();
  const actualStart = performance.now();
  if (
    !Number.isFinite(started) ||
    started > actualStart ||
    (anchor &&
      (!Number.isFinite(anchor.beginSentMs) || anchor.beginSentMs > started))
  ) {
    agent.destroy();
    throw new Error("INVALID_COLLECTION_SESSION_ANCHOR");
  }
  const clockEvidence = {
    sessionAnchor: anchor ? "fixture-begin-ack" : "collector-local",
    schedulePreparedBeforeBegin: !!anchor,
    preparedAtMs: preparedAt,
    beginSentMs: anchor?.beginSentMs ?? null,
    beginAckMs: anchor?.beginAckMs ?? null,
    actualStartLagMs: actualStart - started,
    uncertaintyBoundMs: anchor
      ? started - anchor.beginSentMs + actualStart - started
      : null,
  };
  let next = 0,
    lastMemory = -Infinity,
    lastProgress = -Infinity,
    maxPending = 0,
    bytes = 0,
    bytesOversized = 0,
    collectorFailure = null;
  const end = warmupMs + durationMs,
    finishBy = end + deadlineMs + drainMs + 5000;
  const errorsByCode = Object.create(null),
    lateErrorsByCode = Object.create(null);
  const safeCode = (v) =>
    typeof v === "string" && /^[A-Z][A-Z0-9_]{0,47}$/.test(v) ? v : "UNKNOWN";
  const safeSyscall = (v) =>
    typeof v === "string" && /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(v) ? v : null;
  const tally = (counts, code) => {
    const key =
      Object.hasOwn(counts, code) || Object.keys(counts).length < 32
        ? code
        : "OTHER";
    counts[key] = (counts[key] ?? 0) + 1;
  };
  const elapsed = () => performance.now() - started;
  const finish = (rec, status, source = "unknown", error = null) => {
    if (rec.status !== "unresolved") {
      if (error) tally(lateErrorsByCode, safeCode(error.code));
      return;
    }
    rec.transportDiagnostic.terminalSource = source;
    if (error) {
      rec.transportDiagnostic.errorCode = safeCode(error.code);
      rec.transportDiagnostic.errorSyscall = safeSyscall(error.syscall);
      tally(errorsByCode, rec.transportDiagnostic.errorCode);
    }
    const ended = elapsed();
    if (arrivalPlanSha256 !== undefined && typeof status === "number")
      rec.statusCode = status;
    if (status === "not_sent" || rec.sentMs === null) {
      rec.notSentReason ??= "transport_before_write";
      rec.status = "not_sent";
      rec.sentMs = null;
      rec.completedMs = null;
      rec.terminalAtMs = ended;
    } else {
      rec.completedMs = ended;
      rec.status = terminalOutcome({
        nowMs: ended,
        scheduledMs: rec.scheduledMs,
        deadlineMs,
        statusCode: status,
        error: typeof status !== "number",
      });
    }
    const state = live.get(rec.id);
    if (state) {
      clearTimeout(state.timer);
      live.delete(rec.id);
    }
  };
  const send = (rec) => {
    const now = elapsed();
    if (
      now - rec.scheduledMs >= deadlineMs ||
      live.size >= maxOutstandingRequests
    ) {
      rec.notSentReason =
        now - rec.scheduledMs >= deadlineMs
          ? "expired_schedule"
          : "outstanding_cap";
      finish(rec, "not_sent", rec.notSentReason);
      return;
    }
    let req;
    try {
      req = http.get(
        target,
        { agent, headers: { "x-sf-root-id": String(rec.id) } },
        (res) => {
          let responseBytes = 0;
          res.on("data", (chunk) => {
            responseBytes += chunk.length;
            bytes += chunk.length;
            if (responseBytes > 65536) {
              bytesOversized++;
              req.destroy(
                Object.assign(
                  new Error("Fixture response exceeded byte bound"),
                  {
                    code: "RESPONSE_LIMIT",
                  },
                ),
              );
            }
          });
          res.on("end", () => finish(rec, res.statusCode ?? 0, "response_end"));
          res.on("error", (error) =>
            finish(rec, "error", "response_error", error),
          );
          res.resume();
        },
      );
    } catch (error) {
      finish(rec, "error", "request_create_error", error);
      return;
    }
    req.on("socket", (socket) => {
      if (rec.status !== "unresolved") return;
      rec.transportDiagnostic.socketAssigned = true;
      rec.transportDiagnostic.reusedSocket = !!req.reusedSocket;
      const connected = () => {
        if (rec.status === "unresolved")
          rec.transportDiagnostic.connected = true;
      };
      if (socket.connecting) socket.once("connect", connected);
      else connected();
    });
    req.on("finish", () => {
      if (rec.status === "unresolved" && rec.sentMs === null) {
        rec.transportDiagnostic.writeFinished = true;
        rec.sentMs = elapsed();
      }
    });
    req.on("error", (error) => finish(rec, "error", "request_error", error));
    const state = { req, timer: null };
    const expire = () => {
      const left = rec.scheduledMs + deadlineMs - elapsed();
      if (left > 0) {
        state.timer = setTimeout(expire, Math.max(1, left));
        return;
      }
      finish(rec, "timeout", "deadline");
      req.destroy();
    };
    state.timer = setTimeout(
      expire,
      Math.max(1, deadlineMs - (now - rec.scheduledMs)),
    );
    live.set(rec.id, state);
    maxPending = Math.max(maxPending, live.size);
  };
  try {
    await new Promise((resolve, reject) => {
      const tick = () => {
        try {
          const now = elapsed();
          if (now - lastMemory >= memoryEveryMs) {
            memory.push({
              elapsedMs: now,
              availableMiB: os.freemem() / 1048576,
              collectorRssMiB: process.memoryUsage().rss / 1048576,
            });
            lastMemory = now;
          }
          if (now - lastProgress >= 10000) {
            onProgress({
              elapsedMs: now,
              scheduled: next,
              total: records.length,
              outstanding: live.size,
            });
            lastProgress = now;
          }
          while (next < records.length && records[next].scheduledMs <= now)
            send(records[next++]);
          if (now > finishBy) {
            for (const rec of records)
              if (rec.status === "unresolved")
                finish(
                  rec,
                  rec.sentMs === null ? "not_sent" : "timeout",
                  "collector_termination",
                );
            collectorFailure = "wall-bound-exceeded";
            return resolve();
          }
          if (
            next === records.length &&
            live.size === 0 &&
            now >= end + drainMs
          )
            return resolve();
          setImmediate(tick);
        } catch {
          collectorFailure = "collector-failure";
          for (const rec of records)
            if (rec.status === "unresolved")
              finish(rec, rec.sentMs === null ? "not_sent" : "timeout");
          resolve();
        }
      };
      tick();
    });
    return {
      kind: "physical-http-measurement-v1",
      ...(arrivalPlanSha256 === undefined ? {} : { arrivalPlanSha256 }),
      clock: clockEvidence,
      clockDescription:
        "performance.now monotonic milliseconds; scheduling origin fixed before any request",
      config: {
        rps,
        durationMs,
        warmupMs,
        deadlineMs,
        drainMs,
        arrival,
        seed,
        maxOutstandingRequests,
      },
      records,
      memory,
      startedAt: new Date(performance.timeOrigin + started).toISOString(),
      elapsedMs: elapsed(),
      transport: {
        maxPending,
        responseBytes: bytes,
        oversizedResponses: bytesOversized,
        diagnosticsVersion: 1,
        errorsByCode: { ...errorsByCode },
        lateErrorsByCode: { ...lateErrorsByCode },
      },
      collectorFailure,
      limitations: [
        "Controlled loopback HTTP fixture, not cloud or production capacity",
        "Successful latency is timed from scheduled arrival; all roots including errors retained",
        "Raw responses/credentials/URLs are not persisted",
      ],
    };
  } finally {
    for (const { req, timer } of live.values()) {
      clearTimeout(timer);
      req.destroy();
    }
    agent.destroy();
  }
}
