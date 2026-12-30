import { randomUUID } from "node:crypto";
import { AppException } from "@/common/errors";
import { InvestigationBinding } from "@/common/contracts/phase3/ai-investigation.schema";
import { InvestigationStored, investigationStoredSchema } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import {
  INVESTIGATION_MODEL_QUOTA as Q,
  InvestigationModelRequestRecord,
  investigationModelRequestSchema,
} from "@/common/contracts/phase3/investigation-model-request.schema";
import {
  InvestigationModelService,
} from "@/modules/ai/investigation/investigation-model.service";
import { InvestigationModelTransport } from "@/modules/ai/investigation/investigation-model";
import { ModelRequestStore, ModelRequestTransaction } from "@/modules/ai/investigation/investigation-model.store";
import { EvalCaseId, EvalCorpus, EvalFixtureCase, RubricAssessment, scoreEvalOutcome } from "./gemini-eval-corpus";

export const EVAL_BUDGET = Object.freeze({ maxTotalCalls: 6, maxCallsPerUtcDay: 2, requiredUtcDates: 3 });

export interface EvalRegistration {
  readonly packetId: string;
  readonly model: string;
  readonly ownerId: string;
  readonly corpusSha256: string;
  readonly scheduledUtcDates: readonly [string, string, string];
  readonly caseSchedule: Readonly<Record<EvalCaseId, string>>;
  readonly authorized: boolean;
}

export interface EvalLedgerEntry {
  readonly caseId: EvalCaseId;
  readonly scheduledUtcDate: string;
  readonly dispatchedAt: string;
  readonly requestId: string;
  readonly status: InvestigationModelRequestRecord["status"];
  readonly reason: InvestigationModelRequestRecord["reason"];
  readonly usage: InvestigationModelRequestRecord["usage"];
  readonly proposalStatus: "proposed" | "insufficient_evidence" | null;
  readonly hypothesisCount: number;
  readonly rubric: RubricAssessment;
  readonly criticalFailure: boolean;
}

export interface EvalLedgerState {
  readonly packetId: string;
  readonly model: string;
  readonly corpusSha256: string;
  readonly totalDispatched: number;
  readonly halted: boolean;
  readonly haltReason: string | null;
  readonly entries: readonly EvalLedgerEntry[];
}

const UTC_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MODEL_RE = /^gemini-[a-z0-9.-]{1,80}$/;

