import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AppException } from "@/common/errors";
import { InvestigationCore } from "./investigation-core";
import { INVESTIGATION_STORE, InvestigationStore } from "./investigation.store";
import { INVESTIGATION_SOURCE, InvestigationSource } from "./investigation.source";
import { investigationCreateSchema, investigationExecuteSchema, investigationPlanRequestSchema, investigationRecordSchema,
  InvestigationStored, InvestigationRecord, INVESTIGATION_EXECUTION } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import type { InvestigationBinding } from "@/common/contracts/phase3/ai-investigation.schema";
import type { Calculation, ComputeResult } from "@/modules/simulation/engine/compute";
import { executeInvestigation } from "./investigation.runner";
export const INVESTIGATION_SETTINGS = Symbol("INVESTIGATION_SETTINGS");
export const INVESTIGATION_EXECUTOR = Symbol("INVESTIGATION_EXECUTOR");
export const INVESTIGATION_CLOCK = Symbol("INVESTIGATION_CLOCK");
export interface InvestigationExecutor {
  run(owner: string, calculation: Calculation, admission: { editorSessionId: string; sequence: number; signal: AbortSignal }): Promise<ComputeResult>;
}
const fail = (reason: string) => new AppException("CONFLICT", "Investigation request no longer matches its saved state", { reason });
export const investigationCore = (value: InvestigationStored) => new InvestigationCore(value.record.packet.binding, value.baseline, {
  ...value.summary, nodes: value.summary.nodes.map(n => ({ id: n.id, rho: n.rho })),
});
const view = (value: InvestigationStored) => investigationRecordSchema.parse(value.record);
const canonical = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const o = value as Record<string, unknown>;
  return "{" + Object.keys(o).sort().map(k => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
};
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
@Injectable()
export class InvestigationService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(InvestigationService.name);
  private readonly active = new Map<string, { abort: AbortController; promise: Promise<void> }>();
  private timer?: NodeJS.Timeout;
  private closed = false;
  constructor(
    @Inject(INVESTIGATION_STORE) private readonly store: InvestigationStore,
    @Inject(INVESTIGATION_SOURCE) private readonly source: InvestigationSource,
    @Inject(INVESTIGATION_EXECUTOR) private readonly executor: InvestigationExecutor,
    @Inject(INVESTIGATION_SETTINGS) private readonly settings: { enabled: boolean },
    @Inject(INVESTIGATION_CLOCK) private readonly now: () => Date,
  ) {}
  private enabled() {
    if (!this.settings.enabled || this.closed) throw new AppException("UNAVAILABLE", "AI Investigation is switched off", { reason: "INVESTIGATION_DISABLED" });
  }
  async onApplicationBootstrap() {
    if (!this.settings.enabled) return;
    await this.store.expire(this.now());
    this.timer = setInterval(() => void this.store.expire(this.now()).catch(() => this.logger.warn("Investigation recovery deferred")), 10000);
    this.timer.unref();
  }
  async onModuleDestroy() {
    this.closed = true; clearInterval(this.timer);
    for (const task of this.active.values()) task.abort.abort("INTERRUPTED");
    await Promise.allSettled([...this.active.values()].map(task => task.promise));
  }
  private async current(owner: string, b: InvestigationBinding) {
    const current = await this.source.load(owner, b.designId, { expectedRevision: b.revision, runId: b.runId });
    if (!same(current.binding, b)) throw fail("STALE_BASELINE");
    return current;
  }
  async create(owner: string, input: unknown): Promise<InvestigationRecord> {
    this.enabled(); const request = investigationCreateSchema.parse(input);
    const match = (value: InvestigationStored) => {
      const r = value.record, b = r.packet.binding;
      if (r.question !== request.question || b.designId !== request.designId || b.runId !== request.runId || b.revision !== request.expectedRevision) throw fail("REQUEST_ID_REUSED");
      return view(value);
    };
    const old = await this.store.transaction(owner, tx => tx.byRequest(request.requestId));
    if (old) return match(old);
    const source = await this.source.load(owner, request.designId, request);
    const core = new InvestigationCore(source.binding, source.snapshot, { ...source.summary, nodes: source.summary.nodes.map(n => ({ id: n.id, rho: n.rho })) });
    return this.store.transaction(owner, async tx => {
      const existing = await tx.byRequest(request.requestId); if (existing) return match(existing);
      await tx.lockBaseline(source.binding);
      const now = this.now(), since = new Date(now); since.setUTCHours(0, 0, 0, 0);
      const counts = await tx.counts(since);
      if (counts.total >= INVESTIGATION_EXECUTION.savedPerOwner || counts.drafts >= INVESTIGATION_EXECUTION.dailyDrafts)
        throw new AppException("RATE_LIMITED", "Investigation storage or daily limit reached");
      const record: InvestigationRecord = { id: randomUUID(), designId: request.designId, requestId: request.requestId, question: request.question,
        createdAt: now.toISOString(), updatedAt: now.toISOString(), status: "draft", proposalOrigin: "user_reviewed_not_model_generated",
        packet: core.packet, plan: null, approval: null, deadlineAt: null, cancelRequested: false, outcomes: [] };
      const value = { record, baseline: source.snapshot, summary: source.summary };
      await tx.insert(value); return view(value);
    });
  }
  async get(owner: string, id: string) {
    this.enabled(); await this.store.expire(this.now());
    return this.store.transaction(owner, async tx => view(await tx.get(id)));
  }
  async list(owner: string) {
    this.enabled(); await this.store.expire(this.now());
    return this.store.transaction(owner, async tx => ({ data: (await tx.list()).map(value => {
      const r = value.record; return { id: r.id, designId: r.designId, question: r.question, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt };
    }) }));
  }
  async savePlan(owner: string, id: string, input: unknown) {
    this.enabled(); const request = investigationPlanRequestSchema.parse(input);
    const saved = await this.store.transaction(owner, tx => tx.get(id));
    await this.current(owner, saved.record.packet.binding);
    return this.store.transaction(owner, async tx => {
      const value = await tx.get(id), r = value.record;
      await tx.lockBaseline(r.packet.binding);
      let plan;
      try { plan = investigationCore(value).preparePlan(r.question, request.proposal); }
      catch { throw new AppException("VALIDATION_FAILED", "The hypothesis plan contains unsupported references"); }
      if (r.plan) { if (r.plan.hash !== plan.hash) throw fail("PLAN_ALREADY_FROZEN"); return view(value); }
      if (r.status !== "draft") throw fail("NOT_DRAFT");
      r.plan = plan; r.status = "planned"; r.updatedAt = this.now().toISOString();
      await tx.save(value); return view(value);
    });
  }
  async execute(owner: string, id: string, input: unknown, signal?: AbortSignal) {
    this.enabled(); const approval = investigationExecuteSchema.parse(input);
    if (signal?.aborted) throw new AppException("UNAVAILABLE", "The request was cancelled", { reason: "CANCELLED" });
    await this.store.expire(this.now());
    const saved = await this.store.transaction(owner, tx => tx.get(id));
    if (saved.record.approval) {
      if (!same(saved.record.approval, approval)) throw fail("EXECUTION_ALREADY_CONSUMED");
      return view(saved);
    }
    await this.current(owner, saved.record.packet.binding);
    const claimed = await this.store.transaction(owner, async tx => {
      const value = await tx.get(id), r = value.record;
      if (r.approval) { if (!same(r.approval, approval)) throw fail("EXECUTION_ALREADY_CONSUMED"); return false; }
      if (r.status !== "planned" || !r.plan) throw fail("PLAN_REQUIRED");
      await tx.lockBaseline(r.packet.binding);
      const core = investigationCore(value), plan = core.preparePlan(r.question, r.plan.proposal);
      if (r.plan.hash !== plan.hash) throw fail("STORED_PLAN_MISMATCH");
      let selected;
      try { selected = core.approve(plan, approval, r.packet.binding); }
      catch { throw new AppException("VALIDATION_FAILED", "Approval must select only tests in the exact saved plan"); }
      const now = this.now(), since = new Date(now); since.setUTCHours(0, 0, 0, 0);
      const counts = await tx.counts(since);
      if (counts.running || counts.executions >= INVESTIGATION_EXECUTION.dailyExecutions)
        throw new AppException("RATE_LIMITED", "An investigation is running or the daily execution limit was reached");
      r.approval = approval; r.status = "running"; r.updatedAt = now.toISOString();
      r.deadlineAt = new Date(now.getTime() + INVESTIGATION_EXECUTION.deadlineMs).toISOString();
      r.outcomes = selected.map(({ candidate }) => ({ candidateId: candidate.id, snapshotHash: candidate.snapshotHash,
        comparison: candidate.comparison, state: "queued", reason: "NONE", startedAt: null, completedAt: null, summary: null, deltas: null }));
      await tx.save(value); return r.deadlineAt;
    });
    if (!claimed) return this.get(owner, id);
    const abort = new AbortController(), onAbort = () => abort.abort("CANCELLED");
    signal?.addEventListener("abort", onAbort, { once: true }); if (signal?.aborted) onAbort();
    if (this.closed) abort.abort("INTERRUPTED");
    const remaining = Math.max(0, Math.min(INVESTIGATION_EXECUTION.deadlineMs, Date.parse(claimed) - this.now().getTime()));
    const timer = setTimeout(() => abort.abort("DEADLINE"), remaining); timer.unref();
    const promise = executeInvestigation({ store: this.store, source: this.source, executor: this.executor, now: this.now, owner, id, abort });
    this.active.set(id, { abort, promise });
    try { await promise; }
    catch {
      abort.abort("INTERRUPTED");
      try {
        await this.store.transaction(owner, async tx => {
          const value = await tx.get(id), r = value.record;
          if (r.status !== "running") return;
          const at = this.now().toISOString(); r.status = "interrupted"; r.updatedAt = at;
          for (const o of r.outcomes) if (o.state === "queued" || o.state === "running") {
            o.state = "inconclusive"; o.reason = "INTERRUPTED"; o.completedAt = at;
          }
          await tx.save(value);
        });
      } catch { throw new AppException("UNAVAILABLE", "Investigation persistence is unavailable; check the saved record after recovery"); }
    }
    finally { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); this.active.delete(id); }
    return this.get(owner, id);
  }
  async cancel(owner: string, id: string) {
    this.enabled();
    const record = await this.store.transaction(owner, async tx => {
      const value = await tx.get(id), r = value.record;
      if (["draft", "planned", "running"].includes(r.status)) {
        r.cancelRequested = true; r.updatedAt = this.now().toISOString();
        if (r.status !== "running") r.status = "cancelled";
        await tx.save(value);
      }
      return view(value);
    });
    if (record.cancelRequested) this.active.get(id)?.abort.abort("CANCELLED");
    return record;
  }
}
