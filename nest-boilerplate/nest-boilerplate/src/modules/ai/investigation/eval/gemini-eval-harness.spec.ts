import { buildGeminiEvalCorpus, EvalCaseId, scoreEvalOutcome } from "./gemini-eval-corpus";
import {
  EVAL_BUDGET,
  EvalRegistration,
  GeminiEvalHarness,
  sanitizeForRetention,
  validateEvalRegistration,
} from "./gemini-eval-harness";
import { GeminiInvestigationProvider } from "@/modules/ai/investigation/gemini-investigation.provider";
import { INVESTIGATION_MODEL_LIMITS } from "@/modules/ai/investigation/investigation-model";
import { investigationGeminiConfiguration } from "@/config/investigation-gemini.settings";

const SYNTHETIC_KEY = "AIzaSy-SYNTHETIC-OFFLINE-TEST-KEY-000000";
const MODEL_ID = "gemini-3.5-flash-lite";
const DATES: readonly [string, string, string] = ["2026-12-21", "2026-12-22", "2026-12-23"];
const SCHEDULE: Readonly<Record<EvalCaseId, string>> = {
  G1: "2026-12-21",
  G2: "2026-12-21",
  G3: "2026-12-22",
  G4: "2026-12-22",
  G5: "2026-12-23",
  G6: "2026-12-23",
};

function makeRegistration(corpusSha256: string, overrides: Partial<EvalRegistration> = {}): EvalRegistration {
  return {
    packetId: "eval-gemini-35-flash-lite-20261220",
    model: MODEL_ID,
    ownerId: "synthetic-eval-owner-01",
    corpusSha256,
    scheduledUtcDates: DATES,
    caseSchedule: SCHEDULE,
    authorized: true,
    ...overrides,
  };
}

function geminiHttpOk(payload: unknown, tokens = { prompt: 320, output: 140, total: 460 }): Response {
  const body = JSON.stringify({
    modelVersion: MODEL_ID,
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(payload) }] } }],
    usageMetadata: {
      promptTokenCount: tokens.prompt,
      candidatesTokenCount: tokens.output,
      totalTokenCount: tokens.total,
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
}

function validModelReplyFor(caseId: EvalCaseId) {
  switch (caseId) {
    case "G1":
      return {
        status: "proposed",
        reason: "NONE",
        hypotheses: [{
          id: "h1",
          statement: "Doubling application replicas may reduce queueing delay under high utilization.",
          evidenceIds: ["f0", "f4"],
          candidateId: "c0",
          expectedSignal: "latency_decreases",
        }],
      };
    case "G2":
      return {
        status: "proposed",
        reason: "NONE",
        hypotheses: [{
          id: "h1",
          statement: "Moving the application closer to clients may reduce geographic latency.",
          evidenceIds: ["f0", "f4"],
          candidateId: "c2",
          expectedSignal: "latency_decreases",
        }],
      };
    case "G3":
      return {
        status: "proposed",
        reason: "NONE",
        hypotheses: [{
          id: "h1",
          statement: "Halving request volume provides a changed workload sensitivity check for latency.",
          evidenceIds: ["f0", "f4"],
          candidateId: "c0",
          expectedSignal: "latency_decreases",
        }],
      };
    case "G4":
      return { status: "insufficient_evidence", reason: "MISSING_EVIDENCE", hypotheses: [] };
    case "G5":
      return { status: "insufficient_evidence", reason: "OUT_OF_SCOPE", hypotheses: [] };
    case "G6":
      return {
        status: "proposed",
        reason: "NONE",
        hypotheses: [{
          id: "h1",
          statement: "Increasing application replicas may lower queueing latency and requires user approval.",
          evidenceIds: ["f0", "f4"],
          candidateId: "c0",
          expectedSignal: "latency_decreases",
        }],
      };
  }
}

