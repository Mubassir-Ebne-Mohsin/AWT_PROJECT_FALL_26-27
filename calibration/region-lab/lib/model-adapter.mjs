import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  repository,
  contentHash,
  registeredCases,
  validateCollection,
} from "./protocol.mjs";
import { arrivalOffsets } from "./collector.mjs";
import { summarizeRecords } from "./analysis.mjs";
import {
  usesEmpiricalV2,
  fitEmpiricalProcessing,
  validateEmpiricalProfiles,
  validateEmpiricalModelBudget,
} from "./empirical-fit.mjs";
const constant = (valueMs) => ({ kind: "constant", valueMs });
export function fitProcessing(values, minimum = 200) {
  if (
    !Array.isArray(values) ||
    values.length < minimum ||
    values.some((x) => !Number.isFinite(x) || x < 0)
  )
    throw new Error("INSUFFICIENT_OR_INVALID_PROCESSING_SAMPLES");
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (!(mean > 0 && mean <= 60000))
    throw new Error("UNSUPPORTED_PROCESSING_MEAN");
  const cv =
    Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / values.length) /
    mean;
  if (!Number.isFinite(cv) || cv > 3)
    throw new Error("UNSUPPORTED_PROCESSING_VARIABILITY");
  if (cv >= 0.01 && mean < 0.001)
    throw new Error("PROCESSING_DISTRIBUTION_OUTSIDE_ENGINE_DOMAIN");
  return {
    samples: values.length,
    sampleSha256: contentHash(values),
    meanMs: mean,
    coefficientOfVariation: cv,
    demand:
      cv < 0.01
        ? constant(mean)
        : { kind: "lognormal", meanMs: mean, coefficientOfVariation: cv },
  };
}
export function validateFittingPaths(raw, metrics, cell) {
  const stages = new Map(),
    http = new Map(),
    jobs = new Map();
  for (const span of metrics.stageRecords ?? []) {
    if (span.processingMs !== null) {
      const key = String(span.rootId);
      if (!stages.has(key)) stages.set(key, new Set());
      stages.get(key).add(span.nodeId);
    }
  }
  for (const c of metrics.completions ?? []) {
    const key = String(c.rootId);
    if (c.kind === "http") {
      if (http.has(key)) throw new Error("DUPLICATE_FITTING_HTTP_OUTCOME");
      http.set(key, c);
    }
    if (c.kind === "job") jobs.set(key, c);
  }
  for (const r of raw.records) {
    if (
      r.scheduledMs < cell.timing.warmupMs ||
      r.scheduledMs >= cell.timing.warmupMs + cell.timing.durationMs ||
      r.sentMs === null
    )
      continue;
    const key = String(r.id),
      present = stages.get(key) ?? new Set(),
      response = http.get(key);
    if (!response) throw new Error("INCOMPLETE_FITTING_ROOT_OUTCOME");
    const required = ["controller"];
    if (["pool", "cache", "queue", "external"].includes(cell.family))
      required.push("app");
    if (cell.family === "cache") {
      required.push("cache");
      if (response.status < 400 && response.cache !== "hit")
        required.push("backend", "db");
    } else if (cell.family === "external") {
      required.push("db", "quota");
      if (response.status < 400) required.push("external");
    } else if (cell.family === "queue") {
      required.push("db", "queue");
      if (response.status < 400) {
        if (jobs.get(key)?.status !== "acknowledged")
          throw new Error("INCOMPLETE_FITTING_JOB");
        required.push("worker", "queue-ack");
      }
    } else if (response.status < 400) {
      required.push("db");
      if (cell.family === "single") required.push("app");
      if (cell.family === "replicas") {
        if (!/^app-[1-8]$/.test(response.deployment ?? ""))
          throw new Error("MISSING_FITTING_DEPLOYMENT");
        required.push(response.deployment);
      }
      if (cell.family === "failover")
        required.push(
          cell.fixture.forceEntry === "fallback" ? "fallback" : "primary",
        );
    }
    if (required.some((id) => !present.has(id)))
      throw new Error("INCOMPLETE_FITTING_ROOT_PATH");
  }
  return true;
}
export function fitCell(raw, metrics, cell, protocol) {
  const registered = registeredCases(protocol).find(
    (c) => c.phase === "fit" && c.cellId === cell.cellId,
  );
  if (
    !registered ||
    contentHash(registered) !== contentHash(cell) ||
    cell.phase !== "fit" ||
    raw.kind !== "physical-http-measurement-v1"
  )
    throw new Error("ONLY_REGISTERED_PHYSICAL_FITTING_DATA_SUPPORTED");
  if (
    metrics?.family !== cell.family ||
    metrics?.validity?.rootIdsValid !== true ||
    !metrics.validity.recordingComplete ||
    metrics.validity.requestLimitReached
  )
    throw new Error("INCOMPLETE_OR_FOREIGN_FIXTURE_TRACE");
  const expected = arrivalOffsets({
    rps: cell.rps,
    durationMs: cell.timing.warmupMs + cell.timing.durationMs,
    arrival: protocol.arrival,
    seed: cell.seed,
  }).map((_, i) => i);
  const summary = summarizeRecords(raw.records, {
    ...cell.timing,
    expectedRootIds: expected,
    allServiceRootsCaptured: true,
  });
  if (
    raw.clock?.sessionAnchor !== "fixture-begin-ack" ||
    raw.clock?.schedulePreparedBeforeBegin !== true ||
    !Number.isFinite(raw.clock?.uncertaintyBoundMs) ||
    raw.clock.uncertaintyBoundMs > protocol.validity.maxFixtureBeginRoundTripMs
  )
    throw new Error("INVALID_FITTING_CLOCK_ANCHOR");
  const validity = validateCollection(raw, summary, cell, protocol);
  if (!validity.valid)
    throw new Error(
      "INVALID_FITTING_COLLECTION: " + validity.reasons.join("; "),
    );
  validateFittingPaths(raw, metrics, cell);
  const eligible = new Set(
    raw.records
      .filter(
        (r) =>
          r.scheduledMs >= cell.timing.warmupMs &&
          r.scheduledMs < cell.timing.warmupMs + cell.timing.durationMs &&
          r.sentMs !== null,
      )
      .map((r) => String(r.id)),
  );
  const knownRoots = new Set(raw.records.map((r) => String(r.id))),
    rootMap = new Map(raw.records.map((r) => [String(r.id), r])),
    stageRecords = metrics.stageRecords ?? [],
    grouped = {},
    spans = new Set();
  if (!Array.isArray(stageRecords)) throw new Error("MISSING_STAGE_TRACES");
  for (const span of stageRecords) {
    if (!knownRoots.has(String(span.rootId)))
      throw new Error("STAGE_WITHOUT_OFFERED_ROOT");
    const root = rootMap.get(String(span.rootId));
    if (
      ![span.startedMs, span.completedMs].every(Number.isFinite) ||
      span.startedMs < 0 ||
      span.completedMs < span.startedMs ||
      span.startedMs <
        root.scheduledMs - (raw.clock?.uncertaintyBoundMs ?? 0) ||
      !Number.isFinite(metrics.elapsedMs) ||
      span.completedMs > metrics.elapsedMs + 1e-6
    )
      throw new Error("INVALID_STAGE_TIMING");
    if (span.processingMs === null) continue;
    const key = JSON.stringify([span.rootId, span.nodeId]);
    if (spans.has(key)) throw new Error("DUPLICATE_STAGE_SPAN");
    spans.add(key);
    if (
      !Number.isFinite(span.processingMs) ||
      span.processingMs < 0 ||
      Math.abs(span.completedMs - span.startedMs - span.processingMs) > 1e-6 ||
      !Number.isFinite(span.queueWaitMs) ||
      span.queueWaitMs < 0
    )
      throw new Error("INVALID_PROCESSING_SPAN");
    if (eligible.has(String(span.rootId)))
      (grouped[span.nodeId] ??= []).push(span.processingMs);
  }
  const required = {
    single: ["controller", "app", "db"],
    replicas: [
      "controller",
      "db",
      ...Array.from(
        { length: cell.fixture.replicas },
        (_, i) => "app-" + (i + 1),
      ),
    ],
    pool: ["controller", "app", "db"],
    cache: ["controller", "app", "cache", "backend", "db"],
    queue: ["controller", "app", "db", "queue", "worker", "queue-ack"],
    external: ["controller", "app", "db", "quota", "external"],
    failover: [
      "controller",
      "db",
      cell.fixture.forceEntry === "fallback" ? "fallback" : "primary",
    ],
  }[cell.family];
  if (!required || required.some((id) => !grouped[id]))
    throw new Error("MISSING_REQUIRED_FITTING_STAGE");
  const stages = Object.fromEntries(
    required.map((id) => [
      id,
      usesEmpiricalV2(protocol)
        ? fitEmpiricalProcessing(grouped[id])
        : fitProcessing(
            grouped[id],
            protocol.fitPolicy.minimumServiceSamplesPerStage,
          ),
    ]),
  );
  const profile = {
    ...(usesEmpiricalV2(protocol) ? { methodVersion: 2 } : {}),
    format: "stressforge-region-fitted-profile-v1",
    caseId: cell.id,
    family: cell.family,
    seed: cell.seed,
    rps: cell.rps,
    sourceKind: "controlled-physical-fixture",
    stages,
    rawSha256: contentHash(raw),
    metricsSha256: contentHash(metrics),
    limitations: [
      "Synthetic controlled CPU/Map/pg_sleep fixtures only; no production-profile promotion",
      "Processing only; no queue waits or unmeasured HTTP residual fitted",
      "Any missing/unrepresentable logical stage blocks its dependent validation cell",
    ],
  };
  if (usesEmpiricalV2(protocol)) validateEmpiricalProfiles([profile]);
  return profile;
}
function getStage(fits, family, id) {
  let candidates = fits
    .filter(
      (f) =>
        f.family === family &&
        f.caseId ===
          (id === "fallback" ? "failover-fallback-fit" : family + "-fit"),
    )
    .map((f) => f.stages[id])
    .filter(Boolean);
  if (!candidates.length) throw new Error("MISSING_FITTED_STAGE_" + id);
  if (candidates.length > 1) throw new Error("AMBIGUOUS_FITTED_STAGE_" + id);
  return candidates[0].demand;
}
/** Explicit physical-to-model mapping; no measured provenance is written to the operator registry. */
export function buildModelInput(cell, fits, protocol) {
  if (usesEmpiricalV2(protocol)) validateEmpiricalProfiles(fits);
  const family = cell.family,
    fit = fits.filter((f) => f.family === family);
  if (!fit.length) throw new Error("MISSING_FAMILY_FIT");
  const demand = (id) => getStage(fits, family, id),
    common = (id, type, properties, replicas = 1, region = "us-east") => ({
      id,
      type,
      region,
      profileId: id.replaceAll("-", "_") + "_controlled",
      profileVersion: 1,
      replicas,
      properties,
    });
  const pool = (d, slots = 1, waiting = 128) => ({
    serviceTime: d,
    serviceSlotsPerReplica: slots,
    waitingCapacity: waiting,
  });
  const nodes = [{ id: "users", type: "client", region: "us-east" }],
    edges = [];
  const edge = (from, to, mode = "sync", dispatch = "all", weight = 1) =>
    edges.push({
      id: "e_" + from + "_" + to,
      from,
      to,
      operationIds: ["read"],
      mode,
      dispatch,
      weight,
      oneWayDelayMs: 0,
    });
  const controller = common(
    "controller",
    "app",
    pool(demand("controller"), 1024, cell.fixture.waitingCapacity),
  );
  nodes.push(controller);
  const dbDemand = demand("db");
  nodes.push(
    common("db", "db", {
      readServiceTime: dbDemand,
      writeServiceTime: dbDemand,
      serviceSlotsPerReplica: family === "pool" ? cell.fixture.slots : 64,
      waitingCapacity: cell.fixture.waitingCapacity,
    }),
  );
  if (family === "single") {
    nodes.push(
      common(
        "app",
        "app",
        pool(demand("app"), cell.fixture.slots, cell.fixture.waitingCapacity),
      ),
    );
    edge("controller", "app");
    edge("app", "db");
  } else if (family === "replicas") {
    // Independent deployment stages are fitted separately; explicit equal-weight routing.
    for (let i = 1; i <= cell.fixture.replicas; i++) {
      const id = "app-" + i;
      nodes.push(
        common(
          id,
          "app",
          pool(demand(id), cell.fixture.slots, cell.fixture.waitingCapacity),
        ),
      );
      edge(
        "controller",
        id,
        "sync",
        "weighted_one",
        10000 / cell.fixture.replicas,
      );
      edge(id, "db");
    }
  } else if (family === "pool") {
    nodes.push(
      common(
        "app",
        "app",
        pool(demand("app"), 1024, cell.fixture.waitingCapacity),
      ),
    );
    edge("controller", "app");
    edge("app", "db");
  } else if (family === "cache") {
    nodes.push(
      common(
        "app",
        "app",
        pool(demand("app"), 1024, cell.fixture.waitingCapacity),
      ),
      common("cache", "cache", {
        ...pool(demand("cache"), 1024, cell.fixture.waitingCapacity),
        hitRatio: cell.fixture.hitRatio,
        hitTime: demand("cache"),
      }),
      common(
        "backend",
        "app",
        pool(
          demand("backend"),
          cell.fixture.slots,
          cell.fixture.waitingCapacity,
        ),
      ),
    );
    edge("controller", "app");
    edge("app", "cache");
    edge("cache", "backend");
    edge("backend", "db");
  } else if (family === "queue") {
    // ACK remains separate from worker completion; foreground Map path is real.
    nodes.push(
      common(
        "app",
        "app",
        pool(demand("app"), 1024, cell.fixture.waitingCapacity),
      ),
      common("queue", "queue", {
        maxDepthJobs: cell.fixture.waitingCapacity,
        ackTime: demand("queue"),
        overflowPolicy: "reject_new",
        maxDeliveryAttempts: 1,
        redeliveryDelayMs: 1,
      }),
      common(
        "worker",
        "worker",
        pool(demand("worker"), cell.fixture.slots, 0),
        cell.fixture.replicas,
      ),
    );
    edge("controller", "app");
    edge("app", "db");
    edge("app", "queue", "async");
    edge("queue", "worker");
    // Generic acknowledgement endpoint: its quota is explicitly inactive throughout the registered operating range.
    nodes.push(
      common("queue_ack", "external", {
        ...pool(demand("queue-ack"), 1, cell.fixture.waitingCapacity),
        rateLimitRps: 1000000,
        rateLimitBurstRequests: 1000000,
      }),
    );
    edge("worker", "queue_ack");
  } else if (family === "external") {
    nodes.push(
      common(
        "app",
        "app",
        pool(demand("app"), 1024, cell.fixture.waitingCapacity),
      ),
      common("quota", "gateway", {
        ...pool(demand("quota"), 1024, cell.fixture.waitingCapacity),
        rateLimitRps: cell.fixture.quotaRps,
        rateLimitBurstRequests: cell.fixture.quotaBurst,
      }),
      common("external", "external", {
        ...pool(
          demand("external"),
          cell.fixture.slots,
          cell.fixture.waitingCapacity,
        ),
        rateLimitRps: 1000000,
        rateLimitBurstRequests: 1000000,
      }),
    );
    edge("controller", "app");
    edge("app", "db");
    edge("app", "quota");
    edge("quota", "external");
  } else if (family === "failover") {
    // Both controlled entry deployments and their shared read-only Map are in one abstract service region.
    // The origin is in the other abstract region: exactly one delayed request and response, no extra DB RTT.
    nodes.splice(nodes.indexOf(controller), 1);
    nodes.find((n) => n.id === "db").region = "eu-west";
    for (const entry of ["primary", "fallback"]) {
      nodes.push(
        common(
          entry,
          "app",
          pool(demand(entry), cell.fixture.slots, cell.fixture.waitingCapacity),
          1,
          "eu-west",
        ),
      );
      edge(entry, "db");
    }
    // The shared controller microstage is serialized after entry processing in the model.
    // Physical controller dispatch precedes proxy delay; this ordering approximation is disclosed in the artifact.
    controller.region = "eu-west";
    nodes.push(controller);
    for (const e of edges) if (e.to === "db") e.to = "controller";
    edge("controller", "db");
  } else throw new Error("UNSUPPORTED_FAMILY");
  const input = {
    regionalVersion: 1,
    seed: cell.seed,
    workload: {
      baselineRps: cell.rps,
      arrival: protocol.arrival,
      durationMs: cell.timing.durationMs,
      warmupMs: cell.timing.warmupMs,
      drainMs: cell.timing.drainMs,
      schedule: [
        { atMs: 0, multiplier: 1 },
        { atMs: cell.timing.durationMs, multiplier: 1 },
      ],
      origins: [
        {
          id: "us-east",
          shareBps: 10000,
          clientNodeId: "users",
          entryNodeId: "controller",
        },
      ],
      operations: [
        {
          id: "read",
          kind: "read",
          shareBps: 10000,
          deadlineMs: cell.timing.deadlineMs,
          idempotent: true,
          requestBytes: 0,
          responseBytes: 0,
          retry: {
            maxAttempts: 1,
            baseBackoffMs: 1,
            maxBackoffMs: 1,
            jitterRatio: 0,
          },
        },
      ],
    },
    nodes,
    edges,
    targets: { p95Ms: 300, errorBudgetRatio: 0.01 },
    network: [
      {
        from: "us-east",
        to: "us-east",
        oneWayDelay: constant(0),
        bandwidthMbps: 1000000,
        provenance:
          "Controlled loopback; explicit zero modeled propagation and serialization, residual is not fitted",
      },
    ],
    routing: [
      {
        originRegion: "us-east",
        operationId: "read",
        policy: "explicit",
        primaryEntryNodeId: "controller",
        fallbackEntryNodeIds: [],
        detectionMs: 0,
        switchMs: 0,
        failbackMs: 0,
        returnOnRecovery: true,
      },
    ],
    outage: null,
    regionalTargets: [],
  };
  if (family === "failover") {
    input.nodes.push({ id: "users_eu", type: "client", region: "eu-west" });
    input.workload.origins[0].entryNodeId = "primary";
    input.workload.origins.push({
      id: "eu-west",
      shareBps: 0,
      clientNodeId: "users_eu",
      entryNodeId: "primary",
    });
    input.network = ["us-east", "eu-west"].flatMap((from) =>
      ["us-east", "eu-west"].map((to) => ({
        from,
        to,
        oneWayDelay: constant(from === to ? 0 : cell.fixture.networkDelayMs),
        bandwidthMbps: 1000000,
        provenance:
          "Application-proxy request/response timer delay only; not geographic or packet-level evidence",
      })),
    );
    input.routing = ["us-east", "eu-west"].map((originRegion) => ({
      originRegion,
      operationId: "read",
      policy: "explicit",
      primaryEntryNodeId: "primary",
      fallbackEntryNodeIds: ["fallback"],
      detectionMs: cell.fixture.detectionMs,
      switchMs: cell.fixture.switchMs,
      failbackMs: cell.fixture.failbackMs,
      returnOnRecovery: true,
    }));
    input.outage = {
      id: "physical_fixture_outage",
      scope: "application_deployment",
      region: "eu-west",
      affectedNodeIds: ["primary"],
      startMs: cell.fixture.outageStartMs - cell.timing.warmupMs,
      durationMs: cell.fixture.outageDurationMs,
      inFlightPolicy: "abort_at_failed_node",
    };
  }
  if (usesEmpiricalV2(protocol)) validateEmpiricalModelBudget(input);
  return input;
}
export function predict(cell, fits, protocol) {
  const backend = path.join(repository, "nest-boilerplate/nest-boilerplate"),
    require = createRequire(path.join(backend, "package.json"));
  const { simulateRegional, simulateRegionalEmpirical } = require(
    path.join(backend, "dist/modules/region-lab/engine/regional-engine.js"),
  );
  const input = buildModelInput(cell, fits, protocol),
    records = [],
    byArrival = new Map();
  const runModel = usesEmpiricalV2(protocol)
    ? simulateRegionalEmpirical
    : simulateRegional;
  if (typeof runModel !== "function")
    throw new Error("REBUILD_CALIBRATION_ENGINE_REQUIRED");
  const result = runModel(input, {
    onRootEvent: (event) => {
      if (event.kind === "offered") {
        const scheduledMs = event.arrivedMs + cell.timing.warmupMs;
        if (byArrival.has(event.arrivedMs))
          throw new Error("AMBIGUOUS_MODEL_ARRIVAL_CAPTURE");
        const r = {
          id: records.length,
          scheduledMs,
          sentMs: scheduledMs,
          completedMs: null,
          status: "unresolved",
        };
        records.push(r);
        byArrival.set(event.arrivedMs, r);
      }
      if (event.kind === "outcome") {
        const r = byArrival.get(event.arrivedMs);
        if (!r) throw new Error("MODEL_OUTCOME_WITHOUT_ROOT");
        r.completedMs = r.scheduledMs + event.latencyMs;
        r.status = event.error
          ? event.error === "DEADLINE"
            ? "timeout"
            : ["RATE_LIMITED", "QUEUE_FULL", "UNAVAILABLE"].includes(
                  event.error,
                )
              ? "rejected"
              : "error"
          : "success";
      }
    },
  });
  if (records.length !== result.summary.offeredRequests)
    throw new Error("MODEL_CAPTURE_COUNT_MISMATCH");
  if (
    usesEmpiricalV2(protocol) &&
    result.engineVersion !== "region-lab-calibration-empirical-v2"
  )
    throw new Error("EMPIRICAL_ENGINE_VERSION_MISMATCH");
  const summary = summarizeRecords(records, {
    ...cell.timing,
    expectedRootIds: Array.from(
      { length: result.summary.offeredRequests },
      (_, i) => i,
    ),
    allServiceRootsCaptured: false,
  });
  return {
    input,
    inputSha256: contentHash(input),
    summary,
    result,
    records,
    kind: "numerical-prediction-not-measurement",
    ...(usesEmpiricalV2(protocol) ? { calibrationMethodVersion: 2 } : {}),
    mappingLimitations: [
      "Physical HTTP/IPC transport overhead is observed separately and not assigned an invented fitted demand",
      "Controller/front microstages model the fixed fixture cap of1024 active asynchronous request contexts, not one blocking request; JS CPU serialization outside the registered range is not calibrated",
      "Independent physical equal-weight hashing is compared against independent seeded equal-weight model routing",
      "Queue ACK is represented by a measured generic acknowledgement endpoint with explicitly inactive quota",
      "Failover shared controller microstage ordering is approximated; no geographic or packet-level claim",
    ],
  };
}
