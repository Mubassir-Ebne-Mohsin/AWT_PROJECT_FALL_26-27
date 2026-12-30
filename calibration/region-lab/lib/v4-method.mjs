import { initialFitCells, pilotCells, deriveValidationCells, validateV3Profiles, pilotValidity } from "./v3-method.mjs";
import { validateTransportLifecycle } from "./collector-v4.mjs";

// Cycle-safe: imported bindings are read only inside functions.
const check = (ok, code) => { if (!ok) throw new Error("V4_" + code); };
export function isV4(protocol) {
  return protocol?.id === "region-lab-controlled-fixtures-v4-bounded-transport" &&
    protocol?.format === "stressforge-region-calibration-protocol-v4";
}
function generativeView(protocol) {
  check(isV4(protocol), "PROTOCOL_REQUIRED");
  return { ...protocol, id: "region-lab-controlled-fixtures-v3-latency-paired",
    format: "stressforge-region-calibration-protocol-v3" };
}
function profileViews(profiles) {
  validateV4Profiles(profiles);
  return profiles.map((p) => ({ ...p, methodVersion: 3 }));
}
export function validateV4Profiles(profiles) {
  check(Array.isArray(profiles) && profiles.length > 0 &&
    profiles.every((p) => p?.methodVersion === 4), "PROFILE_METHOD");
  // Stable fitted-profile-v1 format; downgrade only this validation view.
  return validateV3Profiles(profiles.map((p) => ({ ...p, methodVersion: 3 })));
}
export function pilotCellsV4(protocol) {
  return pilotCells(generativeView(protocol));
}
export function initialFitCellsV4(protocol) {
  return initialFitCells(generativeView(protocol));
}
export function deriveValidationCellsV4(protocol, profiles) {
  return deriveValidationCells(generativeView(protocol), profileViews(profiles));
}
export function pilotValidityV4(observation, cell, protocol) {
  const base = pilotValidity(observation);
  const reasons = [...base.reasons];
  if (!isV4(protocol)) reasons.push("Missing v4 pilot protocol");
  else {
    // A client deadline remains data. Separate late errors/cutoffs never rewrite it.
    const lifecycle = validateTransportLifecycle(observation?.raw, cell, protocol);
    if (lifecycle?.valid !== true)
      reasons.push("Invalid v4 transport lifecycle", ...(lifecycle?.reasons ?? []));
  }
  return { valid: reasons.length === 0, reasons: [...new Set(reasons)] };
}
