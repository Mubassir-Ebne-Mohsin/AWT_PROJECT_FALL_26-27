import { createHash } from "node:crypto";
// Review prototype only: not imported by fitCell, the campaign CLI or the production engine.
export const EMPIRICAL_LIMITS = Object.freeze({
  minimumSamples: 200,
  maximumSamples: 10000,
  maximumMs: 60000,
});
export function empiricalProposal(values) {
  if (
    !Array.isArray(values) ||
    values.length < EMPIRICAL_LIMITS.minimumSamples ||
    values.length > EMPIRICAL_LIMITS.maximumSamples
  )
    throw new Error("EMPIRICAL_SAMPLE_COUNT");
  for (let i = 0; i < values.length; i++)
    if (
      !Object.hasOwn(values, i) ||
      !Number.isFinite(values[i]) ||
      values[i] < 0 ||
      values[i] > EMPIRICAL_LIMITS.maximumMs
    )
      throw new Error("EMPIRICAL_SAMPLE_DOMAIN");
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean === 0) throw new Error("EMPIRICAL_ALL_ZERO_UNRESOLVED");
  const sorted = [...values].sort((a, b) => a - b);
  const cv =
    Math.sqrt(
      values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length,
    ) / mean;
  return Object.freeze({
    kind: "empirical-proposal-v2",
    samplesMs: Object.freeze(sorted),
    sampleCount: values.length,
    meanMs: mean,
    coefficientOfVariation: cv,
    originalOrderSha256: createHash("sha256")
      .update(JSON.stringify(values))
      .digest("hex"),
    scope: "prototype-not-approved-or-integrated",
  });
}
export function sampleEmpiricalProposal(profile, seed, ...keys) {
  if (
    profile?.kind !== "empirical-proposal-v2" ||
    !Array.isArray(profile.samplesMs) ||
    profile.samplesMs.length < 200 ||
    profile.samplesMs.length > 10000
  )
    throw new Error("INVALID_EMPIRICAL_PROTOTYPE");
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 4294967295 ||
    keys.some(
      (k) =>
        !(
          typeof k === "string" ||
          (typeof k === "number" && Number.isFinite(k))
        ),
    )
  )
    throw new Error("INVALID_EMPIRICAL_STREAM");
  // Same keyed SHA convention as existing streams; independent namespace for empirical sampling.
  const bytes = createHash("sha256")
    .update(JSON.stringify([seed, ...keys, "empirical-v2"]), "utf8")
    .digest();
  const index = Math.floor(
    ((bytes.readUInt32BE(0) + 0.5) / 4294967296) * profile.samplesMs.length,
  );
  const value = profile.samplesMs[index];
  if (!Number.isFinite(value) || value < 0 || value > 60000)
    throw new Error("INVALID_EMPIRICAL_SAMPLE");
  return value;
}
