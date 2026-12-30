import { z } from "zod";
import { investigationBindingSchema, investigationProposalSchema } from "./ai-investigation.schema";
export const INVESTIGATION_MODEL_QUOTA = Object.freeze({ dailyRequests: 2, globalDailyRequests: 10, reservedTokens: 33792, dailyTokens: 67584, savedPerOwner: 100, deadlineMs: 10000 });
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const tokens = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const investigationModelUsageSchema = z.strictObject({ provider: z.literal("gemini"), configuredModel: z.string().min(1).max(128), returnedModel: z.string().min(1).max(128), promptTokens: tokens, outputTokens: tokens, totalTokens: tokens }).refine(v => v.totalTokens >= v.promptTokens + v.outputTokens, "Inconsistent usage");
export const investigationModelCreateSchema = z.strictObject({ investigationId: z.uuid(), requestId: z.uuid() });
export const investigationModelReviewSchema = z.strictObject({ expectedRequestHash: hash, reviewed: z.literal(true) });
export const investigationModelRequestSchema = z.strictObject({
 id: z.uuid(), investigationId: z.uuid(), requestId: z.uuid(), requestHash: hash, binding: investigationBindingSchema,
 createdAt: z.iso.datetime(), deadlineAt: z.iso.datetime(), status: z.enum(["running", "completed", "failed", "interrupted"]),
 reservedTokens: z.literal(33792), usage: investigationModelUsageSchema.nullable(), proposal: investigationProposalSchema.nullable(),
 reason: z.enum(["NONE", "CANCELLED", "DEADLINE", "INTERRUPTED", "PROVIDER_FAILED", "INVALID_REPLY", "STALE_BASELINE", "SOURCE_UNAVAILABLE", "USAGE_EXCEEDED_RESERVATION"]),
 reviewedPlanHash: hash.nullable(),
});
export type InvestigationModelRequestRecord = z.infer<typeof investigationModelRequestSchema>;
