import { createHash } from "node:crypto";
import { z } from "zod";
import { Snapshot, snapshotSchema, localId } from "@/common/contracts/phase2/graph.schema";
import { inputFingerprint } from "@/common/contracts/phase2/fingerprint";
import {
  INVESTIGATION_LIMITS, InvestigationBinding, InvestigationCandidate, InvestigationChange,
  InvestigationPacket, InvestigationProposal, investigationBindingSchema,
  investigationPacketSchema, investigationProposalSchema, investigationApprovalSchema,
} from "@/common/contracts/phase3/ai-investigation.schema";

const summarySchema = z.strictObject({
  p95: z.number().finite().nonnegative(), errorRate: z.number().finite().min(0).max(1),
  maxRho: z.number().finite().nonnegative(),
  nodes: z.array(z.strictObject({ id: localId, rho: z.number().finite().nonnegative() })).max(50),
});
type Summary = z.infer<typeof summarySchema>;
export type InvestigationPlan = Readonly<{
  revision: 1; hash: string; question: string; packet: InvestigationPacket; proposal: InvestigationProposal;
}>;
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const object = value as Record<string, unknown>;
  return "{" + Object.keys(object).sort().map(k => JSON.stringify(k) + ":" + canonical(object[k])).join(",") + "}";
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
function requireCondition(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(code);
}

/** Offline foundation. Caller must obtain a current, owned completed run via currentSimulationRun.
 * No provider, executor, database, quota or HTTP authorization is implemented here. */
export class InvestigationCore {
  readonly packet: InvestigationPacket;
  readonly #snapshots = new Map<string, Snapshot>();
  readonly #plans = new WeakSet<object>();

  constructor(bindingInput: InvestigationBinding, snapshotInput: Snapshot, summaryInput: Summary) {
    const binding = investigationBindingSchema.parse(bindingInput);
    const snapshot = snapshotSchema.parse(snapshotInput);
    const summary = summarySchema.parse(summaryInput);
    requireCondition(inputFingerprint(snapshot, binding.engineVersion) === binding.inputHash, "BASELINE_HASH_MISMATCH");
    const nodeIds = new Set(snapshot.graph.nodes.map(n => n.id));
    const metricIds = new Set(summary.nodes.map(n => n.id));
    requireCondition(metricIds.size === summary.nodes.length && metricIds.size === nodeIds.size
      && summary.nodes.every(n => nodeIds.has(n.id)), "METRIC_NODE_MISMATCH");
    const facts: InvestigationPacket["facts"] = [
      { id: "fact_p95", kind: "p95", nodeId: null, value: summary.p95, unit: "ms" },
      { id: "fact_errors", kind: "error_rate", nodeId: null, value: summary.errorRate, unit: "ratio" },
      { id: "fact_utilization", kind: "max_utilization", nodeId: null, value: summary.maxRho, unit: "ratio" },
      ...summary.nodes.map((n, i) => ({ id: "fact_node_" + i, kind: "node_utilization" as const, nodeId: n.id, value: n.rho, unit: "ratio" as const })),
    ];
    const candidates: InvestigationCandidate[] = [];
    const add = (change: InvestigationChange) => {
      if (change.from === change.to) return;
      const candidateSnapshot = structuredClone(snapshot);
      if (change.kind === "rps") candidateSnapshot.traffic.rps = change.to;
      else {
        const node = candidateSnapshot.graph.nodes.find(n => n.id === change.nodeId);
        requireCondition(node?.type === "app", "UNSUPPORTED_CHANGE");
        if (change.kind === "replicas") node.props.replicas = change.to;
        if (change.kind === "capacity") node.props.capacity = change.to;
        if (change.kind === "region") node.props.region = change.to;
      }
      const validated = snapshotSchema.parse(candidateSnapshot);
      const id = "candidate_" + candidates.length;
      candidates.push({ id, change, comparison: change.kind === "rps" ? "changed_workload" : "same_workload",
        snapshotHash: inputFingerprint(validated, binding.engineVersion) });
      this.#snapshots.set(id, freeze(validated));
    };
    // Reserve one slot for an explicitly separate traffic-sensitivity test. No default properties invented.
    const rho = new Map(summary.nodes.map(n => [n.id, n.rho]));
    const apps = snapshot.graph.nodes.filter(n => n.type === "app")
      .sort((a, b) => (rho.get(b.id)! - rho.get(a.id)!) || a.id.localeCompare(b.id, "en"));
    for (const node of apps) {
      const changes: InvestigationChange[] = [];
      const { replicas, capacity, region } = node.props;
      if (replicas !== undefined && replicas < 200) changes.push({ kind: "replicas", nodeId: node.id, from: replicas, to: Math.min(200, replicas * 2) });
      if (capacity !== undefined && capacity < 1e9) changes.push({ kind: "capacity", nodeId: node.id, from: capacity, to: Math.min(1e9, capacity * 2) });
      if (region !== undefined) for (const to of ["us-east", "eu-west", "ap-south"] as const) {
        if (region !== to) changes.push({ kind: "region", nodeId: node.id, from: region, to });
      }
      for (const change of changes) if (candidates.length < INVESTIGATION_LIMITS.candidates - 1) add(change);
    }
    if (snapshot.traffic.rps > 0) add({ kind: "rps", from: snapshot.traffic.rps, to: snapshot.traffic.rps / 2 });
    this.packet = freeze(investigationPacketSchema.parse({ format: "investigation-evidence-v1", binding, facts, candidates }));
    Object.freeze(this);
  }

