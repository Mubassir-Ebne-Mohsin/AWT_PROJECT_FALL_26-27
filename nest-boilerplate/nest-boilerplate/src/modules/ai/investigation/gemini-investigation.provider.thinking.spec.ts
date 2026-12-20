import { GeminiInvestigationProvider } from "./gemini-investigation.provider";

const request = { system: "fixture instructions", text: "fixture evidence" };
const options = { enabled: true, apiKey: "offline-fixture-not-a-key", model: "gemini-3.5-flash-lite" };
const value = { status: "insufficient_evidence", hypotheses: [], reason: "NEEDS_CLARIFICATION" };
const signal = () => new AbortController().signal;
const reply = (parts: unknown[]) =>
  new Response(JSON.stringify({
    modelVersion: "gemini-3.5-flash-lite",
    candidates: [{ finishReason: "STOP", content: { parts } }],
    usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 35 },
  }));
const provider = (parts: unknown[]) =>
  new GeminiInvestigationProvider(options, (async () => reply(parts)) as typeof fetch);

describe("Gemini Investigation 3.5 thinking-part compatibility", () => {
  it("accepts a text part carrying thoughtSignature and parses JSON and provenance", async () => {
    const result = await provider([
      { text: JSON.stringify(value), thoughtSignature: "opaque-sig-abc123" },
    ]).generate(request, signal());

    expect(result.value).toEqual(value);
    expect(result.provenance).toEqual({
      provider: "gemini",
      configuredModel: "gemini-3.5-flash-lite",
      returnedModel: "gemini-3.5-flash-lite",
      promptTokens: 20,
      outputTokens: 10,
      totalTokens: 35,
    });
  });

  it("ignores preceding thought:true parts and parses only the non-thought answer JSON", async () => {
    const result = await provider([
      { text: "internal reasoning draft", thought: true },
      { text: "more reasoning", thought: true, thoughtSignature: "sig-thought" },
      { text: JSON.stringify(value), thoughtSignature: "sig-answer" },
    ]).generate(request, signal());

    expect(result.value).toEqual(value);
  });

  it("rejects candidates containing only thought:true parts", async () => {
    await expect(
      provider([{ text: "only reasoning", thought: true, thoughtSignature: "sig-only" }])
        .generate(request, signal()),
    ).rejects.toThrow("MODEL_EMPTY_RESPONSE");
  });

  it("still strictly rejects unknown or tool fields alongside thoughtSignature", async () => {
    await expect(
      provider([{ text: JSON.stringify(value), thoughtSignature: "sig-1", extraField: true }])
        .generate(request, signal()),
    ).rejects.toThrow("MODEL_RESPONSE_INVALID_OR_UNAVAILABLE");

    await expect(
      provider([{ text: JSON.stringify(value), thoughtSignature: "sig-2", functionCall: { name: "shell", args: {} } }])
        .generate(request, signal()),
    ).rejects.toThrow("MODEL_RESPONSE_INVALID_OR_UNAVAILABLE");
  });
});
