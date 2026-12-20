import { z } from "zod";
import { api } from "@/lib/api/client";
const uuid = z.uuid(), hash = z.string().regex(/^[a-f0-9]{64}$/), number = z.number().finite();
const binding = z.object({ designId: uuid, runId: uuid, revision: number.int().positive(), engineVersion: z.string(), inputHash: hash });
const change = z.discriminatedUnion("kind", [
 z.object({ kind: z.literal("replicas"), nodeId: z.string(), from: number, to: number }),
 z.object({ kind: z.literal("capacity"), nodeId: z.string(), from: number, to: number }),
 z.object({ kind: z.literal("region"), nodeId: z.string(), from: z.string(), to: z.string() }),
 z.object({ kind: z.literal("rps"), from: number, to: number }),
]);
const candidate = z.object({ id: z.string(), change, comparison: z.enum(["same_workload", "changed_workload"]), snapshotHash: hash });
const proposal = z.object({ status: z.enum(["proposed", "insufficient_evidence"]), reason: z.string(), hypotheses: z.array(z.object({ id: z.string(), statement: z.string().max(240), evidenceIds: z.array(z.string()).max(8), candidateId: z.string(), expectedSignal: z.string() })).max(3) });
const summary = z.object({ p95: number, errorRate: number, maxRho: number });
export const investigationViewSchema = z.object({ id: uuid, designId: uuid, question: z.string(), status: z.enum(["draft", "planned", "running", "completed", "partial", "cancelled", "interrupted"]), proposalOrigin: z.enum(["user_reviewed_not_model_generated", "model_generated_user_reviewed"]),
 packet: z.object({ binding, facts: z.array(z.object({ id: z.string(), kind: z.string(), nodeId: z.string().nullable(), value: number, unit: z.enum(["ms", "ratio"]) })).max(64), candidates: z.array(candidate).max(12) }),
 plan: z.object({ revision: z.literal(1), hash, proposal }).nullable(),
 outcomes: z.array(z.object({ candidateId: z.string(), comparison: z.enum(["same_workload", "changed_workload"]), state: z.enum(["queued", "running", "completed", "failed", "cancelled", "inconclusive"]), reason: z.string(), summary: summary.nullable(), deltas: summary.nullable() })).max(3),
});
const usage = z.object({ provider: z.literal("gemini"), configuredModel: z.string(), returnedModel: z.string(), promptTokens: number.int().nonnegative(), outputTokens: number.int().nonnegative(), totalTokens: number.int().nonnegative() });
export const modelRequestViewSchema = z.object({ id: uuid, investigationId: uuid, requestId: uuid, requestHash: hash, binding, status: z.enum(["running", "completed", "failed", "interrupted"]), reservedTokens: number.int(), usage: usage.nullable(), proposal: proposal.nullable(), reason: z.string(), reviewedPlanHash: hash.nullable() });
export type InvestigationView = z.infer<typeof investigationViewSchema>;
export type ModelRequestView = z.infer<typeof modelRequestViewSchema>;
export type InvestigationProposal = z.infer<typeof proposal>;
export type InvestigationCandidate = z.infer<typeof candidate>;
const local = { scope: "local" as const };
const path = (id: string) => "/ai/investigations/" + uuid.parse(id);
const modelPath = (id: string) => "/ai/investigation-model/requests/" + uuid.parse(id);
export const investigationApi = {
 readiness: async (signal?: AbortSignal) => z.object({ reviewEnabled: z.boolean(), liveModelEnabled: z.boolean(), reason: z.string(), limits: z.object({ dailyRequests: number.int().positive(), dailyTokens: number.int().positive(), reservedTokens: number.int().positive() }).optional() }).parse(await api("/ai/investigation-model/readiness", { ...local, signal })),
 list: async (signal?: AbortSignal) => z.object({ data: z.array(z.object({ id: uuid, designId: uuid, question: z.string(), status: z.string(), createdAt: z.string() })).max(100) }).parse(await api("/ai/investigations", { ...local, signal })),
 create: async (body: { designId: string; runId: string; expectedRevision: number; question: string; requestId: string }, signal?: AbortSignal) => investigationViewSchema.parse(await api("/ai/investigations", { ...local, method: "POST", body, signal })),
 get: async (id: string, signal?: AbortSignal) => investigationViewSchema.parse(await api(path(id), { ...local, signal })),
 plan: async (id: string, body: InvestigationProposal, signal?: AbortSignal) => investigationViewSchema.parse(await api(path(id) + "/plan", { ...local, method: "POST", body: { proposal: body }, signal })),
 execute: async (id: string, body: { expectedPlanRevision: number; planHash: string; requestId: string; candidateIds: string[] }, signal?: AbortSignal) => investigationViewSchema.parse(await api(path(id) + "/execute", { ...local, method: "POST", body, signal, timeoutMs: 40000 })),
 cancel: async (id: string, signal?: AbortSignal) => investigationViewSchema.parse(await api(path(id) + "/cancel", { ...local, method: "POST", signal })),
 requestModel: async (body: { investigationId: string; requestId: string }, signal?: AbortSignal) => modelRequestViewSchema.parse(await api("/ai/investigation-model/requests", { ...local, method: "POST", body, signal })),
 latestModel: async (id: string, signal?: AbortSignal) => modelRequestViewSchema.nullable().parse(await api("/ai/investigation-model/requests/for-investigation/" + uuid.parse(id), { ...local, signal })),
 getModel: async (id: string, signal?: AbortSignal) => modelRequestViewSchema.parse(await api(modelPath(id), { ...local, signal })),
 reviewModel: async (id: string, expectedRequestHash: string, signal?: AbortSignal) => investigationViewSchema.parse(await api(modelPath(id) + "/review", { ...local, method: "POST", body: { expectedRequestHash, reviewed: true }, signal })),
};
export function candidateDescription(c: InvestigationCandidate) { return (c.change.kind === "rps" ? "Traffic sensitivity" : c.change.nodeId + ": " + c.change.kind) + " · " + c.change.from + " → " + c.change.to; }
export function assertInvestigationContext(r: InvestigationView, designId: string, runId: string) { if (r.designId !== designId || r.packet.binding.designId !== designId || r.packet.binding.runId !== runId) throw new Error("Open the matching recorded result before reviewing this investigation."); }
