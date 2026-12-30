import { InvestigationCore } from "./investigation-core";
import { Snapshot, TRAFFIC_DEFAULTS } from "@/common/contracts/phase2/graph.schema";
import { inputFingerprint } from "@/common/contracts/phase2/fingerprint";
import { InvestigationBinding, investigationCandidateSchema, investigationStartSchema } from "@/common/contracts/phase3/ai-investigation.schema";

const snapshot = (): Snapshot => ({ schemaVersion: 1, traffic: { ...TRAFFIC_DEFAULTS }, graph: {
  nodes: [
    { id: "client", label: "Users", type: "client", x: 0, y: 0, props: { region: "us-east" } },
    { id: "app", label: "Application", type: "app", x: 100, y: 0, props: { replicas: 2, capacity: 600, region: "eu-west" } },
  ], edges: [{ id: "edge", from: "client", to: "app" }],
} });
const summary = () => ({ p95: 450, errorRate: 0.02, maxRho: 0.9, nodes: [{ id: "client", rho: 0 }, { id: "app", rho: 0.9 }] });
const binding = (s = snapshot()): InvestigationBinding => ({ domain: "stressforge-v1", designId: "00000000-0000-4000-8000-000000000001",
  runId: "00000000-0000-4000-8000-000000000002", revision: 1, engineVersion: "reference-port-v1", inputHash: inputFingerprint(s) });
const core = () => new InvestigationCore(binding(), snapshot(), summary());
const proposal = () => ({ status: "proposed", reason: "NONE", hypotheses: [{ id: "h1", statement: "Additional application replicas may reduce queueing.",
  evidenceIds: ["fact_p95", "fact_node_1"], candidateId: "candidate_0", expectedSignal: "latency_decreases" }] });
const requestId = "00000000-0000-4000-8000-000000000003";
function prepared() {
  const c = core(), p = c.preparePlan("Why is latency high?", proposal());
  return { c, p, approval: { expectedPlanRevision: 1, planHash: p.hash, requestId, candidateIds: ["candidate_0"] } };
}

