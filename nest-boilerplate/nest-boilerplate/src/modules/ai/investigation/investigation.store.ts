import { Injectable } from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { AppException } from "@/common/errors";
import { InvestigationBinding } from "@/common/contracts/phase3/ai-investigation.schema";
import { InvestigationStored, investigationStoredSchema } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import { inputFingerprint } from "@/common/contracts/phase2/fingerprint";
import { SavedDesign } from "@/modules/designs/entities/design.entity";
import { SavedInvestigation } from "@/modules/ai/entities/investigation.entity";
export const INVESTIGATION_STORE = Symbol("INVESTIGATION_STORE");
export interface InvestigationTransaction {
  get(id: string): Promise<InvestigationStored>;
  byRequest(requestId: string): Promise<InvestigationStored | null>;
  list(): Promise<InvestigationStored[]>;
  counts(since: Date): Promise<{ total: number; drafts: number; executions: number; running: number }>;
  lockBaseline(binding: InvestigationBinding): Promise<void>;
  insert(value: InvestigationStored): Promise<void>;
  save(value: InvestigationStored): Promise<void>;
}
export interface InvestigationStore {
  transaction<T>(owner: string, work: (tx: InvestigationTransaction) => Promise<T>): Promise<T>;
  expire(now: Date): Promise<void>;
}
export function interruptStored(value: InvestigationStored, now: Date): InvestigationStored {
  const r = value.record;
  if (r.status !== "running" || !r.deadlineAt || Date.parse(r.deadlineAt) > now.getTime()) return value;
  r.status = "interrupted"; r.updatedAt = now.toISOString();
  for (const outcome of r.outcomes) if (outcome.state === "queued" || outcome.state === "running") {
    outcome.state = "inconclusive"; outcome.reason = "INTERRUPTED"; outcome.completedAt = now.toISOString();
  }
  return value;
}
@Injectable()
export class PostgresInvestigationStore implements InvestigationStore {
  constructor(private readonly db: DataSource) {}
  private async lock(m: EntityManager) {
    // Every mutation, quota check and terminal recovery uses this transaction-scoped lock.
    await m.query("SELECT pg_advisory_xact_lock(1797500000, 1)");
  }
  private entity(owner: string, value: InvestigationStored) {
    const payload = investigationStoredSchema.parse(value), r = payload.record;
    return { id: r.id, ownerId: owner, designId: r.designId, requestId: r.requestId, status: r.status,
      createdAt: new Date(r.createdAt), executionAt: r.approval ? new Date(r.deadlineAt!).getTime() - 30000 : null, payload };
  }
  async transaction<T>(owner: string, work: (tx: InvestigationTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async m => {
      await this.lock(m);
      const repo = m.getRepository(SavedInvestigation);
      const persist = async (value: InvestigationStored, insert: boolean) => {
        const raw = this.entity(owner, value);
        const entity = { ...raw, executionAt: raw.executionAt === null ? null : new Date(raw.executionAt) };
        if (insert) await repo.insert(entity);
        else {
          const result = await repo.update({ id: entity.id, ownerId: owner }, entity);
          if (result.affected !== 1) throw new AppException("NOT_FOUND", "Investigation not found");
        }
      };
      const tx: InvestigationTransaction = {
        get: async id => {
          const row = await repo.findOneBy({ id });
          if (!row) throw new AppException("NOT_FOUND", "Investigation not found");
          if (row.ownerId !== owner) throw new AppException("FORBIDDEN", "This investigation belongs to another account");
          return investigationStoredSchema.parse(row.payload);
        },
        byRequest: async requestId => {
          const row = await repo.findOneBy({ ownerId: owner, requestId });
          return row ? investigationStoredSchema.parse(row.payload) : null;
        },
        list: async () => (await repo.find({ where: { ownerId: owner }, order: { createdAt: "DESC", id: "DESC" }, take: 100 }))
          .map(row => investigationStoredSchema.parse(row.payload)),
        counts: async since => {
          const rows = await m.query("SELECT count(*) FILTER (WHERE owner_id=$1)::int AS total, count(*) FILTER (WHERE owner_id=$1 AND created_at >= $2)::int AS drafts, count(*) FILTER (WHERE owner_id=$1 AND execution_at >= $2)::int AS executions, count(*) FILTER (WHERE status='running')::int AS running FROM ai_investigations", [owner, since]);
          return rows[0];
        },
        lockBaseline: async binding => {
          const d = await m.findOne(SavedDesign, { where: { id: binding.designId }, lock: { mode: "pessimistic_write" } });
          if (!d) throw new AppException("NOT_FOUND", "Design not found");
          if (d.ownerId !== owner) throw new AppException("FORBIDDEN", "This design belongs to another account");
          if (d.revision !== binding.revision || inputFingerprint({ schemaVersion: d.schemaVersion, graph: d.graph, traffic: d.traffic }, binding.engineVersion) !== binding.inputHash)
            throw new AppException("CONFLICT", "The investigation baseline changed", { reason: "STALE_BASELINE" });
        },
        insert: value => persist(value, true), save: value => persist(value, false),
      };
      return work(tx);
    });
  }
  async expire(now: Date): Promise<void> {
    await this.db.transaction(async m => {
      await this.lock(m);
      const repo = m.getRepository(SavedInvestigation);
      for (const row of await repo.find({ where: { status: "running" }, take: 1 })) {
        const value = investigationStoredSchema.parse(row.payload);
        if (value.record.deadlineAt && Date.parse(value.record.deadlineAt) <= now.getTime()) {
          interruptStored(value, now);
          await repo.update({ id: row.id, status: "running" }, { status: value.record.status, payload: value });
        }
      }
    });
  }
}
