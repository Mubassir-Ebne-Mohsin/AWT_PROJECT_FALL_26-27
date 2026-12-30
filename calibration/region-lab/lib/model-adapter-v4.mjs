import { contentHash } from "./protocol.mjs";
import { fitCellV3, buildMeasuredInput, predictMeasuredEnvelope } from "./model-adapter-v3.mjs";
import { isV4, validateV4Profiles } from "./v4-method.mjs";
import { validateTransportLifecycle } from "./collector-v4.mjs";

const check = (ok, code) => { if (!ok) throw new Error("V4_ADAPTER_" + code); };
function fittingView(protocol) {
  check(isV4(protocol), "PROTOCOL_REQUIRED");
  return { ...protocol, id: "region-lab-controlled-fixtures-v3-latency-paired",
    format: "stressforge-region-calibration-protocol-v3" };
}
export function fitCellV4(raw, metrics, cell, protocol) {
  check(isV4(protocol), "PROTOCOL_REQUIRED");
  // Synchronous and fail-closed; inspect actual v4 raw before any legacy fitting.
  const lifecycle = validateTransportLifecycle(raw, cell, protocol);
  check(lifecycle?.valid === true, "TRANSPORT_LIFECYCLE_REQUIRED");
  const base = fitCellV3(raw, metrics, cell, fittingView(protocol));
  const profile = { ...base, methodVersion: 4 };
  validateV4Profiles([profile]);
  return profile;
}
export function buildMeasuredInputV4(cell, fits, protocol, arrivalPlan) {
  check(isV4(protocol), "PROTOCOL_REQUIRED");
  validateV4Profiles(fits);
  const envelope = buildMeasuredInput(cell, fits.map((p) => ({ ...p, methodVersion: 3 })),
    fittingView(protocol), arrivalPlan);
  // The measured-v3 engine and wire format are unchanged. Provenance describes
  // the actual v4 evidence, never the temporary generative/mapping views.
  return { ...envelope, protocolSemanticSha256: contentHash(protocol),
    frozenFitSha256: contentHash(fits) };
}
export function predictV4(cell, fits, protocol, arrivalPlan) {
  return predictMeasuredEnvelope(cell, buildMeasuredInputV4(cell, fits, protocol, arrivalPlan), 4);
}
