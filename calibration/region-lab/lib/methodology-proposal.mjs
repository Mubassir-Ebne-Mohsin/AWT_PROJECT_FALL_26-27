import { createHash } from "node:crypto";
import { arrivalOffsets } from "./collector.mjs";
// Inactive design helpers: not imported by the CLI, fitter, fixture or numerical engine.
export function proposalObservationResidual({
  clientRootId,
  serverRootId,
  clientStatus,
  scheduledMs,
  completedMs,
  serverReceivedMs,
  serverPreEndMs,
}) {
  if (
    !Number.isSafeInteger(clientRootId) ||
    clientRootId < 0 ||
    clientRootId >= 50000 ||
    clientRootId !== serverRootId ||
    clientStatus !== "success"
  )
    throw new Error("PROPOSAL_ENVELOPE_IDENTITY_OR_OUTCOME");
  if (
    ![scheduledMs, completedMs, serverReceivedMs, serverPreEndMs].every(
      Number.isFinite,
    ) ||
    scheduledMs < 0 ||
    serverReceivedMs < 0 ||
    completedMs < scheduledMs ||
    serverPreEndMs < serverReceivedMs
  )
    throw new Error("PROPOSAL_ENVELOPE_TIMING");
  const residual =
    completedMs - scheduledMs - (serverPreEndMs - serverReceivedMs);
  if (residual < 0 || residual > 60000)
    throw new Error("PROPOSAL_ENVELOPE_OUTSIDE_DOMAIN");
  return residual;
}
export function proposalSaturationReference(family, fixture, means) {
  const positive = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (
    !fixture ||
    !Number.isInteger(fixture.slots) ||
    fixture.slots < 1 ||
    fixture.slots > 8 ||
    !Number.isInteger(fixture.replicas) ||
    fixture.replicas < 1 ||
    fixture.replicas > 8
  )
    throw new Error("PROPOSAL_REFERENCE_RESOURCES");
  const mean = (id) => {
    const v = means?.[id];
    if (!positive(v) || v > 60000) throw new Error("PROPOSAL_REFERENCE_MEAN");
    return v;
  };
  let referenceRps;
  if (family === "single") referenceRps = (fixture.slots * 1000) / mean("app");
  else if (family === "pool")
    referenceRps = (fixture.slots * 1000) / mean("db");
  else if (family === "replicas")
    referenceRps = Math.min(
      ...Array.from(
        { length: fixture.replicas },
        (_, i) =>
          (fixture.replicas * fixture.slots * 1000) / mean("app-" + (i + 1)),
      ),
    );
  else throw new Error("PROPOSAL_REFERENCE_FAMILY");
  const absoluteRps = [0.7, 0.8, 0.9, 1, 1.1, 1.2].map((x) => x * referenceRps);
  if (!absoluteRps.every((x) => positive(x) && x <= 20000))
    throw new Error("PROPOSAL_REFERENCE_RATE_BUDGET");
  return Object.freeze({
    referenceRps,
    absoluteRps: Object.freeze(absoluteRps),
    kind: "unregistered-v3-reference-prototype",
  });
}
export function proposalPairedArrivalPlan(cell) {
  if (
    !cell ||
    typeof cell.cellId !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,127}$/.test(cell.cellId) ||
    !["pilot", "fit", "heldout", "saturation"].includes(cell.phase) ||
    !cell.timing ||
    !Number.isFinite(cell.timing.warmupMs) ||
    cell.timing.warmupMs < 0 ||
    cell.timing.warmupMs > 120000 ||
    !Number.isFinite(cell.timing.durationMs) ||
    cell.timing.durationMs <= 0 ||
    cell.rps > 20000
  )
    throw new Error("PROPOSAL_ARRIVAL_CONFIG");
  const offsets = arrivalOffsets({
    rps: cell.rps,
    durationMs: cell.timing.warmupMs + cell.timing.durationMs,
    arrival: "poisson",
    seed: cell.seed,
    maxRequests: 50000,
  });
  if (
    offsets.some(
      (x, i) => !Number.isFinite(x) || x < 0 || (i > 0 && x <= offsets[i - 1]),
    )
  )
    throw new Error("PROPOSAL_NONINCREASING_PLAN");
  const payload = {
    format: "stressforge-region-v3-arrival-plan-prototype",
    cellId: cell.cellId,
    phase: cell.phase,
    rps: cell.rps,
    seed: cell.seed,
    warmupMs: cell.timing.warmupMs,
    durationMs: cell.timing.durationMs,
    roots: offsets.map((scheduledMs, id) => Object.freeze({ id, scheduledMs })),
  };
  const text = JSON.stringify(payload);
  if (Buffer.byteLength(text) > 6 * 1024 * 1024)
    throw new Error("PROPOSAL_PLAN_BYTE_BUDGET");
  return Object.freeze({
    ...payload,
    roots: Object.freeze(payload.roots),
    sha256: createHash("sha256").update(text).digest("hex"),
  });
}
