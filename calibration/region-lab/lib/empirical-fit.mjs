import { contentHash } from "./protocol.mjs";
export const EMPIRICAL_METHOD_V2 =
  "region-lab-controlled-fixtures-v2-empirical-proposal";
export function usesEmpiricalV2(protocol) {
  return protocol?.id === EMPIRICAL_METHOD_V2;
}
export function fitEmpiricalProcessing(values) {
  if (!Array.isArray(values) || values.length < 200 || values.length > 10000)
    throw new Error("EMPIRICAL_SAMPLE_COUNT");
  for (let i = 0; i < values.length; i++)
    if (
      !Object.hasOwn(values, i) ||
      !Number.isFinite(values[i]) ||
      values[i] < 0 ||
      values[i] > 60000
    )
      throw new Error("EMPIRICAL_SAMPLE_DOMAIN");
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((a, b) => a + b, 0) / values.length;
  if (!(mean > 0)) throw new Error("EMPIRICAL_ALL_ZERO_UNRESOLVED");
  const cv =
    Math.sqrt(sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length) /
    mean;
  return {
    samples: values.length,
    sampleSha256: contentHash(values),
    meanMs: mean,
    coefficientOfVariation: cv,
    demand: { kind: "empirical", samplesMs: sorted },
  };
}
export function validateEmpiricalProfiles(fits) {
  for (const fit of fits) {
    if (fit.methodVersion !== 2) throw new Error("EMPIRICAL_FIT_VERSION");
    const stages = Object.values(fit.stages ?? {});
    if (!stages.length || stages.length > 32)
      throw new Error("EMPIRICAL_PROFILE_STAGE_BUDGET");
    let count = 0;
    for (const stage of stages) {
      const d = stage.demand;
      if (d?.kind !== "empirical") throw new Error("EMPIRICAL_STAGE_REQUIRED");
      const rebuilt = fitEmpiricalProcessing(d.samplesMs);
      if (
        stage.samples !== rebuilt.samples ||
        stage.meanMs !== rebuilt.meanMs ||
        stage.coefficientOfVariation !== rebuilt.coefficientOfVariation ||
        typeof stage.sampleSha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(stage.sampleSha256) ||
        d.samplesMs.some((v, i) => i > 0 && v < d.samplesMs[i - 1])
      )
        throw new Error("EMPIRICAL_STAGE_INTEGRITY");
      count += stage.samples;
    }
    if (count > 50000) throw new Error("EMPIRICAL_PROFILE_SAMPLE_BUDGET");
  }
}
export function validateEmpiricalModelBudget(input) {
  let total = 0;
  for (const n of input.nodes ?? [])
    for (const d of Object.values(n.properties ?? {}))
      if (d?.kind === "empirical") {
        total += d.samplesMs.length;
        if (total > 250000) throw new Error("EMPIRICAL_MODEL_SAMPLE_BUDGET");
      }
  if (Buffer.byteLength(JSON.stringify(input)) > 6 * 1024 * 1024)
    throw new Error("EMPIRICAL_MODEL_BYTE_BUDGET");
}
