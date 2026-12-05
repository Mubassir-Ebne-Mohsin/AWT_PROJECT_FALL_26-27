import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { arrivalOffsets } from "./collector.mjs";
export const workspace = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const repository = path.resolve(workspace, "../..");
export const sha256 = (bytes) =>
  crypto.createHash("sha256").update(bytes).digest("hex");
export const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, canonical(value[k])]),
        )
      : value;
export const contentHash = (value) => sha256(JSON.stringify(canonical(value)));
export function approvedProtocol(protocolBytes, receipt) {
  const protocol = JSON.parse(protocolBytes);
  const digest = sha256(protocolBytes);
  if (
    !["stressforge-region-calibration-protocol-v1", "stressforge-region-calibration-protocol-v3", "stressforge-region-calibration-protocol-v4"].includes(protocol.format) ||
    receipt.format !== "stressforge-region-calibration-approval-v1" ||
    receipt.protocolApproved !== true ||
    receipt.approvedBy !== "owner" ||
    receipt.protocolSha256 !== digest
  )
    throw new Error("Exact owner-approved protocol receipt required");
  if (
    !Array.isArray(protocol.familyCases) ||
    protocol.familyCases.length !== 7 ||
    new Set(protocol.familyCases.map((c) => c.family)).size !== 7 ||
    !Array.isArray(protocol.repetitions) ||
    protocol.repetitions.length !== 3
  )
    throw new Error("Complete registered protocol matrix required");
  return { protocol, approval: receipt, protocolSha256: digest };
}
export function protocolFiles(version = 1) {
  if (version === 4) return { protocol: "protocol.v4.proposed.json", approval: "approval.v4.json" };
  if (version === 3) return { protocol: "protocol.v3.corrected.proposed.json", approval: "approval.v3.json" };
  if (version !== 1 && version !== 2)
    throw new Error("UNSUPPORTED_CALIBRATION_VERSION");
  return {
    protocol:
      version === 2 ? "protocol.v2.proposed.json" : "protocol.proposed.json",
    approval: version === 2 ? "approval.v2.json" : "approval.json",
  };
}
export function loadProtocol(version = 1) {
  const files = protocolFiles(version);
  const loaded = approvedProtocol(
    fs.readFileSync(path.join(workspace, files.protocol)),
    JSON.parse(fs.readFileSync(path.join(workspace, files.approval), "utf8")),
  );
  if (version === 3 && (loaded.protocol.format !== "stressforge-region-calibration-protocol-v3" || loaded.protocol.id !== "region-lab-controlled-fixtures-v3-latency-paired" || JSON.stringify(loaded.protocol.repetitions) !== JSON.stringify([1103,2207,3301]) || JSON.stringify(loaded.protocol.saturation.repetitions) !== JSON.stringify(loaded.protocol.repetitions))) throw new Error("V3_PROTOCOL_SEED_OR_VERSION_MISMATCH");
  if (version === 4 && (loaded.protocol.format !== "stressforge-region-calibration-protocol-v4" || loaded.protocol.id !== "region-lab-controlled-fixtures-v4-bounded-transport" || JSON.stringify(loaded.protocol.repetitions) !== JSON.stringify([1103,2207,3301]) || JSON.stringify(loaded.protocol.saturation.repetitions) !== JSON.stringify(loaded.protocol.repetitions))) throw new Error("V4_PROTOCOL_SEED_OR_VERSION_MISMATCH");
  return loaded;
}
export function registeredCases(protocol) {
  if (["region-lab-controlled-fixtures-v3-latency-paired","region-lab-controlled-fixtures-v4-bounded-transport"].includes(protocol.id)) throw new Error("V3_REQUIRES_FRESH_DERIVED_VALIDATION_PLAN");
  const cells = [];
  for (const row of protocol.familyCases) {
    const base = { family: row.family, fixture: structuredClone(row.fixture) };
    cells.push({
      ...base,
      ...row.fit,
      phase: "fit",
      cellId: row.fit.id,
      timing: protocol.timing,
      fixture: { ...base.fixture, outageDurationMs: 0 },
    });
  }
  for (const extra of protocol.additionalFittingCases ?? []) {
    const row = protocol.familyCases.find((r) => r.family === extra.family);
    if (!row) throw new Error("Unknown fitting family");
    cells.push({
      ...extra,
      cellId: extra.id,
      phase: "fit",
      timing: protocol.timing,
      fixture: {
        ...row.fixture,
        forceEntry: extra.forceEntry,
        outageDurationMs: 0,
      },
    });
  }
  for (const row of protocol.familyCases)
    for (const entry of row.heldout)
      for (const seed of protocol.repetitions)
        cells.push({
          ...entry,
          seed,
          cellId: `${entry.id}-seed${seed}`,
          family: row.family,
          phase: "heldout",
          timing: protocol.timing,
          fixture: structuredClone(row.fixture),
        });
  for (const family of protocol.saturation.families) {
    const row = protocol.familyCases.find((r) => r.family === family);
    if (!row) throw new Error("Unknown saturation family");
    const capacity =
      (row.fixture.replicas * row.fixture.slots * 1000) / row.fixture.workMs;
    for (const load of protocol.saturation.relativeLoads)
      for (const seed of protocol.saturation.repetitions)
        cells.push({
          id: `${family}-saturation-${load}`,
          cellId: `${family}-saturation-${load}-seed${seed}`,
          family,
          phase: "saturation",
          seed,
          rps: load * capacity,
          relativeLoad: load,
          referenceCapacityRps: capacity,
          timing: {
            ...protocol.timing,
            warmupMs: protocol.saturation.warmupMs,
            durationMs: protocol.saturation.durationMs,
          },
          fixture: { ...row.fixture, outageDurationMs: 0 },
        });
  }
  if (new Set(cells.map((c) => c.cellId)).size !== cells.length)
    throw new Error("Duplicate registered cell");
  const fitting = cells.filter((c) => c.phase === "fit");
  for (const c of cells.filter((c) => c.phase === "heldout"))
    if (
      fitting.some(
        (f) => f.family === c.family && (f.seed === c.seed || f.rps === c.rps),
      )
    )
      throw new Error("Fitting and heldout rates/seeds overlap");
  return cells;
}
export function resources() {
  return {
    availableMiB: os.freemem() / 1048576,
    totalMiB: os.totalmem() / 1048576,
    logicalCpus: os.availableParallelism?.() ?? os.cpus().length,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    cpuModel: os.cpus()[0]?.model ?? "unavailable",
    acPower: null,
    acPowerNote:
      "not measured by portable Node; readable AC/battery status must be recorded by campaign adapter",
  };
}
export function executionGate(approval, host, protocol) {
  const reasons = [];
  if (approval.measurementExecution !== "explicitly_authorized")
    reasons.push("Measured execution remains deferred by owner");
  if (
    !Number.isFinite(host.availableMiB) ||
    host.availableMiB < protocol.validity.minFreeMemoryMiB
  )
    reasons.push(
      `At least ${protocol.validity.minFreeMemoryMiB} MiB available memory required`,
    );
  if (
    !Number.isInteger(host.logicalCpus) ||
    host.logicalCpus < protocol.validity.minLogicalCpus
  )
    reasons.push("Insufficient logical CPUs");
  if (host.acPower === false && protocol.validity.requireACPowerIfReadable)
    reasons.push("Readable battery status requires AC power");
  return { allowed: reasons.length === 0, reasons };
}
function walk(dir, accept) {
  if (!fs.existsSync(dir))
    throw new Error(
      "Required source directory unavailable: " +
        path.relative(repository, dir),
    );
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name), accept)
        : accept(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );
}
export function sourceManifest() {
  const backend = path.join(repository, "nest-boilerplate/nest-boilerplate");
  const files = [
    ...walk(workspace, (n) => n.endsWith(".mjs") || n.endsWith(".ps1")),
    ...walk(path.join(backend, "src/modules/region-lab/engine"), (n) =>
      n.endsWith(".ts"),
    ),
    ...walk(path.join(backend, "dist/modules/region-lab/engine"), (n) =>
      n.endsWith(".js"),
    ),
    path.join(workspace, "protocol.proposed.json"),
    path.join(workspace, "protocol.v2.proposed.json"),
    path.join(workspace, "protocol.v3.corrected.proposed.json"),
    path.join(workspace, "protocol.v4.proposed.json"),
    path.join(backend, "package.json"),
    path.join(backend, "pnpm-lock.yaml"),
  ];
  const require = createRequire(path.join(backend, "package.json"));
  const manifest = {
    format: "stressforge-region-calibration-sources-v1",
    files: Object.fromEntries(
      files
        .sort()
        .map((f) => [
          path.relative(repository, f).replaceAll("\\", "/"),
          sha256(fs.readFileSync(f)),
        ]),
    ),
    runtime: { node: process.version, pg: require("pg/package.json").version },
  };
  return { ...manifest, sha256: contentHash(manifest) };
}
export function verifySourceManifest(saved, current = sourceManifest()) {
  if (
    saved.sha256 !== current.sha256 ||
    contentHash({ ...saved, sha256: undefined }) !==
      contentHash({ ...current, sha256: undefined })
  )
    throw new Error(
      "Source/runtime changed after registration; session invalid",
    );
  return true;
}
export function validateCollection(raw, summary, cell, protocol) {
  const reasons = [];
  const { warmupMs, durationMs, deadlineMs } = cell.timing;
  if (raw.kind !== "physical-http-measurement-v1")
    reasons.push("Synthetic or unknown measurement kind");
  if (raw.collectorFailure) reasons.push("Collector did not finish normally");
  for (const [k, v] of Object.entries({
    rps: cell.rps,
    warmupMs,
    durationMs,
    deadlineMs,
    drainMs: cell.timing.drainMs,
    arrival: protocol.arrival,
    seed: cell.seed,
    maxOutstandingRequests: protocol.validity.maxOutstandingRequests,
  }))
    if (raw.config?.[k] !== v)
      reasons.push("Measurement configuration mismatch: " + k);
  const expected = arrivalOffsets({
    rps: cell.rps,
    durationMs: warmupMs + durationMs,
    arrival: protocol.arrival,
    seed: cell.seed,
  });
  if (!Array.isArray(raw.records) || raw.records.length !== expected.length)
    reasons.push("Missing or additional scheduled roots");
  else if (
    raw.records.some((r, i) => r.id !== i || r.scheduledMs !== expected[i])
  )
    reasons.push("Scheduled root identity/time mismatch");
  if (!Array.isArray(raw.memory) || !raw.memory.length)
    reasons.push("Missing memory monitoring");
  else {
    let last = 0;
    for (const sample of raw.memory) {
      if (
        !Number.isFinite(sample.availableMiB) ||
        sample.availableMiB < protocol.validity.minAvailableDuringRunMiB
      )
        reasons.push("Unavailable or insufficient during-run memory");
      if (
        !Number.isFinite(sample.elapsedMs) ||
        sample.elapsedMs < last ||
        sample.elapsedMs - last > 2000
      )
        reasons.push("Memory monitoring gap/order invalid");
      last = sample.elapsedMs;
    }
    if (
      !Number.isFinite(raw.elapsedMs) ||
      last > raw.elapsedMs ||
      raw.elapsedMs - last > 2000 ||
      raw.elapsedMs < warmupMs + durationMs
    )
      reasons.push("Incomplete monitoring/window");
  }
  if (
    !Number.isFinite(summary.latenessP99Ms) ||
    summary.latenessP99Ms > protocol.validity.maxSendLatenessP99Ms
  )
    reasons.push("Scheduled-send p99 lateness exceeds bound or is unavailable");
  const sent = raw.records?.filter((r) => r.sentMs !== null) ?? [];
  if (
    sent.some(
      (r) =>
        !Number.isFinite(r.sentMs) ||
        r.sentMs - r.scheduledMs > protocol.validity.maxSendLatenessMs,
    )
  )
    reasons.push("Scheduled-send maximum lateness exceeds bound");
  if (
    summary.unresolved !== 0 ||
    raw.records?.some((r) => r.status === "unresolved")
  )
    reasons.push("Unresolved requests including warmup");
  if (
    summary.notSentCount !== 0 ||
    raw.records?.some((r) => r.status === "not_sent")
  )
    reasons.push("Unsent scheduled requests or generator capacity exhausted");
  if (raw.transport?.oversizedResponses !== 0)
    reasons.push("Fixture response byte cap exhausted or diagnostic missing");
  return { valid: reasons.length === 0, reasons: [...new Set(reasons)] };
}
export function writeExclusive(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