  preparePlan(questionInput: string, proposalInput: unknown): InvestigationPlan {
    const question = z.string().trim().min(1).max(INVESTIGATION_LIMITS.questionChars).parse(questionInput);
    const proposal = investigationProposalSchema.parse(proposalInput);
    const factIds = new Set(this.packet.facts.map(f => f.id));
    const candidateIds = new Set(this.packet.candidates.map(c => c.id));
    const usedHypotheses = new Set<string>(), usedCandidates = new Set<string>();
    for (const h of proposal.hypotheses) {
      requireCondition(!usedHypotheses.has(h.id) && !usedCandidates.has(h.candidateId), "DUPLICATE_HYPOTHESIS_OR_TEST");
      requireCondition(candidateIds.has(h.candidateId), "UNKNOWN_CANDIDATE");
      requireCondition(new Set(h.evidenceIds).size === h.evidenceIds.length && h.evidenceIds.every(id => factIds.has(id)), "INVALID_EVIDENCE_REFERENCE");
      usedHypotheses.add(h.id); usedCandidates.add(h.candidateId);
    }
    const body = { revision: 1 as const, question, packet: this.packet, proposal };
    const hash = createHash("sha256").update(canonical(body)).digest("hex");
    const plan = freeze({ ...body, hash });
    this.#plans.add(plan);
    return plan;
  }

  /** Returns detached snapshots ONLY. Durable approval/idempotency and execution belong to a future owner-bound service. */
  approve(plan: InvestigationPlan, approvalInput: unknown, currentBindingInput: InvestigationBinding) {
    requireCondition(this.#plans.has(plan), "UNTRUSTED_PLAN");
    const approval = investigationApprovalSchema.parse(approvalInput);
    const currentBinding = investigationBindingSchema.parse(currentBindingInput);
    requireCondition(canonical(currentBinding) === canonical(this.packet.binding), "STALE_BASELINE");
    requireCondition(approval.expectedPlanRevision === plan.revision && approval.planHash === plan.hash, "STALE_PLAN");
    requireCondition(plan.proposal.status === "proposed", "NO_PROPOSED_TESTS");
    const proposed = new Set(plan.proposal.hypotheses.map(h => h.candidateId));
    return approval.candidateIds.map(id => {
      requireCondition(proposed.has(id), "UNAPPROVED_TEST");
      return { candidate: structuredClone(this.packet.candidates.find(c => c.id === id)!), snapshot: structuredClone(this.#snapshots.get(id)!) };
    });
  }
}
