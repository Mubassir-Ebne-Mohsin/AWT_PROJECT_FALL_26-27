import { createHash } from "node:crypto";
import { z } from "zod";
import {
  parseEmpiricalRegional,
  empiricalDemandSchema,
} from "@/modules/region-lab/engine/empirical-calibration";
import type { MeasuredCalibrationOptions } from "@/modules/region-lab/engine/measured-calibration";
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const OCCUPIED_RESOURCES = {
  single: ["app"],
  replicas: ["app-1", "app-2"],
  cache: ["backend"],
  queue: ["worker"],
  external: ["external"],
  failover: ["primary", "fallback"],
} as const;
const bindingSchema = z.strictObject({
  family: z.enum([
    "single",
    "replicas",
    "cache",
    "queue",
    "external",
    "failover",
  ]),
  resourceId: z.string().min(1).max(64),
  sourceKind: z.literal("synthetic-engineering"),
  sourceHash: hash,
  rawOrderHash: hash,
  profileHash: hash,
  demand: empiricalDemandSchema,
  releaseMode: z.literal("before_children"),
});
const channelSchema = z.strictObject({
  observationDelay: empiricalDemandSchema,
  proxyRequestDelay: empiricalDemandSchema.optional(),
  proxyResponseDelay: empiricalDemandSchema.optional(),
});
const envelopeSchema = z.strictObject({
  format: z.literal("stressforge-region-occupied-cpu-engineering-v1"),
  evidenceKind: z.literal("synthetic-engineering"),
  family: z.enum([
    "single",
    "replicas",
    "cache",
    "queue",
    "external",
    "failover",
  ]),
  input: z.unknown(),
  arrivalPlan: z
    .array(
      z.strictObject({
        id: z.number().int().min(0),
        scheduledMs: z.number().finite().min(0),
      }),
    )
    .min(1)
    .max(50000),
  bindings: z.record(z.string().min(1).max(64), bindingSchema),
  clientChannels: z.record(z.string().min(1).max(64), channelSchema),
  fitHash: hash,
});
export type OccupiedBinding = z.infer<typeof bindingSchema>;
export interface OccupiedCpuOptions extends MeasuredCalibrationOptions {
  occupiedBindings: Record<string, OccupiedBinding>;
}
export const occupiedHash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export function parseOccupiedCpuInput(value: unknown) {
  if (Buffer.byteLength(JSON.stringify(value) ?? "") > 6 * 1024 * 1024)
    throw new Error("OCCUPIED_INPUT_BYTES");
  const p = envelopeSchema.parse(value),
    expected: readonly string[] = OCCUPIED_RESOURCES[p.family];
  if (
    Object.keys(p.bindings).length !== expected.length ||
    expected.some((id) => !p.bindings[id]) ||
    occupiedHash((value as { bindings: unknown }).bindings) !== p.fitHash
  )
    throw new Error("OCCUPIED_COVERAGE_OR_FIT_HASH");
  const input = structuredClone(p.input) as ReturnType<
    typeof parseEmpiricalRegional
  >;
  if (!input || !Array.isArray(input.nodes)) throw new Error("OCCUPIED_GRAPH");
  for (const [id, b] of Object.entries(p.bindings)) {
    const { profileHash, ...body } = b;
    if (
      id !== b.resourceId ||
      b.family !== p.family ||
      occupiedHash(body) !== profileHash
    )
      throw new Error("OCCUPIED_PROFILE_LINEAGE");
    const node = input.nodes.find((n) => n.id === id);
    const type =
      p.family === "queue"
        ? "worker"
        : p.family === "external"
          ? "external"
          : "app";
    if (
      !node ||
      node.type !== type ||
      !("properties" in node) ||
      !("serviceTime" in node.properties)
    )
      throw new Error("OCCUPIED_RESOURCE_TYPE");
    node.properties.serviceTime =
      b.demand as unknown as typeof node.properties.serviceTime;
  }
  const checked = parseEmpiricalRegional(input),
    w = checked.workload;
  if (
    p.arrivalPlan.some(
      (r, i) =>
        r.id !== i ||
        r.scheduledMs >= w.warmupMs + w.durationMs ||
        (i > 0 && r.scheduledMs <= p.arrivalPlan[i - 1].scheduledMs),
    )
  )
    throw new Error("OCCUPIED_ARRIVAL_PLAN");
  if (w.operations.some((o) => o.retry.maxAttempts !== 1))
    throw new Error("OCCUPIED_RETRIES_UNSUPPORTED");
  const entries = new Set(
    checked.routing.flatMap((r) => [
      r.primaryEntryNodeId,
      ...r.fallbackEntryNodeIds,
    ]),
  );
  if (
    Object.keys(p.clientChannels).length !== entries.size ||
    [...entries].some((id) => !p.clientChannels[id])
  )
    throw new Error("OCCUPIED_CHANNEL_COVERAGE");
  let samples = 0;
  const budgets = new Map<string, { stages: number; samples: number }>();
  const add = (profile: string, count: number) => {
    samples += count;
    const b = budgets.get(profile) ?? { stages: 0, samples: 0 };
    b.stages++;
    b.samples += count;
    if (b.stages > 32 || b.samples > 50000)
      throw new Error("OCCUPIED_PROFILE_BUDGET");
    budgets.set(profile, b);
  };
  for (const n of checked.nodes)
    if ("properties" in n)
      for (const d of Object.values(n.properties))
        if (
          d &&
          typeof d === "object" &&
          "samplesMs" in d &&
          Array.isArray(d.samplesMs)
        )
          add(n.profileId + "@" + n.profileVersion, d.samplesMs.length);
  for (const [id, c] of Object.entries(p.clientChannels)) {
    const n = checked.nodes.find((n) => n.id === id);
    if (
      !n ||
      !("profileId" in n) ||
      Boolean(c.proxyRequestDelay) !== Boolean(c.proxyResponseDelay)
    )
      throw new Error("OCCUPIED_CHANNEL_PROFILE");
    for (const d of Object.values(c))
      if (d) add(n.profileId + "@" + n.profileVersion, d.samplesMs.length);
  }
  if (samples > 250000) throw new Error("OCCUPIED_EXPANDED_BUDGET");
  return { ...p, input: checked };
}
