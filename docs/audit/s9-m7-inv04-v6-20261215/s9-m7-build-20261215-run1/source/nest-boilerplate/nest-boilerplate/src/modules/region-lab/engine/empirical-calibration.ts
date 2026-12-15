import { z } from "zod";
import {
  regionalInputSchema,
  type RegionalInput,
} from "@/modules/region-lab/engine/regional-input";
export const EMPIRICAL_CALIBRATION_LIMITS = Object.freeze({
  minimumSamples: 200,
  maximumSamples: 10000,
  maximumStages: 32,
  maximumSamplesPerProfile: 50000,
  maximumExpandedSamples: 250000,
  maximumInputBytes: 6 * 1024 * 1024,
});
export const empiricalDemandSchema = z
  .strictObject({
    kind: z.literal("empirical"),
    samplesMs: z
      .array(z.number().finite().min(0).max(60000))
      .min(200)
      .max(10000),
  })
  .superRefine((d, ctx) => {
    if (!d.samplesMs.some((v) => v > 0))
      ctx.addIssue({
        code: "custom",
        message: "All-zero empirical stages are unresolved",
      });
    if (d.samplesMs.some((v, i) => i > 0 && v < d.samplesMs[i - 1]))
      ctx.addIssue({
        code: "custom",
        message: "Empirical samples must be canonically sorted",
      });
  });
export type EmpiricalDemand = z.infer<typeof empiricalDemandSchema>;
const slots = new Set([
  "serviceTime",
  "readServiceTime",
  "writeServiceTime",
  "hitTime",
  "replicationApplyTime",
  "ackTime",
]);
/** Private calibration validation: ordinary API/foundation schemas never accept empirical demands. */
export function parseEmpiricalRegional(value: unknown): RegionalInput {
  // Byte bound is supplementary to per-stage/whole-input sample bounds below.
  if (
    Buffer.byteLength(JSON.stringify(value) ?? "") >
    EMPIRICAL_CALIBRATION_LIMITS.maximumInputBytes
  )
    throw new Error("EMPIRICAL_INPUT_BYTES");
  const copy = structuredClone(value) as {
    nodes?: Array<{
      id: string;
      type: string;
      profileId?: string;
      profileVersion?: number;
      properties?: Record<string, unknown>;
    }>;
  };
  if (!Array.isArray(copy?.nodes) || copy.nodes.length > 36)
    throw new Error("EMPIRICAL_GRAPH_INVALID");
  let total = 0;
  const profileBudgets = new Map<string, { stages: number; samples: number }>();
  const patches: Array<{
    nodeId: string;
    key: string;
    demand: EmpiricalDemand;
  }> = [];
  for (const n of copy.nodes) {
    if (!n || !n.properties) continue;
    for (const [key, d] of Object.entries(n.properties)) {
      if (!d || typeof d !== "object" || Reflect.get(d, "kind") !== "empirical")
        continue;
      if (!slots.has(key)) throw new Error("EMPIRICAL_FIELD_INVALID");
      const v = empiricalDemandSchema.parse(d);
      const profileKey = n.profileId + "@" + n.profileVersion;
      const budget = profileBudgets.get(profileKey) ?? {
        stages: 0,
        samples: 0,
      };
      budget.stages++;
      budget.samples += v.samplesMs.length;
      if (budget.stages > 32 || budget.samples > 50000)
        throw new Error("EMPIRICAL_PROFILE_BUDGET");
      profileBudgets.set(profileKey, budget);
      total += v.samplesMs.length;
      if (total > 250000) throw new Error("EMPIRICAL_EXPANDED_SAMPLE_BUDGET");
      patches.push({ nodeId: n.id, key, demand: v });
      const mean = v.samplesMs.reduce((a, b) => a + b, 0) / v.samplesMs.length;
      n.properties[key] = { kind: "constant", valueMs: mean };
    }
  }
  if (!patches.length) throw new Error("EMPIRICAL_DEMAND_REQUIRED");
  const parsed = regionalInputSchema.parse(copy);
  for (const patch of patches) {
    const node = parsed.nodes.find((n) => n.id === patch.nodeId);
    if (
      !node ||
      !("properties" in node) ||
      !Object.hasOwn(node.properties, patch.key)
    )
      throw new Error("EMPIRICAL_PATCH_INVALID");
    // Only this validated private boundary carries an augmented demand through legacy graph types.
    Reflect.set(
      node.properties,
      patch.key,
      Object.freeze({
        kind: "empirical",
        samplesMs: Object.freeze([...patch.demand.samplesMs]),
      }),
    );
  }
  const profiles = new Map<string, string>();
  for (const node of parsed.nodes) {
    if (!("profileId" in node)) continue;
    const key = node.profileId + "@" + node.profileVersion;
    const body = JSON.stringify({
      type: node.type,
      properties: node.properties,
    });
    if (profiles.has(key) && profiles.get(key) !== body)
      throw new Error("EMPIRICAL_PROFILE_CONFLICT");
    profiles.set(key, body);
  }
  return parsed;
}
