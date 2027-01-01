import { LEARN_TOPICS } from "@/lib/catalog";
import { isApiError } from "@/lib/api/errors";

export const CHAT_MAX_MESSAGE_CHARS = 1000;
export const CHAT_MAX_ANSWER_CHARS = 3000;
export const CHAT_MAX_HISTORY_TURNS = 3;
export const CHAT_MAX_HISTORY_CHARS = 6000;
export const CHAT_MAX_SOURCES = 4;
export const CHAT_MAX_FOLLOWUPS = 2;
export const CHAT_REQUEST_TIMEOUT_MS = 10_000;

export const STARTER_QUESTIONS: readonly string[] = [
  "What is p95?",
  "Should I add a cache?",
  "When should I add a queue?",
  "How do read replicas help?",
];

export interface ChatHistoryTurn {
  question: string;
  answer: string;
}

export interface ChatRequest {
  message: string;
  history?: ChatHistoryTurn[];
}

export interface ChatSource {
  id: string;
  title: string;
  excerpt: string;
  lesson?: string;
}

export interface ChatReply {
  kind: "answer" | "clarification";
  answer: string;
  sources: ChatSource[];
  followUps: string[];
}

export type ChatMessage =
  | { id: string; role: "user"; text: string }
  | {
      id: string;
      role: "assistant";
      instant?: true;
      kind: "answer" | "clarification";
      answer: string;
      sources: ChatSource[];
      followUps: string[];
    };

export type ChatErrorKind = "cancelled" | "timeout" | "unauthenticated" | "invalid" | "rate_limited" | "unavailable" | "failed";

export interface ChatErrorState {
  kind: ChatErrorKind;
  message: string;
}

export type ChatTransport = (request: ChatRequest, signal: AbortSignal) => Promise<ChatReply>;

/**
 * Test-only transport hook. Production always keeps this null so live Gemini calls stay off
 * and the production Send action remains disabled.
 */
let testTransport: ChatTransport | null = null;

export function setChatTransportForTests(transport: ChatTransport | null) {
  testTransport = transport;
}

export function getChatTransportForTests(): ChatTransport | null {
  return testTransport;
}

const VALID_LESSON_PATTERN = /^\/learn\/([a-z0-9-]+)$/;

/** Accept only internal /learn/<slug> routes that exist in the canonical Learn catalog. */
export function isValidLessonPath(lesson: unknown): lesson is string {
  if (typeof lesson !== "string") return false;
  const match = VALID_LESSON_PATTERN.exec(lesson);
  if (!match) return false;
  return Object.prototype.hasOwnProperty.call(LEARN_TOPICS, match[1]);
}

/** Deduplicate repeated sources and lesson destinations, dropping invalid or external lesson links. */
export function sanitizeChatSources(rawSources: unknown): ChatSource[] {
  if (!Array.isArray(rawSources)) return [];
  const seenIds = new Set<string>();
  const seenContent = new Set<string>();
  const seenLessons = new Set<string>();
  const out: ChatSource[] = [];

  for (const item of rawSources) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Record<string, unknown>;
    const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
    const title = typeof candidate.title === "string" ? candidate.title.trim() : "";
    const excerpt = typeof candidate.excerpt === "string" ? candidate.excerpt : "";
    if (!id || !title || !excerpt.trim()) continue;

    const contentKey = `${title.toLowerCase()}::${excerpt.trim()}`;
    if (seenIds.has(id) || seenContent.has(contentKey)) continue;
    seenIds.add(id);
    seenContent.add(contentKey);

    let lesson: string | undefined;
    if (isValidLessonPath(candidate.lesson) && !seenLessons.has(candidate.lesson)) {
      lesson = candidate.lesson;
      seenLessons.add(candidate.lesson);
    }

    out.push(lesson ? { id, title, excerpt, lesson } : { id, title, excerpt });
    if (out.length >= CHAT_MAX_SOURCES) break;
  }

  return out;
}

/** Keep up to two unique, non-empty follow-up questions within the contract character bound. */
export function sanitizeFollowUps(rawFollowUps: unknown): string[] {
  if (!Array.isArray(rawFollowUps)) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const item of rawFollowUps) {
    if (typeof item !== "string") continue;
    const text = item.trim();
    if (!text || text.length > 100) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= CHAT_MAX_FOLLOWUPS) break;
  }

  return out;
}

/** Validate and normalize a server reply before rendering. */
export function normalizeChatReply(raw: unknown): ChatReply {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid assistant reply");
  }
  const candidate = raw as Record<string, unknown>;
  const kind = candidate.kind === "answer" || candidate.kind === "clarification" ? candidate.kind : null;
  const answer = typeof candidate.answer === "string" ? candidate.answer.trim() : "";
  if (!kind || !answer) {
    throw new Error("Invalid assistant reply");
  }

  return {
    kind,
    answer: answer.slice(0, CHAT_MAX_ANSWER_CHARS),
    sources: kind === "answer" ? sanitizeChatSources(candidate.sources) : [],
    followUps: sanitizeFollowUps(candidate.followUps),
  };
}

/**
 * Build the bounded history array sent with POST /v1/ai/chat:
 * at most 3 recent completed question/answer pairs and at most 6000 combined characters.
 */
