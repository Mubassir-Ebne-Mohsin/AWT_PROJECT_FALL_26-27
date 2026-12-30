import { z } from "zod";
import { INVESTIGATION_MODEL_LIMITS as LIMITS, INVESTIGATION_MODEL_SCHEMA, InvestigationModelRequest, InvestigationModelReply, InvestigationModelTransport } from "@/modules/ai/investigation/investigation-model";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const envelope = z.object({
  modelVersion: z.string().min(1).max(128),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  candidates: z.array(z.object({ finishReason: z.literal("STOP"), content: z.object({ parts: z.array(z.strictObject({ text: z.string(), thought: z.boolean().optional(), thoughtSignature: z.string().optional() })).min(1).max(8) }) })).length(1),
  usageMetadata: z.object({ promptTokenCount: count, candidatesTokenCount: count, totalTokenCount: count }),
});
type Options = { enabled?: boolean; apiKey?: string; model?: string };

/** Source-only adapter. Not registered in AiModule; no environment reads, discovery, retries or fallback. */
export class GeminiInvestigationProvider implements InvestigationModelTransport {
  constructor(private readonly options: Options = {}, private readonly request: typeof fetch = globalThis.fetch) {
    this.options = Object.freeze({ ...options });
  }
  async generate(input: InvestigationModelRequest, signal: AbortSignal): Promise<InvestigationModelReply> {
    if (this.options.enabled !== true) throw new Error("INVESTIGATION_MODEL_DISABLED");
    const { apiKey, model } = this.options;
    if (!apiKey || !/^[\x21-\x7e]{1,256}$/.test(apiKey) || !model || !/^gemini-[a-z0-9.-]{1,80}$/.test(model)) throw new Error("INVESTIGATION_MODEL_NOT_CONFIGURED");
    if (typeof input.system !== "string" || typeof input.text !== "string" || Buffer.byteLength(input.system + input.text) > LIMITS.inputBytes) throw new Error("MODEL_INPUT_TOO_LARGE");
    if (signal.aborted) throw new Error("MODEL_ABORTED");
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, LIMITS.deadlineMs);
    let rejectAbort: (reason: Error) => void = () => {};
    const cancelled = new Promise<never>((_resolve, reject) => { rejectAbort = reject; });
    const onAbort = () => rejectAbort(new Error(timedOut ? "MODEL_DEADLINE" : "MODEL_ABORTED"));
    controller.signal.addEventListener("abort", onAbort, { once: true });
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await Promise.race([this.request("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
        method: "POST", redirect: "error", signal: controller.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: input.system }] }, contents: [{ role: "user", parts: [{ text: input.text }] }], generationConfig: {
          candidateCount: 1, temperature: 0, maxOutputTokens: LIMITS.outputTokens, responseMimeType: "application/json", responseJsonSchema: INVESTIGATION_MODEL_SCHEMA,
        } }),
      }), cancelled]);
      if (!response.ok) { void response.body?.cancel().catch(() => {}); throw new Error(response.status === 429 ? "MODEL_RATE_LIMITED" : "MODEL_HTTP_FAILED"); }
      if (!response.body) throw new Error("MODEL_EMPTY_RESPONSE");
      reader = response.body.getReader();
      const chunks: Uint8Array[] = []; let bytes = 0;
      for (;;) {
        const next = await Promise.race([reader.read(), cancelled]);
        if (next.done) break;
        bytes += next.value.byteLength;
        if (bytes > LIMITS.responseBytes) throw new Error("MODEL_RESPONSE_TOO_LARGE");
        chunks.push(next.value);
      }
      const decoded: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
      const raw = envelope.parse(decoded);
      if (raw.promptFeedback?.blockReason && raw.promptFeedback.blockReason !== "BLOCK_REASON_UNSPECIFIED") throw new Error("MODEL_BLOCKED");
      if (raw.usageMetadata.candidatesTokenCount > LIMITS.outputTokens || raw.usageMetadata.totalTokenCount < raw.usageMetadata.promptTokenCount + raw.usageMetadata.candidatesTokenCount) throw new Error("MODEL_USAGE_INVALID");
      if (controller.signal.aborted) throw new Error(timedOut ? "MODEL_DEADLINE" : "MODEL_ABORTED");
      const answerParts = raw.candidates[0].content.parts.filter(p => p.thought !== true);
      if (answerParts.length === 0) throw new Error("MODEL_EMPTY_RESPONSE");
      return { value: JSON.parse(answerParts.map(p => p.text).join("")) as unknown, provenance: {
        provider: "gemini", configuredModel: model, returnedModel: raw.modelVersion,
        promptTokens: raw.usageMetadata.promptTokenCount, outputTokens: raw.usageMetadata.candidatesTokenCount, totalTokens: raw.usageMetadata.totalTokenCount,
      } };
    } catch (error) {
      if (controller.signal.aborted) throw new Error(timedOut ? "MODEL_DEADLINE" : "MODEL_ABORTED");
      if (error instanceof Error && /^(MODEL_|INVESTIGATION_MODEL_)[A-Z_]+$/.test(error.message)) throw error;
      throw new Error("MODEL_RESPONSE_INVALID_OR_UNAVAILABLE");
    } finally {
      clearTimeout(timer); signal.removeEventListener("abort", abort); controller.signal.removeEventListener("abort", onAbort);
      if (reader) { void reader.cancel().catch(() => {}); }
    }
  }
}
