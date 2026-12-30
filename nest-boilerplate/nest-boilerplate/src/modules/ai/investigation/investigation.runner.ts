import { AppException } from "@/common/errors";
import { randomUUID } from "node:crypto";
import { InvestigationCore } from "./investigation-core";
import type { InvestigationStore } from "./investigation.store";
import type { InvestigationSource } from "./investigation.source";
import type { InvestigationExecutor } from "./investigation.service";
import type { InvestigationOutcome } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import { computeResultSchema } from "@/modules/simulation/engine/compute";
import { ExecutionError } from "@/modules/simulation/worker/executor-error";
type Reason = InvestigationOutcome["reason"];
interface Context { store: InvestigationStore; source: InvestigationSource; executor: InvestigationExecutor;
  owner: string; id: string; abort: AbortController; now: () => Date }
export async function executeInvestigation(c: Context): Promise<void> {
  const read = () => c.store.transaction(c.owner, tx => tx.get(c.id));
  const saved = await read(), r = saved.record;
  if (r.status !== "running" || !r.plan || !r.approval) return;
  const core = new InvestigationCore(r.packet.binding, saved.baseline, { ...saved.summary, nodes: saved.summary.nodes.map(n => ({ id: n.id, rho: n.rho })) });
  const plan = core.preparePlan(r.question, r.plan.proposal);
  if (plan.hash !== r.plan.hash) throw new Error("STORED_PLAN_MISMATCH");
  const selections = core.approve(plan, r.approval, r.packet.binding);
  const session = randomUUID();
  const stop = (record: typeof r): Reason | null => {
    if (c.now().getTime() >= Date.parse(record.deadlineAt!)) return "DEADLINE";
    if (record.cancelRequested) return "CANCELLED";
    if (c.abort.signal.aborted) return c.abort.signal.reason === "DEADLINE" ? "DEADLINE" : c.abort.signal.reason === "INTERRUPTED" ? "INTERRUPTED" : "CANCELLED";
    return null;
  };
  const finish = async (reason: Reason | null) => c.store.transaction(c.owner, async tx => {
    const value = await tx.get(c.id), record = value.record;
    if (record.status !== "running") return;
    reason = reason ?? stop(record);
    const now = c.now().toISOString();
    for (const outcome of record.outcomes) if (outcome.state === "queued" || outcome.state === "running") {
      outcome.state = reason === "CANCELLED" ? "cancelled" : "inconclusive";
      outcome.reason = reason ?? "INTERRUPTED"; outcome.completedAt = now;
    }
    record.status = reason === "CANCELLED" ? "cancelled" : reason ? "interrupted" : record.outcomes.every(o => o.state === "completed") ? "completed" : "partial";
    record.updatedAt = now; await tx.save(value);
  });
  for (let i = 0; i < selections.length; i++) {
    const before = await read();
    if (before.record.status !== "running") return;
    const stopped = stop(before.record); if (stopped) { await finish(stopped); return; }
    try {
      const b = r.packet.binding;
      const current = await c.source.load(c.owner, b.designId, { expectedRevision: b.revision, runId: b.runId });
      if (Object.keys(b).some(key => current.binding[key as keyof typeof b] !== b[key as keyof typeof b])) {
        await finish("STALE_BASELINE"); return;
      }
    } catch (error) {
      const invalid = error instanceof AppException && ["CONFLICT", "VALIDATION_FAILED", "FORBIDDEN", "NOT_FOUND"].includes(error.code);
      await finish(invalid ? "STALE_BASELINE" : "SOURCE_UNAVAILABLE"); return;
    }
    const admitted = await c.store.transaction(c.owner, async tx => {
      const value = await tx.get(c.id), record = value.record;
      if (record.status !== "running" || stop(record)) return false;
      await tx.lockBaseline(record.packet.binding);
      const outcome = record.outcomes[i];
      // A saved running/terminal outcome must never be dispatched again.
      if (outcome.state !== "queued") return false;
      outcome.state = "running"; outcome.startedAt = c.now().toISOString();
      record.updatedAt = outcome.startedAt; await tx.save(value); return true;
    });
    if (!admitted) { await finish(stop((await read()).record)); return; }
    const { candidate, snapshot } = selections[i];
    const outcome: InvestigationOutcome = { ...before.record.outcomes[i], state: "failed", reason: "EXECUTOR_FAILED", summary: null, deltas: null };
    try {
      const raw = await c.executor.run(c.owner, { kind: "preview", snapshot }, { editorSessionId: session, sequence: i, signal: c.abort.signal });
      const parsed = computeResultSchema.safeParse(raw);
      if (!parsed.success || parsed.data.engineVersion !== r.packet.binding.engineVersion || parsed.data.fingerprint !== candidate.snapshotHash) {
        outcome.reason = "IDENTITY_MISMATCH";
      } else if (!parsed.data.validation.ok) { outcome.state = "inconclusive"; outcome.reason = "INVALID_GRAPH";
      } else if (!parsed.data.preview) { outcome.state = "inconclusive"; outcome.reason = "MISSING_RESULT";
      } else {
        outcome.state = "completed"; outcome.reason = "NONE"; outcome.summary = parsed.data.preview;
        // Different traffic is sensitivity evidence, never an ordinary comparable delta.
        if (candidate.comparison === "same_workload") outcome.deltas = {
          p95: outcome.summary.p95 - saved.summary.p95,
          errorRate: outcome.summary.errorRate - saved.summary.errorRate,
          maxRho: outcome.summary.maxRho - saved.summary.maxRho,
        };
      }
    } catch (error) {
      const why = stop((await read()).record);
      if (why || error instanceof ExecutionError && error.code === "CANCELLED") {
        outcome.state = why === "DEADLINE" || why === "INTERRUPTED" ? "inconclusive" : "cancelled";
        outcome.reason = why ?? "CANCELLED";
      }
      // Unknown exception text is intentionally not persisted or returned.
    }
    await c.store.transaction(c.owner, async tx => {
      const value = await tx.get(c.id), record = value.record;
      if (record.status !== "running" || record.outcomes[i].state !== "running") return;
      outcome.startedAt = record.outcomes[i].startedAt;
      outcome.completedAt = c.now().toISOString(); record.outcomes[i] = outcome;
      record.updatedAt = outcome.completedAt; await tx.save(value);
    });
  }
  await finish(null);
}
