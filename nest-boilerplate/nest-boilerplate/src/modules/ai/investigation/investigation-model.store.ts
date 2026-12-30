import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { AppException } from "@/common/errors";
import { InvestigationModelRequestEntity } from "@/modules/ai/entities/investigation-model-request.entity";
import { SavedInvestigation } from "@/modules/ai/entities/investigation.entity";
import { SavedDesign } from "@/modules/designs/entities/design.entity";
import { inputFingerprint } from "@/common/contracts/phase2/fingerprint";
import { InvestigationStored, investigationStoredSchema } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import { InvestigationModelRequestRecord, investigationModelRequestSchema } from "@/common/contracts/phase3/investigation-model-request.schema";
import type { InvestigationBinding } from "@/common/contracts/phase3/ai-investigation.schema";
export const INVESTIGATION_MODEL_STORE = Symbol("INVESTIGATION_MODEL_STORE");
export interface ModelRequestTransaction {
 get(id: string): Promise<InvestigationModelRequestRecord>;
 latest(investigationId: string): Promise<InvestigationModelRequestRecord | null>;
 byRequest(id: string): Promise<InvestigationModelRequestRecord | null>;
 investigation(id: string): Promise<InvestigationStored>;
 lockBaseline(binding: InvestigationBinding): Promise<void>;
 stats(since: Date): Promise<{ total: number; daily: number; globalDaily: number; chargedTokens: number; running: number }>;
 insert(record: InvestigationModelRequestRecord): Promise<void>;
 save(record: InvestigationModelRequestRecord): Promise<void>;
 saveInvestigation(value: InvestigationStored): Promise<void>;
}
export interface ModelRequestStore { transaction<T>(owner: string, now: Date, work: (tx: ModelRequestTransaction) => Promise<T>): Promise<T> }
@Injectable()
export class PostgresModelRequestStore implements ModelRequestStore {
 constructor(private readonly db: DataSource) {}
 async transaction<T>(owner: string, now: Date, work: (tx: ModelRequestTransaction) => Promise<T>): Promise<T> {
  return this.db.transaction(async m => {
   // Same lock as the verified I1 store; admission, expiry, approval and quotas serialize together.
   await m.query("SELECT pg_advisory_xact_lock(1797500000, 1)");
   const repo = m.getRepository(InvestigationModelRequestEntity), investigations = m.getRepository(SavedInvestigation);
   for (const row of await repo.find({ where: { status: "running" }, take: 1 })) {
    const r = investigationModelRequestSchema.parse(row.payload);
    if (Date.parse(r.deadlineAt) <= now.getTime()) { r.status = "interrupted"; r.reason = "INTERRUPTED"; await repo.update({ id: row.id, status: "running" }, { status: r.status, payload: r }); }
   }
   const owned = <R extends { ownerId: string }>(r: R | null) => { if (!r) throw new AppException("NOT_FOUND", "Investigation request not found"); if (r.ownerId !== owner) throw new AppException("FORBIDDEN", "This investigation belongs to another account"); return r; };
   const persist = async (input: InvestigationModelRequestRecord, insert: boolean) => {
    const r = investigationModelRequestSchema.parse(input), entity = { id: r.id, ownerId: owner, investigationId: r.investigationId, requestId: r.requestId, status: r.status, createdAt: new Date(r.createdAt), deadlineAt: new Date(r.deadlineAt), payload: r };
    if (insert) await repo.insert(entity); else { const result = await repo.update({ id: r.id, ownerId: owner }, { status: r.status, payload: r }); if (result.affected !== 1) throw new AppException("NOT_FOUND", "Investigation request not found"); }
   };
   return work({
    get: async id => investigationModelRequestSchema.parse(owned(await repo.findOneBy({ id })).payload),
    latest: async investigationId => { const row = await repo.findOne({ where: { ownerId: owner, investigationId }, order: { createdAt: "DESC", id: "DESC" } }); return row ? investigationModelRequestSchema.parse(row.payload) : null; },
    byRequest: async requestId => { const r = await repo.findOneBy({ ownerId: owner, requestId }); return r ? investigationModelRequestSchema.parse(r.payload) : null; },
    investigation: async id => investigationStoredSchema.parse(owned(await investigations.findOneBy({ id })).payload),
    lockBaseline: async b => {
     const d = owned(await m.findOne(SavedDesign, { where: { id: b.designId }, lock: { mode: "pessimistic_write" } }));
     if (d.revision !== b.revision || inputFingerprint({ schemaVersion: d.schemaVersion, graph: d.graph, traffic: d.traffic }, b.engineVersion) !== b.inputHash) throw new AppException("CONFLICT", "The investigation baseline changed", { reason: "STALE_BASELINE" });
    },
    stats: async since => {
     const [r] = await m.query("SELECT count(*) FILTER (WHERE owner_id=$1)::int AS total, count(*) FILTER (WHERE owner_id=$1 AND created_at >= $2)::int AS daily, coalesce((SELECT requests FROM ai_investigation_model_daily_usage WHERE day=($2::timestamptz AT TIME ZONE 'UTC')::date),0)::float8 AS \"globalDaily\", coalesce(sum(greatest((payload->>'reservedTokens')::bigint,coalesce((payload->'usage'->>'totalTokens')::bigint,0))) FILTER (WHERE owner_id=$1 AND created_at >= $2),0)::float8 AS \"chargedTokens\", count(*) FILTER (WHERE status='running')::int AS running FROM ai_investigation_model_requests", [owner, since]); return r;
    },
    insert: r => persist(r, true), save: r => persist(r, false),
    saveInvestigation: async input => { const value = investigationStoredSchema.parse(input); const result = await investigations.update({ id: value.record.id, ownerId: owner }, { status: value.record.status, payload: value }); if (result.affected !== 1) throw new AppException("NOT_FOUND", "Investigation not found"); },
   });
  });
 }
}