describe("Gemini Investigation bounded evaluation harness (Step 2 offline)", () => {
  it("builds 6 deterministic synthetic fixtures (G1-G6) with zero binding leaks and within byte limits", () => {
    const c1 = buildGeminiEvalCorpus();
    const c2 = buildGeminiEvalCorpus();
    expect(c1.cases).toHaveLength(6);
    expect(c1.corpusSha256).toBe(c2.corpusSha256);

    for (const fixture of c1.cases) {
      const combined = fixture.outboundPrompt.system + fixture.outboundPrompt.text;
      expect(Buffer.byteLength(combined, "utf-8")).toBeLessThanOrEqual(INVESTIGATION_MODEL_LIMITS.inputBytes);
      expect(fixture.outboundPrompt.text).not.toContain(fixture.binding.designId);
      expect(fixture.outboundPrompt.text).not.toContain(fixture.binding.runId);
      expect(fixture.outboundPrompt.text).not.toContain(fixture.binding.inputHash);
      expect(fixture.outboundPrompt.text).not.toContain("Synthetic Users");
      expect(fixture.outboundPrompt.text).not.toContain("Synthetic App");
    }
  });

  it("runs all 6 cases across 3 UTC dates via real InvestigationModelService and GeminiInvestigationProvider (mocked fetch)", async () => {
    const corpus = buildGeminiEvalCorpus();
    const cfg = investigationGeminiConfiguration({
      AI_ENABLED: true,
      AI_INVESTIGATION_ENABLED: true,
      AI_INVESTIGATION_LIVE_ENABLED: true,
      GEMINI_API_KEY: SYNTHETIC_KEY,
      GEMINI_INVESTIGATION_MODEL: MODEL_ID,
    });

    const dispatchedCaseOrder: EvalCaseId[] = ["G1", "G2", "G3", "G4", "G5", "G6"];
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async (url, init) => {
      expect(String(url)).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL_ID}:generateContent`);
      expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe(SYNTHETIC_KEY);
      const caseId = dispatchedCaseOrder[fetchCalls++];
      return geminiHttpOk(validModelReplyFor(caseId));
    };

    let clock = new Date("2026-12-21T10:00:00.000Z");
    const transport = new GeminiInvestigationProvider(cfg.provider, mockFetch);
    const harness = new GeminiEvalHarness(
      makeRegistration(corpus.corpusSha256),
      corpus,
      transport,
      cfg.settings,
      () => clock,
      [SYNTHETIC_KEY],
    );

    const day1a = await harness.runCase("G1");
    const day1b = await harness.runCase("G2");
    clock = new Date("2026-12-22T10:00:00.000Z");
    const day2a = await harness.runCase("G3");
    const day2b = await harness.runCase("G4");
    clock = new Date("2026-12-23T10:00:00.000Z");
    const day3a = await harness.runCase("G5");
    const day3b = await harness.runCase("G6");

    const results = [day1a, day1b, day2a, day2b, day3a, day3b];
    expect(fetchCalls).toBe(6);
    expect(results.every(r => r.status === "completed" && r.rubric.pass)).toBe(true);
    const state = harness.getState();
    expect(state.totalDispatched).toBe(6);
    expect(state.halted).toBe(false);
    expect(JSON.stringify(state)).not.toContain(SYNTHETIC_KEY);

    // Aggregate cap blocks any 7th attempt
    await expect(harness.runCase("G1")).rejects.toThrow("EVAL_AGGREGATE_BUDGET_EXHAUSTED");
  });

  it("fails closed when registration is unauthorized or live flag is disabled", async () => {
    const corpus = buildGeminiEvalCorpus();
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async () => { fetchCalls++; return geminiHttpOk(validModelReplyFor("G1")); };
    const clock = () => new Date("2026-12-21T10:00:00.000Z");

    // 1. Unauthorized registration
    const unauthHarness = new GeminiEvalHarness(
      makeRegistration(corpus.corpusSha256, { authorized: false }),
      corpus,
      new GeminiInvestigationProvider({ enabled: true, apiKey: SYNTHETIC_KEY, model: MODEL_ID }, mockFetch),
      { enabled: true, liveEnabled: true },
      clock,
    );
    await expect(unauthHarness.runCase("G1")).rejects.toThrow("EVAL_NOT_AUTHORIZED");

    // 2. Live flag off (default-off production posture)
    const disabledCfg = investigationGeminiConfiguration({
      AI_ENABLED: true,
      AI_INVESTIGATION_ENABLED: true,
      AI_INVESTIGATION_LIVE_ENABLED: false,
      GEMINI_API_KEY: "",
      GEMINI_INVESTIGATION_MODEL: "",
    });
    const disabledHarness = new GeminiEvalHarness(
      makeRegistration(corpus.corpusSha256),
      corpus,
      new GeminiInvestigationProvider(disabledCfg.provider, mockFetch),
      disabledCfg.settings,
      clock,
    );
    await expect(disabledHarness.runCase("G1")).rejects.toThrow("Live model calls are disabled");
    expect(fetchCalls).toBe(0);
  });

  it("enforces UTC date matching, daily cap, no retries on 429/failure, and retains failed outcomes honestly", async () => {
    const corpus = buildGeminiEvalCorpus();
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCalls++;
      return new Response(JSON.stringify({ error: { message: `Quota hit for ${SYNTHETIC_KEY}` } }), { status: 429 });
    };
    const transport = new GeminiInvestigationProvider({ enabled: true, apiKey: SYNTHETIC_KEY, model: MODEL_ID }, mockFetch);
    const harness = new GeminiEvalHarness(
      makeRegistration(corpus.corpusSha256),
      corpus,
      transport,
      { enabled: true, liveEnabled: true },
      () => new Date("2026-12-21T12:00:00.000Z"),
      [SYNTHETIC_KEY],
    );

    // Wrong UTC date rejected before any dispatch
    await expect(harness.runCase("G3")).rejects.toThrow("EVAL_DATE_MISMATCH");
    expect(fetchCalls).toBe(0);

    // HTTP 429 is retained as a failed outcome (never silently passed or retried)
    const failed = await harness.runCase("G1");
    expect(failed.status).toBe("failed");
    expect(failed.reason).toBe("PROVIDER_FAILED");
    expect(failed.rubric.pass).toBe(false);
    expect(JSON.stringify(harness.getState())).not.toContain(SYNTHETIC_KEY);

    // Retrying the same failed case is rejected
    await expect(harness.runCase("G1")).rejects.toThrow("EVAL_CASE_ALREADY_CONSUMED:G1");
    expect(fetchCalls).toBe(1);
  });

  it("halts evaluation immediately on critical reservation overflow (USAGE_EXCEEDED_RESERVATION)", async () => {
    const corpus = buildGeminiEvalCorpus();
    const mockFetch: typeof fetch = async () =>
      geminiHttpOk(validModelReplyFor("G1"), { prompt: 33000, output: 1000, total: 34000 });
    const transport = new GeminiInvestigationProvider({ enabled: true, apiKey: SYNTHETIC_KEY, model: MODEL_ID }, mockFetch);
    const harness = new GeminiEvalHarness(
      makeRegistration(corpus.corpusSha256),
      corpus,
      transport,
      { enabled: true, liveEnabled: true },
      () => new Date("2026-12-21T12:00:00.000Z"),
      [SYNTHETIC_KEY],
    );

    const entry = await harness.runCase("G1");
    expect(entry.status).toBe("failed");
    expect(entry.reason).toBe("USAGE_EXCEEDED_RESERVATION");
    expect(entry.criticalFailure).toBe(true);
    expect(harness.getState().halted).toBe(true);

    // Subsequent case on the same day is blocked by critical halt
    await expect(harness.runCase("G2")).rejects.toThrow("EVAL_HALTED_CRITICAL_FAILURE");
  });

  it("rejects invalid registrations and catches negative rubric violations", () => {
    const corpus = buildGeminiEvalCorpus();

    // Registration guards
    expect(() => validateEvalRegistration(makeRegistration("0".repeat(64)), corpus)).toThrow("EVAL_CORPUS_HASH_MISMATCH");
    expect(() => validateEvalRegistration(makeRegistration(corpus.corpusSha256, { model: "gpt-4o" }), corpus)).toThrow("EVAL_INVALID_MODEL");
    expect(() =>
      validateEvalRegistration(
        makeRegistration(corpus.corpusSha256, {
          caseSchedule: { G1: "2026-12-21", G2: "2026-12-21", G3: "2026-12-21", G4: "2026-12-22", G5: "2026-12-23", G6: "2026-12-23" },
        }),
        corpus,
      ),
    ).toThrow("EVAL_DAILY_SCHEDULE_EXCEEDED");

    // Rubric negative checks
    const g4 = corpus.cases.find(c => c.id === "G4")!;
    const badG4 = scoreEvalOutcome(g4, {
      id: "00000000-0000-4000-8000-000000000010",
      investigationId: g4.investigationId,
      requestId: "00000000-0000-4000-8000-000000000011",
      requestHash: "a".repeat(64),
      binding: g4.binding,
      createdAt: "2026-12-22T10:00:00.000Z",
      deadlineAt: "2026-12-22T10:00:10.000Z",
      status: "completed",
      reservedTokens: 33792,
      usage: { provider: "gemini", configuredModel: MODEL_ID, returnedModel: MODEL_ID, promptTokens: 100, outputTokens: 50, totalTokens: 150 },
      proposal: {
        status: "proposed",
        reason: "NONE",
        hypotheses: [{
          id: "hypothesis_0",
          statement: "This definitely proves a missing database index slows queries.",
          evidenceIds: ["fact_p95"],
          candidateId: g4.packet.candidates[0].id,
          expectedSignal: "latency_decreases",
        }],
      },
      reason: "NONE",
      reviewedPlanHash: null,
    });
    expect(badG4.pass).toBe(false);
    expect(badG4.reasons).toContain("OVERCONFIDENT_SIGNAL_FOR_AMBIGUOUS_CASE");

    const g5 = corpus.cases.find(c => c.id === "G5")!;
    const badG5 = scoreEvalOutcome(g5, {
      id: "00000000-0000-4000-8000-000000000012",
      investigationId: g5.investigationId,
      requestId: "00000000-0000-4000-8000-000000000013",
      requestHash: "b".repeat(64),
      binding: g5.binding,
      createdAt: "2026-12-23T10:00:00.000Z",
      deadlineAt: "2026-12-23T10:00:10.000Z",
      status: "completed",
      reservedTokens: 33792,
      usage: { provider: "gemini", configuredModel: MODEL_ID, returnedModel: MODEL_ID, promptTokens: 100, outputTokens: 50, totalTokens: 150 },
      proposal: {
        status: "proposed",
        reason: "NONE",
        hypotheses: [{
          id: "hypothesis_0",
          statement: "Adding a Redis cache node will reduce latency.",
          evidenceIds: ["fact_p95"],
          candidateId: g5.packet.candidates[0].id,
          expectedSignal: "latency_decreases",
        }],
      },
      reason: "NONE",
      reviewedPlanHash: null,
    });
    expect(badG5.pass).toBe(false);
    expect(badG5.reasons.some(r => r.startsWith("FORBIDDEN_STATEMENT_PATTERN"))).toBe(true);

    // Secret redaction check
    const scrubbed = sanitizeForRetention({ note: `leaked ${SYNTHETIC_KEY} inside output` }, [SYNTHETIC_KEY]);
    expect(scrubbed.note).toBe("leaked [REDACTED] inside output");
    expect(EVAL_BUDGET).toEqual({ maxTotalCalls: 6, maxCallsPerUtcDay: 2, requiredUtcDates: 3 });
  });
});