describe("AI Investigation offline foundation", () => {
  it("builds bounded numerical facts and one-variable candidates without changing its input", () => {
    const s = snapshot(), original = structuredClone(s), c = new InvestigationCore(binding(s), s, summary());
    expect(s).toEqual(original);
    expect(c.packet.facts).toHaveLength(5);
    expect(c.packet.candidates).toHaveLength(5);
    for (const candidate of c.packet.candidates) {
      const p = c.preparePlan("Test", { ...proposal(), hypotheses: [{ ...proposal().hypotheses[0], candidateId: candidate.id }] });
      const [selection] = c.approve(p, { expectedPlanRevision: 1, planHash: p.hash, requestId, candidateIds: [candidate.id] }, binding());
      expect(inputFingerprint(selection.snapshot)).toBe(candidate.snapshotHash);
      const changed = structuredClone(original);
      if (candidate.change.kind === "rps") changed.traffic.rps = candidate.change.to;
      else Object.assign(changed.graph.nodes[1].props, { [candidate.change.kind]: candidate.change.to });
      expect(selection.snapshot).toEqual(changed);
      expect(candidate.comparison).toBe(candidate.change.kind === "rps" ? "changed_workload" : "same_workload");
    }
  });
  it("caps larger catalogues at twelve and reserves traffic sensitivity", () => {
    const s = snapshot();
    for (let i = 0; i < 5; i++) s.graph.nodes.push({ ...structuredClone(s.graph.nodes[1]), id: "app" + i });
    const metrics = summary();
    for (let i = 0; i < 5; i++) metrics.nodes.push({ id: "app" + i, rho: 0.5 });
    const c = new InvestigationCore(binding(s), s, metrics);
    expect(c.packet.candidates).toHaveLength(12);
    expect(c.packet.candidates.at(-1)!.change.kind).toBe("rps");
    expect(c.packet.candidates[0].change.kind === "replicas" && c.packet.candidates[0].change.nodeId).toBe("app");
  });
  it("does not invent omitted properties", () => {
    const s = snapshot(); s.graph.nodes[1].props = {};
    expect(new InvestigationCore(binding(s), s, summary()).packet.candidates.map(c => c.change.kind)).toEqual(["rps"]);
  });
  it("does not generate no-op changes at bounds or zero traffic", () => {
    const s = snapshot(); s.traffic.rps = 0; s.graph.nodes[1].props = { replicas: 200, capacity: 1e9 };
    expect(new InvestigationCore(binding(s), s, summary()).packet.candidates).toEqual([]);
  });
  it("rejects changed input hashes", () => {
    const s = snapshot(); s.traffic.rps++;
    expect(() => new InvestigationCore(binding(), s, summary())).toThrow("BASELINE_HASH_MISMATCH");
  });
  it.each(["missing", "duplicate", "unknown"])("rejects %s metric references", kind => {
    const metrics = summary();
    if (kind === "missing") metrics.nodes.pop();
    if (kind === "duplicate") metrics.nodes[1].id = "client";
    if (kind === "unknown") metrics.nodes[1].id = "alien";
    expect(() => new InvestigationCore(binding(), snapshot(), metrics)).toThrow("METRIC_NODE_MISMATCH");
  });
  it("rejects invalid numerical facts", () => {
    expect(() => new InvestigationCore(binding(), snapshot(), { ...summary(), p95: NaN })).toThrow();
    expect(() => new InvestigationCore(binding(), snapshot(), { ...summary(), errorRate: 2 })).toThrow();
  });
  it("rejects unknown candidates and evidence", () => {
    const c = core(), p = proposal(); p.hypotheses[0].candidateId = "unknown";
    expect(() => c.preparePlan("Why?", p)).toThrow("UNKNOWN_CANDIDATE");
    p.hypotheses[0].candidateId = "candidate_0"; p.hypotheses[0].evidenceIds = ["invented"];
    expect(() => c.preparePlan("Why?", p)).toThrow("INVALID_EVIDENCE_REFERENCE");
  });
  it("rejects repeated facts, hypotheses and duplicate tests", () => {
    const c = core(), p = proposal(); p.hypotheses[0].evidenceIds = ["fact_p95", "fact_p95"];
    expect(() => c.preparePlan("Why?", p)).toThrow("INVALID_EVIDENCE_REFERENCE");
    p.hypotheses[0].evidenceIds = ["fact_p95"]; p.hypotheses.push({ ...p.hypotheses[0] });
    expect(() => c.preparePlan("Why?", p)).toThrow("DUPLICATE_HYPOTHESIS_OR_TEST");
    p.hypotheses[1].id = "h2";
    expect(() => c.preparePlan("Why?", p)).toThrow("DUPLICATE_HYPOTHESIS_OR_TEST");
  });
  it("rejects model-supplied metrics, graphs or extra execution fields", () => {
    expect(() => core().preparePlan("Why?", { ...proposal(), graph: snapshot().graph })).toThrow();
    const p = proposal(); Object.assign(p.hypotheses[0], { p95: 1 });
    expect(() => core().preparePlan("Why?", p)).toThrow();
  });
  it("binds the question and full proposal in deterministic plan hashes", () => {
    expect(prepared().p.hash).toBe(prepared().p.hash);
    const c = core(); expect(c.preparePlan("Different question", proposal()).hash).not.toBe(prepared().p.hash);
    const p = proposal(); p.hypotheses[0].expectedSignal = "uncertain";
    expect(c.preparePlan("Why is latency high?", p).hash).not.toBe(prepared().p.hash);
  });
  it("does not trust copied or cross-instance plans", () => {
    const { c, p, approval } = prepared();
    expect(() => c.approve(structuredClone(p), approval, binding())).toThrow("UNTRUSTED_PLAN");
    expect(() => core().approve(p, approval, binding())).toThrow("UNTRUSTED_PLAN");
  });
  it("rejects stale approval hashes and revisions", () => {
    const { c, p, approval } = prepared();
    expect(() => c.approve(p, { ...approval, planHash: "a".repeat(64) }, binding())).toThrow("STALE_PLAN");
    expect(() => c.approve(p, { ...approval, expectedPlanRevision: 2 }, binding())).toThrow("STALE_PLAN");
  });
  it.each(["revision", "runId", "engineVersion", "inputHash"])("rejects stale %s baseline", field => {
    const { c, p, approval } = prepared(), current = binding();
    Object.assign(current, { [field]: field === "revision" ? 2 : field === "runId" ? requestId : field === "inputHash" ? "b".repeat(64) : "new-engine" });
    expect(() => c.approve(p, approval, current)).toThrow("STALE_BASELINE");
  });
  it("approves only the explicitly selected planned test and returns detached data", () => {
    const { c, p, approval } = prepared();
    expect(() => c.approve(p, { ...approval, candidateIds: ["candidate_1"] }, binding())).toThrow("UNAPPROVED_TEST");
    const [result] = c.approve(p, approval, binding()); result.snapshot.traffic.rps = 1;
    expect(c.approve(p, approval, binding())[0].snapshot.traffic.rps).toBe(500);
    expect(Object.isFrozen(p.proposal.hypotheses)).toBe(true);
  });
  it("retains insufficient-evidence plans without allowing execution selection", () => {
    const c = core(), p = c.preparePlan("Why?", { status: "insufficient_evidence", reason: "MISSING_EVIDENCE", hypotheses: [] });
    expect(() => c.approve(p, { expectedPlanRevision: 1, planHash: p.hash, requestId, candidateIds: ["candidate_0"] }, binding())).toThrow("NO_PROPOSED_TESTS");
  });
  it("rejects four hypotheses, duplicate approvals and mismatched traffic labels", () => {
    const p = proposal(); p.hypotheses = Array.from({ length: 4 }, (_, i) => ({ ...p.hypotheses[0], id: "h" + i, candidateId: "candidate_" + i }));
    expect(() => core().preparePlan("Why?", p)).toThrow();
    const { c, p: plan, approval } = prepared();
    expect(() => c.approve(plan, { ...approval, candidateIds: ["candidate_0", "candidate_0"] }, binding())).toThrow();
    const candidate = core().packet.candidates.at(-1)!;
    expect(investigationCandidateSchema.safeParse({ ...candidate, comparison: "same_workload" }).success).toBe(false);
  });
  it("bounds questions and rejects extra start-request fields", () => {
    expect(() => core().preparePlan(" ", proposal())).toThrow();
    expect(() => core().preparePlan("x".repeat(501), proposal())).toThrow();
    expect(investigationStartSchema.safeParse({ designId: binding().designId, runId: binding().runId, expectedRevision: 1, question: "Why?", requestId, apiKey: "not-accepted" }).success).toBe(false);
  });
});
