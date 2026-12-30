import { z } from "zod";
import { localId, region } from "@/common/contracts/phase2/graph.schema";

/** Independent, default-off feature contract. Not registered as a live HTTP operation yet. */
export const INVESTIGATION_LIMITS = Object.freeze({ hypotheses: 3, tests: 3, candidates: 12, facts: 64, questionChars: 500 });
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.number().int().positive();
const amount = z.number().finite().nonnegative();
export const investigationStartSchema = z.strictObject({
  designId: z.uuid(), runId: z.uuid(), expectedRevision: count,
  question: z.string().trim().min(1).max(INVESTIGATION_LIMITS.questionChars),
  requestId: z.uuid(),
});
export const investigationBindingSchema = z.strictObject({
  domain: z.literal("stressforge-v1"), designId: z.uuid(), runId: z.uuid(),
  revision: count, engineVersion: z.string().min(1).max(100), inputHash: hash,
});
export const investigationFactSchema = z.strictObject({
  id: localId,
  kind: z.enum(["p95", "error_rate", "max_utilization", "node_utilization"]),
  nodeId: localId.nullable(), value: amount, unit: z.enum(["ms", "ratio"]),
}).superRefine((v, ctx) => {
  const valid = (v.kind === "p95" ? v.unit === "ms" : v.unit === "ratio")
    && (v.kind === "node_utilization" ? v.nodeId !== null : v.nodeId === null)
    && (v.kind !== "error_rate" || v.value <= 1);
  if (!valid) ctx.addIssue({ code: "custom", message: "Fact kind, unit or node reference is inconsistent" });
});
const nodeChange = { nodeId: localId };
export const investigationChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("replicas"), ...nodeChange, from: count.max(200), to: count.max(200) }),
  z.strictObject({ kind: z.literal("capacity"), ...nodeChange, from: z.number().finite().positive().max(1e9), to: z.number().finite().positive().max(1e9) }),
  z.strictObject({ kind: z.literal("region"), ...nodeChange, from: region, to: region }),
  z.strictObject({ kind: z.literal("rps"), from: amount.max(1e7), to: amount.max(1e7) }),
]);
export const investigationCandidateSchema = z.strictObject({
  id: localId, change: investigationChangeSchema,
  comparison: z.enum(["same_workload", "changed_workload"]), snapshotHash: hash,
}).superRefine((v, ctx) => {
  if (v.change.from === v.change.to) ctx.addIssue({ code: "custom", message: "Candidate must change one value" });
  if ((v.change.kind === "rps") !== (v.comparison === "changed_workload")) {
    ctx.addIssue({ code: "custom", message: "Traffic changes cannot claim fixed-workload comparability" });
  }
});
export const investigationPacketSchema = z.strictObject({
  format: z.literal("investigation-evidence-v1"), binding: investigationBindingSchema,
  facts: z.array(investigationFactSchema).min(1).max(INVESTIGATION_LIMITS.facts),
  candidates: z.array(investigationCandidateSchema).max(INVESTIGATION_LIMITS.candidates),
});
const hypothesis = z.strictObject({
  id: localId, statement: z.string().trim().min(1).max(240),
  evidenceIds: z.array(localId).min(1).max(8), candidateId: localId,
  expectedSignal: z.enum(["latency_decreases", "errors_decrease", "utilization_decreases", "little_change", "uncertain"]),
});
/** Model selects server-authored facts/candidates; no graph, metrics, code or execution arguments. */
export const investigationProposalSchema = z.strictObject({
  status: z.enum(["proposed", "insufficient_evidence"]),
  hypotheses: z.array(hypothesis).max(INVESTIGATION_LIMITS.hypotheses),
  reason: z.enum(["NONE", "NO_CANDIDATES", "MISSING_EVIDENCE", "OUT_OF_SCOPE", "NEEDS_CLARIFICATION"]),
}).superRefine((v, ctx) => {
  if (v.status === "proposed" ? v.hypotheses.length === 0 || v.reason !== "NONE" : v.hypotheses.length !== 0 || v.reason === "NONE") {
    ctx.addIssue({ code: "custom", message: "Proposal status and content disagree" });
  }
});
export const investigationApprovalSchema = z.strictObject({
  expectedPlanRevision: count, planHash: hash, requestId: z.uuid(),
  candidateIds: z.array(localId).min(1).max(INVESTIGATION_LIMITS.tests),
}).superRefine((v, ctx) => {
  if (new Set(v.candidateIds).size !== v.candidateIds.length) ctx.addIssue({ code: "custom", message: "Duplicate approved candidate" });
});
export type InvestigationBinding = z.infer<typeof investigationBindingSchema>;
export type InvestigationCandidate = z.infer<typeof investigationCandidateSchema>;
export type InvestigationChange = z.infer<typeof investigationChangeSchema>;
export type InvestigationPacket = z.infer<typeof investigationPacketSchema>;
export type InvestigationProposal = z.infer<typeof investigationProposalSchema>;
