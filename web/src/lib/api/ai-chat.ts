import { api } from "@/lib/api/client";
import {
  CHAT_MAX_ANSWER_CHARS,
  CHAT_MAX_HISTORY_CHARS,
  CHAT_MAX_HISTORY_TURNS,
  CHAT_MAX_MESSAGE_CHARS,
  CHAT_REQUEST_TIMEOUT_MS,
  normalizeChatReply,
  type ChatHistoryTurn,
  type ChatReply,
  type ChatRequest,
} from "@/lib/assistant-chat";

function sanitizeOutgoingRequest(input: ChatRequest): ChatRequest {
  const message = input.message.trim().slice(0, CHAT_MAX_MESSAGE_CHARS);
  if (!message) {
    throw new Error("Question cannot be empty");
  }

  const rawHistory = input.history ?? [];
  const recent = rawHistory.slice(-CHAT_MAX_HISTORY_TURNS);
  const kept: ChatHistoryTurn[] = [];
  let totalChars = 0;

  for (let i = recent.length - 1; i >= 0; i--) {
    const question = recent[i].question.trim().slice(0, CHAT_MAX_MESSAGE_CHARS);
    const answer = recent[i].answer.trim().slice(0, CHAT_MAX_ANSWER_CHARS);
    if (!question || !answer) continue;
    if (totalChars + question.length + answer.length > CHAT_MAX_HISTORY_CHARS) break;
    kept.unshift({ question, answer });
    totalChars += question.length + answer.length;
  }

  return kept.length > 0 ? { message, history: kept } : { message };
}

/**
 * Authenticated client for POST /v1/ai/chat.
 * Uses local error scope and noReplay: true so a 401 never automatically replays a chargeable POST.
 * Production UI keeps Send disabled until live transport readiness is explicitly approved and enabled.
 */
export async function askAssistantChat(request: ChatRequest, signal?: AbortSignal): Promise<ChatReply> {
  const body = sanitizeOutgoingRequest(request);
  const raw = await api<unknown>("/ai/chat", {
    scope: "local",
    method: "POST",
    body,
    signal,
    timeoutMs: CHAT_REQUEST_TIMEOUT_MS,
    noReplay: true,
  });
  return normalizeChatReply(raw);
}

/**
 * Checks whether the server reports live StressForge Assistant chat as ready.
 * Fails closed to { ready: false } on any auth, network, HTTP, or schema error.
 */
export async function getAssistantChatStatus(signal?: AbortSignal): Promise<{ ready: boolean }> {
  try {
    const raw = await api<unknown>("/ai/chat/status", {
      scope: "local",
      silent: true,
      method: "GET",
      signal,
      timeoutMs: 5_000,
    });
    if (raw && typeof raw === "object" && (raw as { ready?: unknown }).ready === true) {
      return { ready: true };
    }
    return { ready: false };
  } catch {
    return { ready: false };
  }
}
