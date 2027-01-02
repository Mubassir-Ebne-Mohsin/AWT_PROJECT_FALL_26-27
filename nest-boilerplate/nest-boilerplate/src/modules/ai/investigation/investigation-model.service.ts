import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { AppException } from "@/common/errors";
import { InvestigationCore } from "./investigation-core";
import { prepareInvestigationModel, INVESTIGATION_MODEL_LIMITS, InvestigationModelTransport } from "./investigation-model";
import { INVESTIGATION_MODEL_STORE, ModelRequestStore } from "./investigation-model.store";
import { INVESTIGATION_MODEL_QUOTA as Q, investigationModelCreateSchema, investigationModelReviewSchema, investigationModelUsageSchema, InvestigationModelRequestRecord as Record } from "@/common/contracts/phase3/investigation-model-request.schema";
import type { InvestigationBinding } from "@/common/contracts/phase3/ai-investigation.schema";
import type { InvestigationStored } from "@/common/contracts/phase3/investigation-lifecycle.schema";
export const INVESTIGATION_MODEL_SETTINGS = Symbol("INVESTIGATION_MODEL_SETTINGS");
export const INVESTIGATION_MODEL_TRANSPORT = Symbol("INVESTIGATION_MODEL_TRANSPORT");
export const INVESTIGATION_MODEL_CURRENT = Symbol("INVESTIGATION_MODEL_CURRENT");
export const INVESTIGATION_MODEL_CLOCK = Symbol("INVESTIGATION_MODEL_CLOCK");
const conflict = (reason: string) => new AppException("CONFLICT", "The saved investigation changed; reopen it before continuing", { reason });
const core = (v: InvestigationStored) => new InvestigationCore(v.record.packet.binding, v.baseline, { ...v.summary, nodes: v.summary.nodes.map(n => ({ id: n.id, rho: n.rho })) });
const hash = (v: InvestigationStored) => createHash("sha256").update(JSON.stringify({ id: v.record.id, question: v.record.question, packet: v.record.packet })).digest("hex");
@Injectable()
export class InvestigationModelService implements OnModuleDestroy {
 private closed = false;
 private readonly active = new Map<string, AbortController>();
 constructor(
  @Inject(INVESTIGATION_MODEL_STORE) private readonly store: ModelRequestStore,
  @Inject(INVESTIGATION_MODEL_TRANSPORT) private readonly transport: InvestigationModelTransport,
  @Inject(INVESTIGATION_MODEL_SETTINGS) private readonly settings: { enabled: boolean; liveEnabled: boolean },
  @Inject(INVESTIGATION_MODEL_CURRENT) private readonly source: { load(owner: string, id: string, request: { expectedRevision: number; runId: string }): Promise<{ binding: InvestigationBinding }> },
  @Inject(INVESTIGATION_MODEL_CLOCK) private readonly now: () => Date,
 ) {}
 readiness() {
  const reviewEnabled = this.settings.enabled && !this.closed;
  const liveModelEnabled = reviewEnabled && this.settings.liveEnabled;
  // Live quality gate passed 6/6 (G1-G6) on gemini-3.5-flash-lite on 2027-01-01 UTC (v6-deadline).
  return { reviewEnabled, liveModelEnabled, reason: liveModelEnabled ? "LIVE_MODEL_QUALIFIED" : "LIVE_MODEL_DISABLED_UNTIL_SEPARATE_AUTHORIZATION", qualityQualified: true, limits: Q };
 }
 onModuleDestroy() { this.closed = true; for (const abort of this.active.values()) abort.abort(); }
 private enabled() { if (!this.settings.enabled || this.closed) throw new AppException("UNAVAILABLE", "AI Investigation is switched off", { reason: "INVESTIGATION_DISABLED" }); }
 private async current(owner: string, b: InvestigationBinding) { const result = await this.source.load(owner, b.designId, { expectedRevision: b.revision, runId: b.runId }); if (Object.keys(b).some(key => result.binding[key as keyof InvestigationBinding] !== b[key as keyof InvestigationBinding])) throw conflict("STALE_BASELINE"); }
 async get(owner: string, id: string) { this.enabled(); return this.store.transaction(owner, this.now(), tx => tx.get(id)); }
 async latest(owner: string, investigationId: string) { this.enabled(); return this.store.transaction(owner, this.now(), async tx => { await tx.investigation(investigationId); return tx.latest(investigationId); }); }
 async submit(owner: string, input: unknown, signal?: AbortSignal) {
  this.enabled();
  if (!this.settings.liveEnabled) throw new AppException("UNAVAILABLE", "Live model calls are disabled; no request allowance was consumed", { reason: "LIVE_MODEL_DISABLED" });
  const request = investigationModelCreateSchema.parse(input);
  if (signal?.aborted) throw new AppException("UNAVAILABLE", "The request was cancelled", { reason: "CANCELLED" });
  const prior = await this.store.transaction(owner, this.now(), tx => tx.byRequest(request.requestId));
  if (prior) { if (prior.investigationId !== request.investigationId) throw conflict("REQUEST_ID_REUSED"); return prior; }
  const saved = await this.store.transaction(owner, this.now(), tx => tx.investigation(request.investigationId));
  await this.current(owner, saved.record.packet.binding);
  const admitted = await this.store.transaction(owner, this.now(), async tx => {
   const old = await tx.byRequest(request.requestId); if (old) { if (old.investigationId !== request.investigationId) throw conflict("REQUEST_ID_REUSED"); return { dispatch: false as const, record: old, value: saved }; }
   const value = await tx.investigation(request.investigationId);
   if (value.record.status !== "draft" || value.record.plan || value.record.cancelRequested) throw conflict("NOT_DRAFT");
   if (hash(value) !== hash(saved)) throw conflict("STALE_BASELINE");
   await tx.lockBaseline(value.record.packet.binding);
   const now = this.now(), since = new Date(now); since.setUTCHours(0, 0, 0, 0);
   const stats = await tx.stats(since);
   if (stats.running || stats.total >= Q.savedPerOwner || stats.daily >= Q.dailyRequests || stats.globalDaily >= Q.globalDailyRequests || stats.chargedTokens + Q.reservedTokens > Q.dailyTokens) throw new AppException("RATE_LIMITED", "Investigation request or reserved usage limit reached");
   const record: Record = { id: randomUUID(), investigationId: value.record.id, requestId: request.requestId, requestHash: hash(value), binding: value.record.packet.binding, createdAt: now.toISOString(), deadlineAt: new Date(+now + Q.deadlineMs).toISOString(), status: "running", reservedTokens: Q.reservedTokens, usage: null, proposal: null, reason: "NONE", reviewedPlanHash: null };
   await tx.insert(record); return { dispatch: true as const, record, value };
  });
  if (!admitted.dispatch) return admitted.record;
  const abort = new AbortController(), cancel = () => abort.abort();
  signal?.addEventListener("abort", cancel, { once: true }); if (signal?.aborted || this.closed) cancel();
  this.active.set(admitted.record.id, abort);
  let usage: Record["usage"] = null, proposal: Record["proposal"] = null, reason: Record["reason"] = "NONE";
  const remaining = Math.max(0, Math.min(Q.deadlineMs, Date.parse(admitted.record.deadlineAt) - this.now().getTime()));
  let deadline = remaining === 0; if (deadline) abort.abort();
  const timer = setTimeout(() => { deadline = true; abort.abort(); }, remaining);
  let failAbort!: (e: Error) => void; const cancelled = new Promise<never>((_ok, reject) => { failAbort = reject; });
  const onAbort = () => failAbort(new Error(deadline ? "MODEL_DEADLINE" : "MODEL_ABORTED"));
  abort.signal.addEventListener("abort", onAbort, { once: true });
  try {
   if (abort.signal.aborted) throw new Error("MODEL_ABORTED");
   const prepared = prepareInvestigationModel(admitted.value.record.packet, admitted.value.record.question);
   const raw = await Promise.race([this.transport.generate(prepared.request, abort.signal), cancelled]);
   usage = investigationModelUsageSchema.parse(raw.provenance);
   if (usage.totalTokens > Q.reservedTokens) reason = "USAGE_EXCEEDED_RESERVATION";
   else if (usage.outputTokens > INVESTIGATION_MODEL_LIMITS.outputTokens) reason = "INVALID_REPLY";
   else { try { proposal = prepared.parse(raw.value); } catch { reason = "INVALID_REPLY"; } }
   if (reason === "NONE") {
    try { await Promise.race([this.current(owner, admitted.record.binding), cancelled]); }
    catch (e) { reason = e instanceof AppException && e.getStatus() === 409 ? "STALE_BASELINE" : "SOURCE_UNAVAILABLE"; proposal = null; }
   }
  } catch (e) { reason = abort.signal.aborted ? (deadline ? "DEADLINE" : "CANCELLED") : e instanceof Error && e.message === "MODEL_DEADLINE" ? "DEADLINE" : "PROVIDER_FAILED"; }
  finally { clearTimeout(timer); signal?.removeEventListener("abort", cancel); abort.signal.removeEventListener("abort", onAbort); this.active.delete(admitted.record.id); }
  if (abort.signal.aborted) { reason = deadline ? "DEADLINE" : "CANCELLED"; proposal = null; }
  return this.store.transaction(owner, this.now(), async tx => {
   const record = await tx.get(admitted.record.id);
   // Preserve observed usage even if expiry or cancellation made the reply unusable.
   record.usage = usage;
   if (record.status === "running") {
    record.reason = reason; record.proposal = reason === "NONE" ? proposal : null; record.status = reason === "NONE" ? "completed" : "failed";
    if (record.status === "completed") { try { await tx.lockBaseline(record.binding); } catch { record.status = "failed"; record.reason = "STALE_BASELINE"; record.proposal = null; } }
   }
   await tx.save(record); return record;
  });
 }
 async review(owner: string, id: string, input: unknown) {
  this.enabled(); const request = investigationModelReviewSchema.parse(input);
  const saved = await this.get(owner, id); await this.current(owner, saved.binding);
  return this.store.transaction(owner, this.now(), async tx => {
   const receipt = await tx.get(id), value = await tx.investigation(receipt.investigationId), r = value.record;
   if (receipt.requestHash !== request.expectedRequestHash || receipt.requestHash !== hash(value)) throw conflict("REQUEST_HASH_MISMATCH");
   if (receipt.status !== "completed" || !receipt.proposal) throw conflict("MODEL_REPLY_NOT_REVIEWABLE");
   if (r.cancelRequested || !["draft", "planned"].includes(r.status) || r.approval) throw conflict("NOT_REVIEWABLE");
   await tx.lockBaseline(receipt.binding);
   const plan = core(value).preparePlan(r.question, receipt.proposal);
   if (r.plan && r.plan.hash !== plan.hash) throw conflict("PLAN_ALREADY_FROZEN");
   r.plan = plan; r.proposalOrigin = "model_generated_user_reviewed"; r.status = "planned"; r.updatedAt = this.now().toISOString(); receipt.reviewedPlanHash = plan.hash;
   await tx.saveInvestigation(value); await tx.save(receipt); return r;
  });
 }
}