export function buildChatHistory(messages: readonly ChatMessage[]): ChatHistoryTurn[] {
  const pairs: ChatHistoryTurn[] = [];
  for (let i = 0; i < messages.length - 1; i++) {
    const current = messages[i];
    const next = messages[i + 1];
    if (current.role === "user" && next.role === "assistant") {
      const question = current.text.trim().slice(0, CHAT_MAX_MESSAGE_CHARS);
      const answer = next.answer.trim().slice(0, CHAT_MAX_ANSWER_CHARS);
      if (question && answer) {
        pairs.push({ question, answer });
      }
      i++;
    }
  }

  const recent = pairs.slice(-CHAT_MAX_HISTORY_TURNS);
  const kept: ChatHistoryTurn[] = [];
  let totalChars = 0;

  for (let i = recent.length - 1; i >= 0; i--) {
    const turn = recent[i];
    const turnChars = turn.question.length + turn.answer.length;
    if (totalChars + turnChars > CHAT_MAX_HISTORY_CHARS) break;
    kept.unshift(turn);
    totalChars += turnChars;
  }

  return kept;
}

/**
 * Populate the composer with a clicked suggestion while preserving an existing user-typed draft.
 */
export function applySuggestionToDraft(
  currentDraft: string,
  suggestion: string,
  draftEditedByUser: boolean,
): { draft: string; preserved: boolean; editedByUser: boolean } {
  const next = suggestion.trim().slice(0, CHAT_MAX_MESSAGE_CHARS);
  if (draftEditedByUser && currentDraft.trim().length > 0) {
    return { draft: currentDraft, preserved: true, editedByUser: true };
  }
  return { draft: next, preserved: false, editedByUser: false };
}

/** Map cancellation, timeout, quota, availability, and network failures to user-facing states. */
export function classifyChatError(error: unknown, abortedByUser: boolean): ChatErrorState {
  if (abortedByUser) {
    return {
      kind: "cancelled",
      message: "Request stopped. Your draft is still in the box.",
    };
  }

  if (error instanceof DOMException && error.name === "AbortError") {
    return {
      kind: "cancelled",
      message: "Request stopped. Your draft is still in the box.",
    };
  }

  if (error instanceof Error && error.name === "TimeoutError") {
    return {
      kind: "timeout",
      message: "The assistant took too long to respond. Your draft is still in the box.",
    };
  }

  if (isApiError(error)) {
    const reason = (error.details as { reason?: string } | undefined)?.reason;
    if (reason === "CHAT_CANCELLED") {
      return {
        kind: "cancelled",
        message: "Request stopped. Your draft is still in the box.",
      };
    }
    if (reason === "CHAT_TIMEOUT") {
      return {
        kind: "timeout",
        message: "The assistant took too long to respond. Your draft is still in the box.",
      };
    }
    if (error.code === "UNAUTHENTICATED" || error.code === "SESSION_EXPIRED" || error.status === 401) {
      return {
        kind: "unauthenticated",
        message: "Your session could not be verified. Sign in again or click Send to retry.",
      };
    }
    if (error.code === "VALIDATION_FAILED" || error.status === 422) {
      return {
        kind: "invalid",
        message: "Keep your question under 1,000 characters and try again.",
      };
    }
    if (error.code === "RATE_LIMITED" || error.status === 429) {
      return {
        kind: "rate_limited",
        message: "Daily chat limit reached. Try again later or browse offline Concept Help.",
      };
    }
    if (error.code === "UNAVAILABLE" || error.status === 503) {
      return {
        kind: "unavailable",
        message: "Live chat is currently unavailable. You can browse offline Concept Help instead.",
      };
    }
  }

  if (error && typeof error === "object") {
    const rec = error as { name?: unknown; code?: unknown; status?: unknown; details?: { reason?: unknown } };
    if (rec.name === "AbortError" || rec.details?.reason === "CHAT_CANCELLED") {
      return {
        kind: "cancelled",
        message: "Request stopped. Your draft is still in the box.",
      };
    }
    if (rec.name === "TimeoutError" || rec.code === "TIMEOUT" || rec.details?.reason === "CHAT_TIMEOUT") {
      return {
        kind: "timeout",
        message: "The assistant took too long to respond. Your draft is still in the box.",
      };
    }
    if (rec.code === "UNAUTHENTICATED" || rec.code === "SESSION_EXPIRED" || rec.status === 401) {
      return {
        kind: "unauthenticated",
        message: "Your session could not be verified. Sign in again or click Send to retry.",
      };
    }
    if (rec.code === "VALIDATION_FAILED" || rec.status === 422) {
      return {
        kind: "invalid",
        message: "Keep your question under 1,000 characters and try again.",
      };
    }
    if (rec.code === "RATE_LIMITED" || rec.status === 429) {
      return {
        kind: "rate_limited",
        message: "Daily chat limit reached. Try again later or browse offline Concept Help.",
      };
    }
    if (rec.code === "UNAVAILABLE" || rec.status === 503) {
      return {
        kind: "unavailable",
        message: "Live chat is currently unavailable. You can browse offline Concept Help instead.",
      };
    }
  }

  return {
    kind: "failed",
    message: "Could not get a reply right now. Your draft is still in the box.",
  };
}
