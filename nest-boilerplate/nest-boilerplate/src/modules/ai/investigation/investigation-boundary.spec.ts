jest.mock("@/config", () => ({ appConfig: { env: {} } }));
import "reflect-metadata";
import { CurrentInvestigationSource } from "./investigation.source";
import { PostgresInvestigationStore } from "./investigation.store";
import { InvestigationController } from "./investigation.controller";
import { AiInvestigations1797500000000 } from "@/database/migrations/1797500000000-AiInvestigations";
import { Snapshot, MODEL_VERSION, TRAFFIC_DEFAULTS } from "@/common/contracts/phase2/graph.schema";
import { inputFingerprint } from "@/common/contracts/phase2/fingerprint";
import { phase3OpenApi } from "@/common/contracts/phase3/openapi";
import { investigationPlanRequestSchema, investigationExecuteSchema, investigationCreateSchema } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import { AppException } from "@/common/errors";

const owner = "00000000-0000-4000-8000-000000000001", id = "00000000-0000-4000-8000-000000000002";
const snapshot: Snapshot = { schemaVersion: 1, traffic: { ...TRAFFIC_DEFAULTS }, graph: { nodes: [{ id: "app", type: "app", label: "Application", x: 0, y: 0, props: {} }], edges: [] } };
const design = { id, ownerId: owner, revision: 1, ...snapshot };
const binding = { domain: "stressforge-v1" as const, designId: id, runId: id, revision: 1, engineVersion: MODEL_VERSION, inputHash: inputFingerprint(snapshot) };
function sourceHarness() {
  const owned = jest.fn(async (account: string) => { if (account !== owner) throw new AppException("FORBIDDEN", "Private"); return design; });
  const revision = jest.fn((d, expected) => { if (d.revision !== expected) throw new AppException("CONFLICT", "Stale"); });
  const run = { id, kind: "simulation", status: "completed", engineVersion: MODEL_VERSION as string, fingerprint: binding.inputHash, designRevision: 1,
    result: { kind: "simulation", summary: { p95: 1, errorRate: 0, maxRho: 0, nodes: [] } } };
  const get = jest.fn(async () => run);
  return { source: new CurrentInvestigationSource({ owned, revision } as never, { get } as never), owned, get, run };
}
describe("Investigation boundaries and source-only database contract", () => {
  it("reuses owner/current revision/run-kind/fingerprint guards before evidence construction", async () => {
    const h = sourceHarness();
    expect((await h.source.load(owner, id, { expectedRevision: 1, runId: id })).binding).toEqual(binding);
    await expect(h.source.load("stranger", id, { expectedRevision: 1, runId: id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(h.source.load(owner, id, { expectedRevision: 2, runId: id })).rejects.toMatchObject({ code: "CONFLICT" });
    h.run.fingerprint = "a".repeat(64);
    await expect(h.source.load(owner, id, { expectedRevision: 1, runId: id })).rejects.toMatchObject({ details: { reason: "RUN_NOT_CURRENT" } });
  });
  it("rejects incomplete runs and historical engines instead of reinterpreting them", async () => {
    const h = sourceHarness(); h.run.status = "pending";
    await expect(h.source.load(owner, id, { expectedRevision: 1, runId: id })).rejects.toMatchObject({ details: { reason: "RUN_NOT_USABLE" } });
    h.run.status = "completed"; h.run.engineVersion = "historical"; h.run.fingerprint = inputFingerprint(snapshot, "historical");
    await expect(h.source.load(owner, id, { expectedRevision: 1, runId: id })).rejects.toMatchObject({ details: { reason: "ENGINE_VERSION" } });
  });
  it("serializes database transactions and locks the current owned design", async () => {
    const query = jest.fn(async (_sql: string, _params?: unknown[]) => [{ total: 0, drafts: 0, executions: 0, running: 0 }]);
    const findOne = jest.fn(async () => design);
    const manager = { query, findOne, getRepository: () => ({}) };
    const db = { transaction: async (work: (m: unknown) => unknown) => work(manager) };
    const store = new PostgresInvestigationStore(db as never);
    await store.transaction(owner, async tx => { await tx.lockBaseline(binding); expect(await tx.counts(new Date(0))).toMatchObject({ executions: 0 }); });
    expect(query.mock.calls[0][0]).toContain("pg_advisory_xact_lock");
    expect(findOne).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ lock: { mode: "pessimistic_write" } }));
    expect(query.mock.calls.some(call => String(call[0]).includes("SET LOCAL"))).toBe(false);
    findOne.mockResolvedValueOnce({ ...design, ownerId: "another" });
    await expect(store.transaction(owner, tx => tx.lockBaseline(binding))).rejects.toMatchObject({ code: "FORBIDDEN" });
    findOne.mockResolvedValueOnce({ ...design, revision: 2 });
    await expect(store.transaction(owner, tx => tx.lockBaseline(binding))).rejects.toMatchObject({ details: { reason: "STALE_BASELINE" } });
  });
  it("checks stored ownership before parsing or exposing the private payload", async () => {
    const repo = { findOneBy: jest.fn(async () => ({ ownerId: "another", payload: { private: "not-returned" } })) };
    const manager = { query: jest.fn(async () => []), getRepository: () => repo };
    const store = new PostgresInvestigationStore({ transaction: async (work: (m: unknown) => unknown) => work(manager) } as never);
    await expect(store.transaction(owner, tx => tx.get(id))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(repo.findOneBy).toHaveBeenCalledWith({ id });
  });
  it("declares durable unique receipts, one-running exclusion, cascade removal and payload bounds", async () => {
    const query = jest.fn(async (_sql: string) => undefined); await new AiInvestigations1797500000000().up({ query } as never);
    const ddl = query.mock.calls.map(call => call[0]).join("\n");
    expect(ddl).toContain("UNIQUE(owner_id,request_id)"); expect(ddl).toContain("WHERE status='running'");
    expect(ddl).toContain("CHECK(octet_length(payload::text)<=524288)"); expect(ddl).toContain("ON DELETE CASCADE");
  });
  it("publishes all six authenticated operations and strict request schemas", () => {
    const paths = phase3OpenApi().paths;
    const operations = [paths["/v1/ai/investigations"].get, paths["/v1/ai/investigations"].post,
      paths["/v1/ai/investigations/{id}"].get, paths["/v1/ai/investigations/{id}/plan"].post,
      paths["/v1/ai/investigations/{id}/execute"].post, paths["/v1/ai/investigations/{id}/cancel"].post];
    expect(operations).toHaveLength(6); expect(operations.every(o => JSON.stringify(o.security) === JSON.stringify([{ bearer: [] }]))).toBe(true);
    expect(investigationCreateSchema.safeParse({ designId: id, runId: id, expectedRevision: 1, requestId: id, question: "Why?", ownerId: "forged" }).success).toBe(false);
    expect(investigationPlanRequestSchema.safeParse({ proposal: {}, snapshot }).success).toBe(false);
    expect(investigationExecuteSchema.safeParse({ expectedPlanRevision: 1, planHash: "a".repeat(64), requestId: id, candidateIds: ["candidate_0"], graph: snapshot.graph }).success).toBe(false);
  });
  it("takes ownership exclusively from the authenticated user on controller operations", async () => {
    const service = Object.fromEntries(["create", "list", "get", "savePlan", "execute", "cancel"].map(name => [name, jest.fn(async (..._args: unknown[]) => ({}))]));
    const controller = new InvestigationController(service as never), user = { id: owner } as never;
    await controller.create(user, {} as never); await controller.list(user); await controller.get(user, id);
    await controller.plan(user, id, {} as never); await controller.cancel(user, id);
    for (const name of ["create", "list", "get", "savePlan", "cancel"]) expect(service[name].mock.calls[0][0]).toBe(owner);
    expect(Reflect.getMetadata("isPublic", InvestigationController)).not.toBe(true);
  });
});
