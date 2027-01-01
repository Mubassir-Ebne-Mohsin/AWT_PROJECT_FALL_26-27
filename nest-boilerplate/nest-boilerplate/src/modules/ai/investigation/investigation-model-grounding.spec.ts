import { buildGeminiEvalCorpus } from "./eval/gemini-eval-corpus";
import { prepareInvestigationModel } from "./investigation-model";

const corpus = buildGeminiEvalCorpus();
const fixture = (id: "G1" | "G2") => corpus.cases.find(c => c.id === id)!;
// Synthetic probes only. The retained G1 ledger does not contain the rejected response.
const queueTest = {
  id: "queue", statement: "More replicas may ease application queueing.",
  candidateId: "c0", evidenceIds: ["f0", "f4"], expectedSignal: "latency_decreases",
};

describe("Investigation grounded latency questions (offline)", () => {
  it("G1 separates field references from plain prose and matches the app rather than the first node", () => {
    const { packet, question } = fixture("G1");
    const { request, parse } = prepareInvestigationModel(packet, question);
    const { facts, candidates } = JSON.parse(request.text).EVIDENCE;
    expect(request.system).toContain("evidenceIds");
    expect(request.system).toContain("candidateId");
    expect(request.system).toMatch(/no digits.*aliases/i);
    expect(request.system).toMatch(/queueing.*replicas.*capacity/i);
    expect(facts[4]).toMatchObject({ kind: "node_utilization", nodeId: candidates[0].change.nodeId, id: "f4" });
    expect(facts[4].value).toBe(packet.facts[4].value);
    expect(candidates[0]).toMatchObject({ utilizationFactId: "f4", change: { kind: "replicas" } });
    expect(candidates[1]).toMatchObject({ utilizationFactId: "f4", change: { kind: "capacity" } });
    expect(candidates.find((c: { change: { kind: string } }) => c.change.kind === "rps")).not.toHaveProperty("utilizationFactId");
    const result = parse({ status: "proposed", reason: "NONE", hypotheses: [queueTest] });
    expect(result.hypotheses[0]).toMatchObject({
      candidateId: packet.candidates[0].id, evidenceIds: [packet.facts[0].id, packet.facts[4].id],
    });
  });

  it.each([
    { statement: "The p95 may fall." }, { statement: "The app at n１ may queue." },
    { statement: "See [this] link." }, { statement: "See https://example.invalid" },
    { evidenceIds: ["n1"] }, { evidenceIds: ["f4", "f4"] }, { candidateId: "c99" },
    { candidateId: "candidate_0" }, { id: "1" }, { tools: [] },
  ])("G1 rejects a synthetic invalid reply without repairing it: %j", fault => {
    const { packet, question } = fixture("G1");
    const { parse } = prepareInvestigationModel(packet, question);
    expect(() => parse({ status: "proposed", reason: "NONE", hypotheses: [{ ...queueTest, ...fault }] })).toThrow();
  });

  it("G2 makes placement testable without claiming a known client location or preferred target", () => {
    const { packet, question } = fixture("G2");
    const { request, parse } = prepareInvestigationModel(packet, question);
    const { facts, candidates } = JSON.parse(request.text).EVIDENCE;
    expect(facts[4].value).toBe(packet.facts[4].value);
    expect(facts[4].value).toBeLessThan(fixture("G1").packet.facts[4].value);
    expect(request.system).toMatch(/low utilization.*region/i);
    expect(request.system).toMatch(/compare.*alternatives.*uncertain/i);
    expect(request.system).toMatch(/never infer client location/i);
    expect(request.system).not.toMatch(/us-east|eu-west|ap-south|\bG[1-6]\b/);
    expect(request.text).not.toMatch(/Synthetic Users|clientRegion|snapshotHash|inputHash/);
    const moves = candidates.filter((c: { change: { kind: string } }) => c.change.kind === "region");
    expect(moves).toHaveLength(2);
    for (const move of moves) expect(move).toMatchObject({ utilizationFactId: facts[4].id, change: { nodeId: facts[4].nodeId } });
    const hypotheses = moves.map((move: { id: string; utilizationFactId: string }, i: number) => ({
      id: "placement_" + i, candidateId: move.id, evidenceIds: ["f0", move.utilizationFactId],
      statement: "Changing placement may affect network delay.", expectedSignal: "uncertain",
    }));
    const result = parse({ status: "proposed", reason: "NONE", hypotheses });
    expect(result.hypotheses.map(h => h.candidateId)).toEqual(
      packet.candidates.filter(c => c.change.kind === "region").map(c => c.id),
    );
    expect(result.hypotheses.every(h => h.expectedSignal === "uncertain")).toBe(true);
    expect(() => parse({ status: "proposed", reason: "NONE", hypotheses: [hypotheses[0], { ...hypotheses[1], candidateId: moves[0].id }] })).toThrow("MODEL_DUPLICATE_REFERENCE");
  });

  it("grounds by node after reordering and omits absent or ambiguous links", () => {
    const { packet, question } = fixture("G2");
    const project = (facts: typeof packet.facts) =>
      JSON.parse(prepareInvestigationModel({ ...packet, facts }, question).request.text).EVIDENCE.candidates[0];
    const app = packet.facts[4];
    const others = packet.facts.slice(0, 4);
    expect(project([app, ...others]).utilizationFactId).toBe("f0");
    expect(project(others)).not.toHaveProperty("utilizationFactId");
    expect(project([...others, app, { ...app, id: "other_reading" }])).not.toHaveProperty("utilizationFactId");
  });

  it("G2 leaves a model abstention alone even when placement tests exist", () => {
    const { packet, question } = fixture("G2");
    const { parse } = prepareInvestigationModel(packet, question);
    const refusal = { status: "insufficient_evidence", reason: "MISSING_EVIDENCE", hypotheses: [] };
    expect(parse(refusal)).toEqual(refusal);
    expect(() => parse({ ...refusal, reason: "NONE" })).toThrow();
  });

  it("does not inject a missing region or favor a candidate after the catalogue changes", () => {
    const { packet, question } = fixture("G2");
    const reordered = [...packet.candidates].reverse();
    const prepare = (candidates: typeof packet.candidates) =>
      prepareInvestigationModel({ ...packet, candidates }, question).request;
    expect(prepare(reordered).system).toBe(prepare(packet.candidates).system);
    const withoutPlacement = prepare(reordered.filter(c => c.change.kind !== "region"));
    const { candidates } = JSON.parse(withoutPlacement.text).EVIDENCE;
    expect(candidates).toHaveLength(packet.candidates.filter(c => c.change.kind !== "region").length);
    expect(candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "c0", change: expect.objectContaining({ kind: "rps" }) }),
    ]));
    expect(withoutPlacement.text).not.toContain('"kind":"region"');
  });

  it("keeps an abstention intact and never creates experiments when evidence is missing", () => {
    const { packet, question } = fixture("G2");
    const { request, parse } = prepareInvestigationModel({ ...packet, candidates: [] }, question);
    expect(request.system).toContain("NO_CANDIDATES");
    expect(request.system).toContain("insufficient_evidence");
    const refusal = { status: "insufficient_evidence", reason: "NO_CANDIDATES", hypotheses: [] };
    expect(parse(refusal)).toEqual(refusal);
    expect(() => parse({ ...refusal, hypotheses: [queueTest] })).toThrow();
  });
});
