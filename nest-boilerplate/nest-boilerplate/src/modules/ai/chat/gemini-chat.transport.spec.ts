import { createGeminiChatTransport, GeminiChatTransport, type FetchLike } from "./gemini-chat.transport";

const VALID_SYNTHETIC_KEY = "AIzaSy-synthetic-test-key-0123456789abcdef";
const VALID_MODEL = "gemini-2.5-flash";

describe("GeminiChatTransport & createGeminiChatTransport (offline, mocked fetch)", () => {
  it("fails closed to null unless AI_ENABLED, AI_CHAT_ENABLED, AI_CHAT_LIVE_ENABLED, key, and model are all valid", () => {
    expect(createGeminiChatTransport(undefined)).toBeNull();
    expect(createGeminiChatTransport({})).toBeNull();
    expect(createGeminiChatTransport({
      AI_ENABLED: false,
      AI_CHAT_ENABLED: true,
      AI_CHAT_LIVE_ENABLED: true,
      GEMINI_API_KEY: VALID_SYNTHETIC_KEY,
      GEMINI_CHAT_MODEL: VALID_MODEL,
    })).toBeNull();
    expect(createGeminiChatTransport({
      AI_ENABLED: true,
      AI_CHAT_ENABLED: false,
      AI_CHAT_LIVE_ENABLED: true,
      GEMINI_API_KEY: VALID_SYNTHETIC_KEY,
      GEMINI_CHAT_MODEL: VALID_MODEL,
    })).toBeNull();
    expect(createGeminiChatTransport({
      AI_ENABLED: true,
      AI_CHAT_ENABLED: true,
      AI_CHAT_LIVE_ENABLED: false,
      GEMINI_API_KEY: VALID_SYNTHETIC_KEY,
      GEMINI_CHAT_MODEL: VALID_MODEL,
    })).toBeNull();
    expect(createGeminiChatTransport({
      AI_ENABLED: true,
      AI_CHAT_ENABLED: true,
      AI_CHAT_LIVE_ENABLED: true,
      GEMINI_API_KEY: "",
      GEMINI_CHAT_MODEL: VALID_MODEL,
    })).toBeNull();
    expect(createGeminiChatTransport({
      AI_ENABLED: true,
      AI_CHAT_ENABLED: true,
      AI_CHAT_LIVE_ENABLED: true,
      GEMINI_API_KEY: VALID_SYNTHETIC_KEY,
      GEMINI_CHAT_MODEL: "",
    })).toBeNull();
  });

  it("sends POST with x-goog-api-key header (never in URL), forwards AbortSignal, and parses JSON", async () => {
    const mockFetch = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(async () =>
      new Response(JSON.stringify({ candidates: [{ finishReason: "STOP" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const transport = createGeminiChatTransport({
      AI_ENABLED: true,
      AI_CHAT_ENABLED: true,
      AI_CHAT_LIVE_ENABLED: true,
      GEMINI_API_KEY: VALID_SYNTHETIC_KEY,
      GEMINI_CHAT_MODEL: VALID_MODEL,
    }, mockFetch);

    expect(transport).toBeInstanceOf(GeminiChatTransport);
    const controller = new AbortController();
    const payload = {
      systemInstruction: { parts: [{ text: "tutor" }] },
      contents: [{ role: "user" as const, parts: [{ text: "What is p95?" }] }],
      generationConfig: { maxOutputTokens: 512, candidateCount: 1 },
    };
    const result = await transport!.generate(VALID_MODEL, payload, controller.signal);

    expect(result).toEqual({ candidates: [{ finishReason: "STOP" }] });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
    expect(url).not.toContain(VALID_SYNTHETIC_KEY);
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe(VALID_SYNTHETIC_KEY);
    expect(init?.signal).toBe(controller.signal);
  });

  it("never retries and never leaks the API key on upstream 429/500 or network failures", async () => {
    const failFetch = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(async () =>
      new Response(`upstream error referencing ${VALID_SYNTHETIC_KEY}`, { status: 429 }),
    );
    const transport = new GeminiChatTransport(VALID_SYNTHETIC_KEY, failFetch);

    await expect(transport.generate(VALID_MODEL, {}, new AbortController().signal))
      .rejects.toThrow("Gemini chat upstream status 429");
    expect(failFetch).toHaveBeenCalledTimes(1);

    const netFetch = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(async () => {
      throw new Error(`socket failed for ${VALID_SYNTHETIC_KEY}`);
    });
    const netTransport = new GeminiChatTransport(VALID_SYNTHETIC_KEY, netFetch);
    let caught: unknown;
    try {
      await netTransport.generate(VALID_MODEL, {}, new AbortController().signal);
    } catch (err) {
      caught = err;
    }
    expect(String(caught)).toContain("Gemini chat network failure");
    expect(String(caught)).not.toContain(VALID_SYNTHETIC_KEY);
    expect(netFetch).toHaveBeenCalledTimes(1);
  });

  it("rejects already-aborted signals, invalid model names, and oversized payloads", async () => {
    const mockFetch = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>();
    const transport = new GeminiChatTransport(VALID_SYNTHETIC_KEY, mockFetch);

    const aborted = new AbortController();
    aborted.abort();
    await expect(transport.generate(VALID_MODEL, {}, aborted.signal)).rejects.toThrow("aborted");
    await expect(transport.generate("../bad/model", {}, new AbortController().signal)).rejects.toThrow("Invalid Gemini chat model");
    expect(mockFetch).not.toHaveBeenCalled();

    const hugeFetch = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(async () =>
      new Response("x".repeat(70 * 1024), { status: 200 }),
    );
    const hugeTransport = new GeminiChatTransport(VALID_SYNTHETIC_KEY, hugeFetch);
    await expect(hugeTransport.generate(VALID_MODEL, {}, new AbortController().signal))
      .rejects.toThrow("exceeded size limit");
  });
});
