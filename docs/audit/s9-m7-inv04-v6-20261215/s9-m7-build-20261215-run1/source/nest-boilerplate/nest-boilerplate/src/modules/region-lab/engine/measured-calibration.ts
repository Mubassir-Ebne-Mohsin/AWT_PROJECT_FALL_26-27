import { createHash } from "node:crypto";
import { z } from "zod";
import { empiricalDemandSchema, parseEmpiricalRegional, type EmpiricalDemand } from "@/modules/region-lab/engine/empirical-calibration";
export interface MeasuredCalibrationOptions {
  deadlinePolicy: "continue_admitted_work";
  arrivalPlan?: readonly { id: number; scheduledMs: number }[];
  clientChannels?: Record<string, { observationDelay: EmpiricalDemand; proxyRequestDelay?: EmpiricalDemand; proxyResponseDelay?: EmpiricalDemand }>;
}
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const planSchema = z.strictObject({
  format: z.literal("stressforge-region-arrival-plan-v3"), cellId: z.string().min(1).max(128), phase: z.enum(["pilot","fit","heldout","saturation"]),
  rps: z.number().finite().positive().max(20000), seed: z.number().int().min(0).max(4294967295),
  warmupMs: z.number().finite().min(0).max(120000), durationMs: z.number().finite().positive().max(3600000),
  roots: z.array(z.strictObject({ id: z.number().int().min(0), scheduledMs: z.number().finite().min(0) })).max(50000), sha256: hash,
});
const channelSchema = z.strictObject({ observationDelay: empiricalDemandSchema, proxyRequestDelay: empiricalDemandSchema.optional(), proxyResponseDelay: empiricalDemandSchema.optional() });
const envelopeSchema = z.strictObject({
  format: z.literal("stressforge-region-measured-calibration-v3"), input: z.unknown(), arrivalPlan: planSchema,
  clientChannels: z.record(z.string().min(1).max(64), channelSchema), protocolSemanticSha256: hash, frozenFitSha256: hash,
});
export function parseMeasuredCalibration(value: unknown) {
  if (Buffer.byteLength(JSON.stringify(value) ?? "") > 6 * 1024 * 1024) throw new Error("MEASURED_INPUT_BYTES");
  const envelope = envelopeSchema.parse(value);
  const input = parseEmpiricalRegional(envelope.input), w = input.workload, p = envelope.arrivalPlan;
  if (w.arrival !== "poisson" || p.rps !== w.baselineRps || p.seed !== input.seed || p.warmupMs !== w.warmupMs || p.durationMs !== w.durationMs || w.operations.some(o => o.retry.maxAttempts !== 1) || w.schedule.some(s => s.multiplier !== 1)) throw new Error("MEASURED_PLAN_CONFIG");
  if (p.roots.some((r,i) => r.id !== i || r.scheduledMs >= p.warmupMs+p.durationMs || (i > 0 && r.scheduledMs <= p.roots[i-1].scheduledMs))) throw new Error("MEASURED_PLAN_ROOTS");
  let offset = 0, index = 0;
  while (true) {
    const u = (createHash("sha256").update(`stage8-arrivals-v1:${p.seed}:${index}`).digest().readUInt32BE(0) + 0.5) / 4294967296;
    offset += -Math.log1p(-u) * 1000 / p.rps;
    if (offset >= p.warmupMs + p.durationMs) break;
    if (index >= 50000 || p.roots[index]?.scheduledMs !== offset) throw new Error("MEASURED_PLAN_GENERATION");
    index++;
  }
  if (index !== p.roots.length) throw new Error("MEASURED_PLAN_GENERATION");
  const payload = { format:p.format,cellId:p.cellId,phase:p.phase,rps:p.rps,seed:p.seed,warmupMs:p.warmupMs,durationMs:p.durationMs,roots:p.roots };
  if (createHash("sha256").update(JSON.stringify(payload)).digest("hex") !== p.sha256) throw new Error("MEASURED_PLAN_HASH");
  const entries = new Set(input.routing.flatMap(r => [r.primaryEntryNodeId,...r.fallbackEntryNodeIds]));
  if (Object.keys(envelope.clientChannels).length !== entries.size || Object.keys(envelope.clientChannels).some(k => !entries.has(k))) throw new Error("MEASURED_CHANNEL_COVERAGE");
  let samples = 0;
  const budgets = new Map<string,{stages:number;samples:number}>();
  const add = (key:string,d:EmpiricalDemand) => {
    samples += d.samplesMs.length;
    const b = budgets.get(key) ?? {stages:0,samples:0}; b.stages++; b.samples += d.samplesMs.length;
    if (b.stages > 32 || b.samples > 50000) throw new Error("MEASURED_PROFILE_BUDGET");
    budgets.set(key,b);
  };
  for (const node of input.nodes) if ("properties" in node) for (const d of Object.values(node.properties)) {
    if (d && typeof d === "object" && "samplesMs" in d && Array.isArray(d.samplesMs)) add(node.profileId + "@" + node.profileVersion, empiricalDemandSchema.parse(d));
  }
  for (const [entry,c] of Object.entries(envelope.clientChannels)) {
    const node = input.nodes.find(n => n.id === entry)!;
    if (!("profileId" in node)) throw new Error("MEASURED_ENTRY_PROFILE");
    if (Boolean(c.proxyRequestDelay) !== Boolean(c.proxyResponseDelay)) throw new Error("MEASURED_PROXY_PAIR");
    for (const d of Object.values(c)) if (d) add(node.profileId + "@" + node.profileVersion,d);
  }
  if (samples > 250000) throw new Error("MEASURED_EXPANDED_SAMPLE_BUDGET");
  return { ...envelope, input };
}