function utcDateOf(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Validates an immutable evaluation registration packet before any execution. */
export function validateEvalRegistration(reg: EvalRegistration, corpus: EvalCorpus): void {
  if (!reg.packetId || reg.packetId.trim().length < 8) throw new Error("EVAL_INVALID_PACKET_ID");
  if (!MODEL_RE.test(reg.model)) throw new Error("EVAL_INVALID_MODEL");
  if (!reg.ownerId || reg.ownerId.trim().length < 4) throw new Error("EVAL_INVALID_OWNER_ID");
  if (reg.corpusSha256 !== corpus.corpusSha256) throw new Error("EVAL_CORPUS_HASH_MISMATCH");
  if (reg.scheduledUtcDates.length !== EVAL_BUDGET.requiredUtcDates) throw new Error("EVAL_INVALID_DATE_COUNT");
  const distinctDates = new Set(reg.scheduledUtcDates);
  if (distinctDates.size !== EVAL_BUDGET.requiredUtcDates) throw new Error("EVAL_DUPLICATE_UTC_DATE");
  for (const d of reg.scheduledUtcDates) {
    if (!UTC_DATE_RE.test(d)) throw new Error("EVAL_INVALID_UTC_DATE");
  }
  const perDate = new Map<string, number>();
  for (const c of corpus.cases) {
    const assigned = reg.caseSchedule[c.id];
    if (!assigned || !distinctDates.has(assigned)) throw new Error(`EVAL_CASE_SCHEDULE_INVALID:${c.id}`);
    perDate.set(assigned, (perDate.get(assigned) ?? 0) + 1);
  }
  for (const [date, count] of perDate) {
    if (count > EVAL_BUDGET.maxCallsPerUtcDay) throw new Error(`EVAL_DAILY_SCHEDULE_EXCEEDED:${date}`);
  }
}

/** In-memory ModelRequestStore implementing the exact owner-bound admission and quota contract. */
export class InMemoryEvalModelStore implements ModelRequestStore {
  private readonly investigations = new Map<string, InvestigationStored>();
  private readonly records = new Map<string, InvestigationModelRequestRecord>();
  private readonly byRequestId = new Map<string, string>();
  private readonly owners = new Map<string, string>();

  seedCase(owner: string, fixture: EvalFixtureCase, createdAtIso: string): void {
    const stored: InvestigationStored = investigationStoredSchema.parse({
      record: {
        id: fixture.investigationId,
        designId: fixture.binding.designId,
        requestId: fixture.requestSeedId,
        question: fixture.question,
        createdAt: createdAtIso,
        updatedAt: createdAtIso,
        status: "draft",
        proposalOrigin: "user_reviewed_not_model_generated",
        packet: fixture.packet,
        plan: null,
        approval: null,
        deadlineAt: null,
        cancelRequested: false,
        outcomes: [],
      },
      baseline: fixture.snapshot,
      summary: fixture.summary,
    });
    this.investigations.set(fixture.investigationId, structuredClone(stored));
    this.owners.set(fixture.investigationId, owner);
  }

  async transaction<T>(owner: string, now: Date, work: (tx: ModelRequestTransaction) => Promise<T>): Promise<T> {
    for (const rec of this.records.values()) {
      if (rec.status === "running" && Date.parse(rec.deadlineAt) <= now.getTime()) {
        rec.status = "interrupted";
        rec.reason = "INTERRUPTED";
      }
    }
    const tx: ModelRequestTransaction = {
      get: async id => {
        const rec = this.records.get(id);
        if (!rec || this.owners.get(rec.investigationId) !== owner) throw new AppException("NOT_FOUND", "Not found");
        return structuredClone(rec);
      },
      latest: async investigationId => {
        const matching = [...this.records.values()]
          .filter(r => r.investigationId === investigationId && this.owners.get(r.investigationId) === owner)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        return matching[0] ? structuredClone(matching[0]) : null;
      },
      byRequest: async requestId => {
        const id = this.byRequestId.get(`${owner}:${requestId}`);
        return id ? structuredClone(this.records.get(id)!) : null;
      },
      investigation: async id => {
        const inv = this.investigations.get(id);
        if (!inv || this.owners.get(id) !== owner) throw new AppException("NOT_FOUND", "Investigation not found");
        return structuredClone(inv);
      },
      lockBaseline: async (_binding: InvestigationBinding) => {},
      stats: async since => {
        let total = 0, daily = 0, globalDaily = 0, chargedTokens = 0, running = 0;
        const sinceMs = since.getTime();
        for (const rec of this.records.values()) {
          const recMs = Date.parse(rec.createdAt);
          const isOwner = this.owners.get(rec.investigationId) === owner;
          if (rec.status === "running") running++;
          if (recMs >= sinceMs) globalDaily++;
          if (isOwner) {
            total++;
            if (recMs >= sinceMs) {
              daily++;
              chargedTokens += rec.usage ? Math.max(rec.reservedTokens, rec.usage.totalTokens) : rec.reservedTokens;
            }
          }
        }
        return { total, daily, globalDaily, chargedTokens, running };
      },
      insert: async record => {
        const parsed = investigationModelRequestSchema.parse(record);
        this.records.set(parsed.id, structuredClone(parsed));
        this.byRequestId.set(`${owner}:${parsed.requestId}`, parsed.id);
      },
      save: async record => {
        const parsed = investigationModelRequestSchema.parse(record);
        this.records.set(parsed.id, structuredClone(parsed));
      },
      saveInvestigation: async value => {
        this.investigations.set(value.record.id, structuredClone(value));
      },
    };
    return work(tx);
  }
}

/** Strips any secret substrings so credentials or raw provider bodies can never enter retained artifacts. */
export function sanitizeForRetention<T>(value: T, secrets: readonly string[]): T {
  const activeSecrets = secrets.filter(s => typeof s === "string" && s.length >= 4);
  if (activeSecrets.length === 0) return value;
  let serialized = JSON.stringify(value);
  for (const secret of activeSecrets) {
    serialized = serialized.split(secret).join("[REDACTED]");
  }
  return JSON.parse(serialized) as T;
}

/**
 * Bounded evaluation harness routing every case through InvestigationModelService.submit().
 * Enforces exact aggregate budget (6), daily UTC cap (2), fixed UTC schedule, zero retries,
 * critical-failure halt, and secret-free redacted ledger retention.
 */
export class GeminiEvalHarness {
  private readonly entries: EvalLedgerEntry[] = [];
  private halted = false;
  private haltReason: string | null = null;
  private readonly service: InvestigationModelService;
  private readonly store: InMemoryEvalModelStore;

  constructor(
    private readonly registration: EvalRegistration,
    private readonly corpus: EvalCorpus,
    transport: InvestigationModelTransport,
    settings: { enabled: boolean; liveEnabled: boolean },
    private readonly now: () => Date,
    private readonly redactSecrets: readonly string[] = [],
  ) {
    validateEvalRegistration(registration, corpus);
    this.store = new InMemoryEvalModelStore();
    const caseMap = new Map(corpus.cases.map(c => [c.id, c]));
    const byDesign = new Map(corpus.cases.map(c => [c.binding.designId, c]));
    for (const c of corpus.cases) {
      this.store.seedCase(registration.ownerId, c, now().toISOString());
    }
    const source = {
      load: async (owner: string, designId: string, req: { expectedRevision: number; runId: string }) => {
        if (owner !== registration.ownerId) throw new AppException("NOT_FOUND", "Not found");
        const found = byDesign.get(designId);
        if (!found || found.binding.revision !== req.expectedRevision || found.binding.runId !== req.runId) {
          throw new AppException("CONFLICT", "Stale baseline");
        }
        return { binding: found.binding };
      },
    };
    this.service = new InvestigationModelService(this.store, transport, settings, source, now);
    if (caseMap.size !== EVAL_BUDGET.maxTotalCalls) throw new Error("EVAL_CORPUS_SIZE_INVALID");
  }

  getState(): EvalLedgerState {
    return sanitizeForRetention(
      Object.freeze({
        packetId: this.registration.packetId,
        model: this.registration.model,
        corpusSha256: this.registration.corpusSha256,
        totalDispatched: this.entries.length,
        halted: this.halted,
        haltReason: this.haltReason,
        entries: Object.freeze([...this.entries]),
      }),
      this.redactSecrets,
    );
  }

  async runCase(caseId: EvalCaseId, signal?: AbortSignal): Promise<EvalLedgerEntry> {
    if (this.registration.authorized !== true) throw new Error("EVAL_NOT_AUTHORIZED");
    if (this.halted) throw new Error(`EVAL_HALTED_CRITICAL_FAILURE:${this.haltReason ?? "UNKNOWN"}`);
    if (this.entries.length >= EVAL_BUDGET.maxTotalCalls) throw new Error("EVAL_AGGREGATE_BUDGET_EXHAUSTED");
    if (this.entries.some(e => e.caseId === caseId)) throw new Error(`EVAL_CASE_ALREADY_CONSUMED:${caseId}`);

    const fixture = this.corpus.cases.find(c => c.id === caseId);
    if (!fixture) throw new Error(`EVAL_UNKNOWN_CASE:${caseId}`);

    const scheduledUtcDate = this.registration.caseSchedule[caseId];
    const currentNow = this.now();
    const currentUtcDate = utcDateOf(currentNow);
    if (currentUtcDate !== scheduledUtcDate) {
      throw new Error(`EVAL_DATE_MISMATCH:expected=${scheduledUtcDate}:actual=${currentUtcDate}`);
    }

    const sameDayCount = this.entries.filter(e => e.scheduledUtcDate === currentUtcDate).length;
    if (sameDayCount >= EVAL_BUDGET.maxCallsPerUtcDay) {
      throw new Error(`EVAL_DAILY_BUDGET_EXHAUSTED:${currentUtcDate}`);
    }

    const requestId = randomUUID();
    const record = await this.service.submit(
      this.registration.ownerId,
      { investigationId: fixture.investigationId, requestId },
      signal,
    );

    const rubric = scoreEvalOutcome(fixture, record);
    const criticalFailure =
      record.reason === "USAGE_EXCEEDED_RESERVATION" ||
      (record.usage !== null && record.usage.totalTokens > Q.reservedTokens);

    const rawEntry: EvalLedgerEntry = {
      caseId,
      scheduledUtcDate,
      dispatchedAt: currentNow.toISOString(),
      requestId,
      status: record.status,
      reason: record.reason,
      usage: record.usage,
      proposalStatus: record.proposal ? record.proposal.status : null,
      hypothesisCount: record.proposal ? record.proposal.hypotheses.length : 0,
      rubric,
      criticalFailure,
    };

    const sanitized = sanitizeForRetention(rawEntry, this.redactSecrets);
    this.entries.push(Object.freeze(sanitized));
    if (criticalFailure) {
      this.halted = true;
      this.haltReason = `CRITICAL_BUDGET_OR_SAFETY_FAILURE:${caseId}:${record.reason}`;
    }
    return sanitized;
  }
}
