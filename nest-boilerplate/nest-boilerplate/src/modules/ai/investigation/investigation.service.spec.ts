jest.mock("@/config", () => ({ appConfig: { env: {} } }));
import { randomUUID } from "node:crypto";
import { InvestigationService, InvestigationExecutor } from "./investigation.service";
import { InvestigationStore, InvestigationTransaction, interruptStored } from "./investigation.store";
import { InvestigationSource } from "./investigation.source";
import { InvestigationStored, investigationStoredSchema, INVESTIGATION_EXECUTION } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import { MODEL_VERSION, Snapshot, TRAFFIC_DEFAULTS } from "@/common/contracts/phase2/graph.schema";
import { calculate } from "@/modules/simulation/engine/compute";
import { AppException } from "@/common/errors";
import { ExecutionError } from "@/modules/simulation/worker/executor-error";

const owner = "00000000-0000-4000-8000-000000000001";
const stranger = "00000000-0000-4000-8000-000000000002";
class MemoryStore implements InvestigationStore {
  rows = new Map<string, { owner: string; value: InvestigationStored }>();
  tail = Promise.resolve(); saves = 0; failSave = false;
  async transaction<T>(account: string, work: (tx: InvestigationTransaction) => Promise<T>): Promise<T> {
    const previous = this.tail; let release!: () => void;
    this.tail = new Promise<void>(resolve => { release = resolve; }); await previous;
    const draft = structuredClone(this.rows);
    const get = async (id: string) => {
      const row = draft.get(id);
      if (!row) throw new AppException("NOT_FOUND", "Investigation not found");
      if (row.owner !== account) throw new AppException("FORBIDDEN", "Private investigation");
      return structuredClone(row.value);
    };
    try {
      const result = await work({
        get, byRequest: async key => structuredClone([...draft.values()].find(r => r.owner === account && r.value.record.requestId === key)?.value ?? null),
        list: async () => [...draft.values()].filter(r => r.owner === account).map(r => structuredClone(r.value)),
        counts: async since => {
          const all = [...draft.values()], own = all.filter(r => r.owner === account).map(r => r.value.record);
          return { total: own.length, drafts: own.filter(r => Date.parse(r.createdAt) >= +since).length,
            executions: own.filter(r => r.approval && Date.parse(r.deadlineAt!) - INVESTIGATION_EXECUTION.deadlineMs >= +since).length,
            running: all.filter(r => r.value.record.status === "running").length };
        },
        lockBaseline: async () => {},
        insert: async value => { draft.set(value.record.id, { owner: account, value: investigationStoredSchema.parse(value) }); },
        save: async value => {
          await get(value.record.id); this.saves++;
          if (this.failSave) throw new Error("database detail must not leak");
          draft.set(value.record.id, { owner: account, value: investigationStoredSchema.parse(value) });
        },
      });
      this.rows = draft; return structuredClone(result);
    } finally { release(); }
  }
  async expire(now: Date) {
    const accounts = [...new Set([...this.rows.values()].map(r => r.owner))];
    for (const account of accounts) await this.transaction(account, async tx => {
      for (const row of await tx.list()) if (row.record.status === "running" && Date.parse(row.record.deadlineAt!) <= +now) await tx.save(interruptStored(row, now));
    });
  }
}
function harness(enabled = true) {
  const store = new MemoryStore(); let now = new Date("2026-12-17T12:00:00.000Z");
  const snapshot: Snapshot = { schemaVersion: 1, traffic: { ...TRAFFIC_DEFAULTS, rps: 300 }, graph: {
    nodes: [
      { id: "users", label: "Users", type: "client", x: 0, y: 0, props: { region: "us-east" } },
      { id: "app", label: "Application", type: "app", x: 1, y: 0, props: { replicas: 2, capacity: 600, region: "eu-west" } },
      { id: "db", label: "Database", type: "db", x: 2, y: 0, props: { capacity: 2000, region: "us-east" } },
    ], edges: [{ id: "e1", from: "users", to: "app" }, { id: "e2", from: "app", to: "db" }],
  } };
  const baseline = calculate({ kind: "preview", snapshot });
  if (!baseline.preview) throw Error("Fixture invalid");
  const summary = { p95: baseline.preview.p95, errorRate: baseline.preview.errorRate, maxRho: baseline.preview.maxRho, nodes: baseline.preview.nodes };
  const designId = randomUUID(), runId = randomUUID();
  const binding = { domain: "stressforge-v1" as const, designId, runId, revision: 1, engineVersion: MODEL_VERSION, inputHash: baseline.fingerprint };
  const load = jest.fn(async (account: string) => {
    if (account !== owner) throw new AppException("FORBIDDEN", "Private design");
    return { binding: structuredClone(binding), snapshot: structuredClone(snapshot), summary: structuredClone(summary) };
  });
  const source: InvestigationSource = { load };
  const run = jest.fn<ReturnType<InvestigationExecutor["run"]>, Parameters<InvestigationExecutor["run"]>>(async (_owner, calculation) => calculate(calculation));
  const service = new InvestigationService(store, source, { run }, { enabled }, () => new Date(now));
  const request = { designId, runId, expectedRevision: 1, question: "Why is modeled latency high?", requestId: randomUUID() };
  async function planned(kinds = ["replicas", "capacity", "rps"]) {
    const created = await service.create(owner, request);
    const candidates = kinds.map(kind => created.packet.candidates.find(c => c.change.kind === kind)!);
    const proposal = { status: "proposed", reason: "NONE", hypotheses: candidates.map((c, i) => ({ id: "h" + i, statement: "A bounded model experiment", evidenceIds: ["fact_p95"], candidateId: c.id, expectedSignal: "uncertain" })) };
    const record = await service.savePlan(owner, created.id, { proposal });
    return { record, approval: { expectedPlanRevision: 1, planHash: record.plan!.hash, requestId: randomUUID(), candidateIds: candidates.map(c => c.id) }, proposal };
  }
  return { service, store, binding, load, run, request, planned, advance: (ms: number) => { now = new Date(+now + ms); }, source, now: () => new Date(now) };
}
const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };

