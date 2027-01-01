import { chatSettings } from "@/config/chat.settings";
import { validInvestigationGeminiCredentials } from "@/config/investigation-gemini.settings";
import type { ChatTransport } from "./chat.service";

const GEMINI_API_ORIGIN = "https://generativelanguage.googleapis.com";
const MAX_RESPONSE_BYTES = 64 * 1024;

export type GeminiChatEnv = {
  AI_ENABLED?: boolean;
  AI_CHAT_ENABLED?: boolean;
  AI_CHAT_LIVE_ENABLED?: boolean;
  GEMINI_API_KEY?: string;
  GEMINI_CHAT_MODEL?: string;
};

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Server-only Gemini HTTP transport for StressForge Assistant.
 * Uses x-goog-api-key header (never URL query params), forwards AbortSignal,
 * performs zero automatic retries, caps response size, and never leaks secrets in errors.
 */
export class GeminiChatTransport implements ChatTransport {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async generate(model: string, body: unknown, signal: AbortSignal): Promise<unknown> {
    if (signal.aborted) {
      throw new Error("Gemini chat request aborted");
    }
    const trimmedModel = model.trim();
    if (!trimmedModel || trimmedModel.includes("/") || trimmedModel.includes("?") || trimmedModel.includes("#")) {
      throw new Error("Invalid Gemini chat model");
    }

    const url = `${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(trimmedModel)}:generateContent`;
    const wireBody =
      trimmedModel.startsWith("gemini-2.5-") && body && typeof body === "object"
        ? {
            ...(body as Record<string, unknown>),
            generationConfig: {
              ...(((body as Record<string, unknown>).generationConfig as Record<string, unknown>) ?? {}),
              thinkingConfig: { thinkingBudget: 0 },
            },
          }
        : body;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify(wireBody),
        signal,
      });
    } catch {
      throw new Error("Gemini chat network failure");
    }

    if (!response.ok) {
      throw new Error(`Gemini chat upstream status ${response.status}`);
    }

    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
      throw new Error("Gemini chat response exceeded size limit");
    }

    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error("Gemini chat returned invalid JSON");
    }
  }
}

/**
 * Fail-closed factory: returns null unless AI_ENABLED, AI_CHAT_ENABLED, AI_CHAT_LIVE_ENABLED,
 * and valid server-only Gemini credentials/model are all configured.
 */
export function createGeminiChatTransport(
  env: GeminiChatEnv | undefined,
  fetchImpl: FetchLike = fetch,
): ChatTransport | null {
  if (!env) return null;
  const settings = chatSettings({
    AI_ENABLED: env.AI_ENABLED === true,
    AI_CHAT_ENABLED: env.AI_CHAT_ENABLED === true,
    AI_CHAT_LIVE_ENABLED: env.AI_CHAT_LIVE_ENABLED === true,
    GEMINI_CHAT_MODEL: typeof env.GEMINI_CHAT_MODEL === "string" ? env.GEMINI_CHAT_MODEL : "",
  });
  const apiKey = typeof env.GEMINI_API_KEY === "string" ? env.GEMINI_API_KEY.trim() : "";
  const model = settings.model ?? "";
  if (!settings.liveEnabled || !validInvestigationGeminiCredentials(apiKey, model)) {
    return null;
  }
  return new GeminiChatTransport(apiKey, fetchImpl);
}
