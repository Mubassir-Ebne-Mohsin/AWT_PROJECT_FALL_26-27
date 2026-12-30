import { z } from "zod";
import { snapshotSchema } from "@/common/contracts/phase2/graph.schema";
import { simulationSchema } from "@/common/contracts/phase2/result.schema";
import { investigationStartSchema, investigationPacketSchema, investigationProposalSchema, investigationApprovalSchema } from "./ai-investigation.schema";
export const INVESTIGATION_EXECUTION = Object.freeze({ deadlineMs: 30000, dailyDrafts: 10, dailyExecutions: 3, savedPerOwner: 100 });
export const investigationIdSchema = z.uuid();
export const investigationCreateSchema = investigationStartSchema;
export const investigationPlanRequestSchema = z.strictObject({ proposal: investigationProposalSchema });
export const investigationExecuteSchema = investigationApprovalSchema;
export const investigationSavedPlanSchema = z.strictObject({
  revision: z.literal(1), hash: z.string().regex(/^[a-f0-9]{64}$/), question: z.string().min(1).max(500),
  packet: investigationPacketSchema, proposal: investigationProposalSchema,
});
export const investigationOutcomeSchema = z.strictObject({
  candidateId: z.string().min(1).max(64), snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
  comparison: z.enum(["same_workload", "changed_workload"]),
  state: z.enum(["queued", "running", "completed", "failed", "cancelled", "inconclusive"]),
  reason: z.enum(["NONE", "CANCELLED", "INTERRUPTED", "DEADLINE", "STALE_BASELINE", "SOURCE_UNAVAILABLE", "INVALID_GRAPH", "EXECUTOR_FAILED", "IDENTITY_MISMATCH", "MISSING_RESULT"]),
  startedAt: z.iso.datetime().nullable(), completedAt: z.iso.datetime().nullable(),
  summary: simulationSchema.nullable(),
  deltas: z.strictObject({ p95: z.number().finite(), errorRate: z.number().finite(), maxRho: z.number().finite() }).nullable(),
});
export const investigationRecordSchema = z.strictObject({
  id: z.uuid(), designId: z.uuid(), requestId: z.uuid(), question: z.string().min(1).max(500),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  status: z.enum(["draft", "planned", "running", "completed", "partial", "cancelled", "interrupted"]),
  proposalOrigin: z.enum(["user_reviewed_not_model_generated", "model_generated_user_reviewed"]),
  packet: investigationPacketSchema, plan: investigationSavedPlanSchema.nullable(),
  approval: investigationApprovalSchema.nullable(), deadlineAt: z.iso.datetime().nullable(),
  cancelRequested: z.boolean(), outcomes: z.array(investigationOutcomeSchema).max(3),
});
export const investigationListItemSchema = investigationRecordSchema.pick({ id: true, designId: true, question: true, status: true, createdAt: true, updatedAt: true });
export const investigationListSchema = z.strictObject({ data: z.array(investigationListItemSchema).max(INVESTIGATION_EXECUTION.savedPerOwner) });
/** Private persistence only: never sent in API views. */
export const investigationStoredSchema = z.strictObject({
  record: investigationRecordSchema, baseline: snapshotSchema,
  summary: simulationSchema.pick({ p95: true, errorRate: true, maxRho: true, nodes: true }),
});
export type InvestigationRecord = z.infer<typeof investigationRecordSchema>;
export type InvestigationStored = z.infer<typeof investigationStoredSchema>;
export type InvestigationOutcome = z.infer<typeof investigationOutcomeSchema>;