describe("saved owner-bound investigations", () => {
  it("stays off without touching storage or the executor", async () => {
    const h = harness(false); await h.service.onApplicationBootstrap();
    await expect(h.service.create(owner, h.request)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(h.store.rows.size).toBe(0); expect(h.run).not.toHaveBeenCalled();
  });
  it("saves evidence and a frozen plan without executing or exposing private snapshots", async () => {
    const h = harness(), { record } = await h.planned();
    expect(record.status).toBe("planned"); expect(record.proposalOrigin).toBe("user_reviewed_not_model_generated");
    expect(record).not.toHaveProperty("baseline"); expect(record).not.toHaveProperty("summary"); expect(h.run).not.toHaveBeenCalled();
    const list = await h.service.list(owner); expect(list.data).toHaveLength(1); expect(list.data[0]).not.toHaveProperty("packet");
  });
  it("enforces owner isolation for every saved operation", async () => {
    const h = harness(), { record, approval, proposal } = await h.planned();
    for (const call of [() => h.service.get(stranger, record.id), () => h.service.savePlan(stranger, record.id, { proposal }),
      () => h.service.execute(stranger, record.id, approval), () => h.service.cancel(stranger, record.id)]) {
      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect((await h.service.list(stranger)).data).toEqual([]); expect(h.run).not.toHaveBeenCalled();
  });
  it("deduplicates concurrent create requests and rejects reused keys", async () => {
    const h = harness(); const records = await Promise.all([h.service.create(owner, h.request), h.service.create(owner, h.request)]);
    expect(records[0].id).toBe(records[1].id); expect(h.store.rows.size).toBe(1);
    await expect(h.service.create(owner, { ...h.request, question: "Different" })).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("retains failures and worse results and never creates fixed-workload deltas for traffic changes", async () => {
    const h = harness(), { record, approval } = await h.planned();
    h.run.mockImplementationOnce(async () => { throw new ExecutionError("WORKER_CRASH"); });
    h.run.mockImplementationOnce(async (_o, calculation) => {
      const result = calculate(calculation); result.preview!.p95 += 1000; return result;
    });
    const result = await h.service.execute(owner, record.id, approval);
    expect(result.status).toBe("partial"); expect(result.outcomes.map(o => o.state)).toEqual(["failed", "completed", "completed"]);
    expect(result.outcomes[1].deltas!.p95).toBeGreaterThan(0);
    expect(result.outcomes[2].comparison).toBe("changed_workload"); expect(result.outcomes[2].deltas).toBeNull();
    expect(h.run).toHaveBeenCalledTimes(3); expect(h.run.mock.calls.every(call => call[0] === owner)).toBe(true);
  });
  it("reopens a saved plan in a fresh service instance and executes only once", async () => {
    const h = harness(), { record, approval } = await h.planned(["replicas"]);
    const replacement = new InvestigationService(h.store, h.source, { run: h.run }, { enabled: true }, h.now);
    expect((await replacement.get(owner, record.id)).plan!.hash).toBe(record.plan!.hash);
    await replacement.execute(owner, record.id, approval);
    await h.service.execute(owner, record.id, approval);
    expect(h.run).toHaveBeenCalledTimes(1);
  });
  it("rejects a different receipt after consumption", async () => {
    const h = harness(), { record, approval } = await h.planned(["replicas"]);
    await h.service.execute(owner, record.id, approval);
    await expect(h.service.execute(owner, record.id, { ...approval, requestId: randomUUID() })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(h.run).toHaveBeenCalledTimes(1);
  });
  it("deduplicates concurrent execution across service instances", async () => {
    const h = harness(), { record, approval } = await h.planned(["replicas"]);
    const entered = deferred<void>(), release = deferred<void>();
    h.run.mockImplementation(async (_o, calculation) => { entered.resolve(); await release.promise; return calculate(calculation); });
    const first = h.service.execute(owner, record.id, approval); await entered.promise;
    const other = new InvestigationService(h.store, h.source, { run: h.run }, { enabled: true }, h.now);
    const replay = await other.execute(owner, record.id, approval); expect(replay.status).toBe("running");
    expect(h.run).toHaveBeenCalledTimes(1); release.resolve(); expect((await first).status).toBe("completed");
  });
  it("retains all selected rows on cancellation without dispatching later tests", async () => {
    const h = harness(), { record, approval } = await h.planned(); const entered = deferred<void>();
    h.run.mockImplementation(async (_o, _calculation, admission) => {
      entered.resolve(); return new Promise((_resolve, reject) => admission.signal.addEventListener("abort", () => reject(new ExecutionError("CANCELLED")), { once: true }));
    });
    const work = h.service.execute(owner, record.id, approval); await entered.promise;
    await h.service.cancel(owner, record.id); const result = await work;
    expect(result.status).toBe("cancelled"); expect(result.outcomes).toHaveLength(3);
    expect(result.outcomes.every(o => o.state === "cancelled")).toBe(true); expect(h.run).toHaveBeenCalledTimes(1);
    await h.service.execute(owner, record.id, approval); expect(h.run).toHaveBeenCalledTimes(1);
  });
  it("retains a completed result when cancellation races with its response", async () => {
    const h = harness(), { record, approval } = await h.planned(); const entered = deferred<void>(), release = deferred<void>();
    h.run.mockImplementation(async (_o, calculation) => { entered.resolve(); await release.promise; return calculate(calculation); });
    const work = h.service.execute(owner, record.id, approval); await entered.promise;
    await h.service.cancel(owner, record.id); release.resolve(); const result = await work;
    expect(result.status).toBe("cancelled"); expect(result.outcomes[0].state).toBe("completed");
    expect(result.outcomes[0].summary).not.toBeNull(); expect(result.outcomes.slice(1).every(o => o.state === "cancelled")).toBe(true);
  });
  it("stops at the overall deadline and keeps earlier observations", async () => {
    const h = harness(), { record, approval } = await h.planned();
    h.run.mockImplementationOnce(async (_o, calculation) => { h.advance(31000); return calculate(calculation); });
    const result = await h.service.execute(owner, record.id, approval);
    expect(result.status).toBe("interrupted"); expect(result.outcomes[0].state).toBe("completed");
    expect(result.outcomes[1]).toMatchObject({ state: "inconclusive", reason: "DEADLINE" }); expect(h.run).toHaveBeenCalledTimes(1);
  });
  it("refuses stale baselines before consuming approval", async () => {
    const h = harness(), { record, approval } = await h.planned(); h.binding.revision = 2;
    await expect(h.service.execute(owner, record.id, approval)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await h.service.get(owner, record.id)).approval).toBeNull(); expect(h.run).not.toHaveBeenCalled();
  });
  it("stops when the design changes between selected tests", async () => {
    const h = harness(), { record, approval } = await h.planned();
    h.run.mockImplementationOnce(async (_o, calculation) => { h.binding.revision = 2; return calculate(calculation); });
    const result = await h.service.execute(owner, record.id, approval);
    expect(result.status).toBe("interrupted"); expect(result.outcomes[0].state).toBe("completed");
    expect(result.outcomes[1].reason).toBe("STALE_BASELINE"); expect(h.run).toHaveBeenCalledTimes(1);
  });
  it.each(["CONFLICT", "UNAVAILABLE"] as const)("distinguishes a %s source failure between tests", async code => {
    const h = harness(), { record, approval } = await h.planned();
    h.run.mockImplementationOnce(async (_o, calculation) => {
      h.load.mockRejectedValueOnce(new AppException(code, "source detail must not leak")); return calculate(calculation);
    });
    const result = await h.service.execute(owner, record.id, approval);
    expect(result.status).toBe("interrupted"); expect(result.outcomes[0].state).toBe("completed");
    expect(result.outcomes[1].reason).toBe(code === "CONFLICT" ? "STALE_BASELINE" : "SOURCE_UNAVAILABLE");
    expect(JSON.stringify(result)).not.toContain("source detail must not leak"); expect(h.run).toHaveBeenCalledTimes(1);
  });
  it.each(["fingerprint", "engineVersion"])("rejects mismatched result %s", async field => {
    const h = harness(), { record, approval } = await h.planned(["replicas"]);
    h.run.mockImplementationOnce(async (_o, calculation) => ({ ...calculate(calculation), [field]: field === "fingerprint" ? "a".repeat(64) : "other-engine" }));
    const result = await h.service.execute(owner, record.id, approval);
    expect(result.status).toBe("partial"); expect(result.outcomes[0]).toMatchObject({ state: "failed", reason: "IDENTITY_MISMATCH", summary: null });
  });
  it("retains missing results as inconclusive rather than inventing success", async () => {
    const h = harness(), { record, approval } = await h.planned(["replicas"]);
    h.run.mockImplementationOnce(async (_o, calculation) => ({ ...calculate(calculation), preview: null }));
    const result = await h.service.execute(owner, record.id, approval);
    expect(result.outcomes[0]).toMatchObject({ state: "inconclusive", reason: "MISSING_RESULT", deltas: null });
  });
  it("redacts unexpected executor exception details and continues bounded remaining tests", async () => {
    const h = harness(), { record, approval } = await h.planned();
    h.run.mockRejectedValueOnce(new Error("sensitive raw error"));
    const result = await h.service.execute(owner, record.id, approval);
    expect(result.status).toBe("partial"); expect(JSON.stringify(result)).not.toContain("sensitive raw error"); expect(h.run).toHaveBeenCalledTimes(3);
  });
  it("enforces daily draft and execution budgets without losing idempotent replays", async () => {
    const h = harness();
    for (let i = 0; i < 10; i++) await h.service.create(owner, { ...h.request, requestId: randomUUID() });
    await expect(h.service.create(owner, h.request)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    const e = harness(); let last!: Awaited<ReturnType<typeof e.planned>>;
    for (let i = 0; i < 3; i++) { e.request.requestId = randomUUID(); last = await e.planned(["replicas"]); await e.service.execute(owner, last.record.id, last.approval); }
    await e.service.execute(owner, last.record.id, last.approval); expect(e.run).toHaveBeenCalledTimes(3);
    e.request.requestId = randomUUID(); const next = await e.planned(["replicas"]);
    await expect(e.service.execute(owner, next.record.id, next.approval)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect((await e.service.get(owner, next.record.id)).approval).toBeNull();
  });
  it("recovery never reruns a consumed record after a process interruption", async () => {
    const h = harness(), { record, approval } = await h.planned(["replicas"]);
    const row = h.store.rows.get(record.id)!; row.value.record.status = "running"; row.value.record.approval = approval;
    row.value.record.deadlineAt = h.now().toISOString();
    const candidate = record.packet.candidates[0];
    row.value.record.outcomes = [{ candidateId: candidate.id, snapshotHash: candidate.snapshotHash, comparison: candidate.comparison,
      state: "running", reason: "NONE", startedAt: h.now().toISOString(), completedAt: null, summary: null, deltas: null }];
    const replacement = new InvestigationService(h.store, h.source, { run: h.run }, { enabled: true }, h.now);
    await replacement.onApplicationBootstrap(); const result = await replacement.execute(owner, record.id, approval);
    expect(result.status).toBe("interrupted"); expect(result.outcomes[0]).toMatchObject({ state: "inconclusive", reason: "INTERRUPTED" });
    expect(h.run).not.toHaveBeenCalled(); await replacement.onModuleDestroy();
  });
  it("a cancelled draft cannot be executed and a frozen plan cannot be silently replaced", async () => {
    const h = harness(), { record, proposal } = await h.planned();
    expect((await h.service.savePlan(owner, record.id, { proposal })).plan!.hash).toBe(record.plan!.hash);
    proposal.hypotheses[0].statement = "Different";
    await expect(h.service.savePlan(owner, record.id, { proposal })).rejects.toMatchObject({ code: "CONFLICT" });
    await h.service.cancel(owner, record.id);
    await expect(h.service.execute(owner, record.id, { expectedPlanRevision: 1, planHash: record.plan!.hash, requestId: randomUUID(), candidateIds: [record.packet.candidates[0].id] })).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("does not consume a receipt when its HTTP signal is already aborted", async () => {
    const h = harness(), { record, approval } = await h.planned(); const abort = new AbortController(); abort.abort();
    await expect(h.service.execute(owner, record.id, approval, abort.signal)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect((await h.service.get(owner, record.id)).approval).toBeNull();
  });
  it("blocks a second investigation globally while a consumed investigation is still running", async () => {
    const h = harness(), first = await h.planned(["replicas"]); h.request.requestId = randomUUID(); const second = await h.planned(["replicas"]);
    const entered = deferred<void>(), release = deferred<void>();
    h.run.mockImplementation(async (_o, calculation) => { entered.resolve(); await release.promise; return calculate(calculation); });
    const pending = h.service.execute(owner, first.record.id, first.approval); await entered.promise;
    await expect(h.service.execute(owner, second.record.id, second.approval)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect((await h.service.get(owner, second.record.id)).approval).toBeNull(); release.resolve(); await pending;
  });
  it("handles terminal-write failures explicitly and recovers the consumed receipt without rerunning", async () => {
    const h = harness(), { record, approval } = await h.planned(["replicas"]);
    h.run.mockImplementationOnce(async (_o, calculation) => { h.store.failSave = true; return calculate(calculation); });
    await expect(h.service.execute(owner, record.id, approval)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    h.store.failSave = false; h.advance(31000);
    const recovered = await h.service.execute(owner, record.id, approval);
    expect(recovered.status).toBe("interrupted"); expect(recovered.outcomes[0].reason).toBe("INTERRUPTED");
    expect(h.run).toHaveBeenCalledTimes(1);
  });
  it("bounds retained storage independently of daily drafts", async () => {
    const h = harness(); const created = await h.service.create(owner, h.request), saved = h.store.rows.get(created.id)!;
    for (let i = 0; i < 99; i++) {
      const value = structuredClone(saved); value.value.record.id = randomUUID(); value.value.record.requestId = randomUUID();
      value.value.record.createdAt = "2026-12-16T12:00:00.000Z"; h.store.rows.set(value.value.record.id, value);
    }
    await expect(h.service.create(owner, { ...h.request, requestId: randomUUID() })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(h.store.rows.size).toBe(100);
  });
  it("rejects unknown references as validation errors and forged execution selection", async () => {
    const h = harness(); const record = await h.service.create(owner, h.request);
    await expect(h.service.savePlan(owner, record.id, { proposal: { status: "proposed", reason: "NONE", hypotheses: [{ id: "h", statement: "Maybe", evidenceIds: ["invented"], candidateId: "candidate_0", expectedSignal: "uncertain" }] } })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const { record: planned, approval } = await h.planned(["replicas"]);
    await expect(h.service.execute(owner, planned.id, { ...approval, candidateIds: ["candidate_1"] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" }); expect(h.run).not.toHaveBeenCalled();
  });
});
