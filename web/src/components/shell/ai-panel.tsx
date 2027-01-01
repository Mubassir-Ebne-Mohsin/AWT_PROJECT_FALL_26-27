"use client";

import { enterDrawer } from "@/lib/drawer-focus";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUi } from "@/components/shell/ui-provider";
import { Icon } from "@/components/ui/icon";
import { clearUnanswered, readUnanswered, recordUnanswered } from "@/lib/concept-help/unanswered";
import { CATEGORIES, ENTRIES, entryById, flatten, related, reply, type Category, type Entry } from "@/lib/concept-help";
import { ExplainDrawer } from "@/components/workspace/explain-panel";
import { useExplainView } from "@/lib/explain-store";
import { askAssistantChat, getAssistantChatStatus } from "@/lib/api/ai-chat";
import { getAccessToken } from "@/lib/api/client";

import {
  CHAT_MAX_MESSAGE_CHARS,
  CHAT_REQUEST_TIMEOUT_MS,
  STARTER_QUESTIONS,
  applySuggestionToDraft,
  buildChatHistory,
  classifyChatError,
  getChatTransportForTests,
  normalizeChatReply,
  type ChatErrorState,
  type ChatMessage,
  isValidLessonPath,
  type ChatTransport,
} from "@/lib/assistant-chat";

import { instantExchange, instantTopic, nearestTopics } from "@/lib/assistant-routing";

interface ChatController {
  draft: string;
  draftPreservedNotice: boolean;
  messages: ChatMessage[];
  pendingQuestion: string | null;
  busy: boolean;
  error: ChatErrorState | null;
  canSend: boolean;
  signedIn: boolean;
  quotaReached: boolean;
  showMatches: boolean;
  onTopicFollowUp: (topic: Entry) => void;
  onDraftChange: (text: string) => void;
  onPickSuggestion: (question: string) => void;
  onSubmit: (elaboration?: string) => void;
  onStop: () => void;
  onNewChat: () => void;
}

/** Keep conversation state in memory per signed-in account, separate from result and Concept Help drawers. */
export function AiPanel({ transport, signedIn = true }: { transport?: ChatTransport | null; signedIn?: boolean } = {}) {
  const { ui: { ai }, setUI } = useUi();
  const assistantOpen = !!ai && ai !== "explain";
  const [draft, setDraft] = useState("");
  const [draftEditedByUser, setDraftEditedByUser] = useState(false);
  const [draftPreservedNotice, setDraftPreservedNotice] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ChatErrorState | null>(null);
  const [serverReady, setServerReady] = useState(false);

  const busyRef = useRef(false);
  const activeControllerRef = useRef<AbortController | null>(null);
  const activeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingTextRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const msgSeqRef = useRef(0);

  const injectedTransport = transport === undefined ? getChatTransportForTests() : transport;
  const resolvedTransport = transport === null ? null : (injectedTransport ?? (serverReady ? askAssistantChat : null));
  const [showMatches, setShowMatches] = useState(false);
  const [limited, setLimited] = useState<{ transport: ChatTransport; until: number } | null>(null);
  const quotaReached = limited !== null && limited.transport === resolvedTransport;
  useEffect(() => {
    if (!limited) return;
    const timer = setTimeout(() => setLimited(null), Math.max(0, limited.until - Date.now()));
    return () => clearTimeout(timer);
  }, [limited]);
  const canSend = signedIn && resolvedTransport !== null && !quotaReached;

  useEffect(() => {
    if (!assistantOpen) { setServerReady(false); return; }
    if (!signedIn || transport !== undefined || injectedTransport !== null || !assistantOpen || !getAccessToken()) {
      return;
    }
    const controller = new AbortController();
    let active = true;
    void getAssistantChatStatus(controller.signal).then((status) => {
      if (active) setServerReady(status.ready === true);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [assistantOpen, signedIn, transport, injectedTransport]);

  const clearActiveRequest = () => {
    if (activeTimerRef.current !== null) {
      clearTimeout(activeTimerRef.current);
      activeTimerRef.current = null;
    }
    const controller = activeControllerRef.current;
    activeControllerRef.current = null;
    busyRef.current = false;
    pendingTextRef.current = null;
    controller?.abort();
  };

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
      clearActiveRequest();
    };
  }, []);

  const handleDraftChange = (next: string) => {
    setShowMatches(false);
    const bounded = next.slice(0, CHAT_MAX_MESSAGE_CHARS);
    setDraft(bounded);
    setDraftEditedByUser(bounded.trim().length > 0);
    if (draftPreservedNotice) setDraftPreservedNotice(false);
  };

  const handlePickSuggestion = (question: string) => {
    setShowMatches(false);
    const applied = applySuggestionToDraft(draft, question, draftEditedByUser);
    setDraft(applied.draft);
    setDraftEditedByUser(applied.editedByUser);
    setDraftPreservedNotice(applied.preserved);
  };

  const handleStop = () => {
    if (!busyRef.current) return;
    const savedDraft = pendingTextRef.current ?? "";
    requestSeqRef.current += 1;
    clearActiveRequest();
    setBusy(false);
    setPendingQuestion(null);
    setError(classifyChatError(null, true));
    if (savedDraft) {
      setDraft((current) => (current.trim().length > 0 ? current : savedDraft));
      setDraftEditedByUser(true);
    }
  };

  const handleNewChat = () => {
    requestSeqRef.current += 1;
    clearActiveRequest();
    setBusy(false);
    setPendingQuestion(null);
    setMessages([]);
    setShowMatches(false);
    setError(null);
    setDraft("");
    setDraftEditedByUser(false);
    setDraftPreservedNotice(false);
  };

  const addInstant = (topic: Entry, question: string) => {
    const pair = instantExchange(topic, question, ++msgSeqRef.current);
    setMessages(previous => [...previous, ...pair]);
    setError(null);
  };

  const handleTopicFollowUp = (topic: Entry) => {
    if (!canSend || busyRef.current) return;
    const last = messages.at(-1);
    if (last?.role !== "assistant" || !last.instant || last.sources[0]?.id !== topic.id) {
      addInstant(topic, topic.q[0]);
    }
    setUI({ ai: "chat", help: false });
  };

  const handleSubmit = (elaboration?: string) => {
    if (busyRef.current) return;
    const trimmed = (elaboration ?? draft).trim().slice(0, CHAT_MAX_MESSAGE_CHARS);
    if (!trimmed) return;

    const history = buildChatHistory(messages);
    const instant = instantTopic(trimmed, canSend ? history.length : 0);
    if (instant) {
      addInstant(instant, trimmed);
      setDraft("");
      setDraftEditedByUser(false);
      setDraftPreservedNotice(false);
      return;
    }
    if (!canSend || !resolvedTransport) {
      setShowMatches(true);
      return;
    }
    setShowMatches(false);
    const seq = ++requestSeqRef.current;
    const controller = new AbortController();

    busyRef.current = true;
    activeControllerRef.current = controller;
    pendingTextRef.current = trimmed;
    setBusy(true);
    setError(null);
    setDraftPreservedNotice(false);
    setPendingQuestion(trimmed);
    if (!elaboration) {
      setDraft("");
      setDraftEditedByUser(false);
    }

    activeTimerRef.current = setTimeout(() => {
      if (seq !== requestSeqRef.current) return;
      const savedDraft = pendingTextRef.current ?? trimmed;
      requestSeqRef.current += 1;
      clearActiveRequest();
      setBusy(false);
      setPendingQuestion(null);
      setError(classifyChatError(Object.assign(new Error("Request timed out"), { name: "TimeoutError" }), false));
      setDraft((current) => (current.trim().length > 0 ? current : savedDraft));
      setDraftEditedByUser(true);
    }, CHAT_REQUEST_TIMEOUT_MS);

    let requestPromise: Promise<unknown>;
    try {
      requestPromise = Promise.resolve(
        resolvedTransport(
          history.length > 0 ? { message: trimmed, history } : { message: trimmed },
          controller.signal,
        ),
      );
    } catch (syncError) {
      requestPromise = Promise.reject(syncError);
    }

    void requestPromise
      .then((rawReply) => {
        if (seq !== requestSeqRef.current) return;
        const normalized = normalizeChatReply(rawReply);
        clearActiveRequest();
        const userId = `u-${++msgSeqRef.current}`;
        const assistantId = `a-${++msgSeqRef.current}`;
        setBusy(false);
        setPendingQuestion(null);
        setMessages((prev) => [
          ...prev,
          { id: userId, role: "user", text: trimmed },
          {
            id: assistantId,
            role: "assistant",
            kind: normalized.kind,
            answer: normalized.answer,
            sources: normalized.sources,
            followUps: normalized.followUps,
          },
        ]);
      })
      .catch((caught) => {
        if (seq !== requestSeqRef.current) return;
        const savedDraft = pendingTextRef.current ?? trimmed;
        clearActiveRequest();
        setBusy(false);
        setPendingQuestion(null);
        const problem = classifyChatError(caught, false);
        setError(problem);
        if (problem.kind === "rate_limited" || problem.kind === "unavailable") {
          setShowMatches(true);
          if (problem.kind === "rate_limited") {
            const seconds = (caught as { details?: { retryAfterSeconds?: number } })?.details?.retryAfterSeconds;
            const until = seconds && Number.isSafeInteger(seconds) && seconds > 0
              ? Date.now() + Math.min(seconds, 86400) * 1000 : Date.now() + 86400000;
            setLimited({ transport: resolvedTransport, until });
          }
        }
        setDraft((current) => (current.trim().length > 0 ? current : savedDraft));
        setDraftEditedByUser(true);
      });
  };

  if (!ai) return null;
  if (ai === "explain") return <ResultPanel />;
  return (
      <ChatDrawer
        controller={{
          draft,
          draftPreservedNotice,
          messages,
          pendingQuestion,
          busy,
          error,
          canSend, signedIn, quotaReached, showMatches,
          onTopicFollowUp: handleTopicFollowUp,
          onDraftChange: handleDraftChange,
          onPickSuggestion: handlePickSuggestion,
          onSubmit: handleSubmit,
          onStop: handleStop,
          onNewChat: handleNewChat,
        }}
      />
    );
}

function ResultPanel() {
  const view = useExplainView();
  const { setUI } = useUi();
  useEffect(() => {
    if (!view) setUI({ ai: null });
  }, [view, setUI]);
  return view ? <ExplainDrawer view={view} /> : null;
}

function ChatDrawer({ controller }: { controller: ChatController }) {
  const drawerRef = useRef<HTMLElement>(null);
  const { ui: { ai }, setUI, openConceptHelp } = useUi();
  const request = ai && typeof ai === "object" ? ai : null;
  const screen = screenOf(usePathname());
  const alternatives = controller.showMatches ? nearestTopics(controller.draft, screen) : [];
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openerRef = useRef<HTMLElement | undefined>(undefined);
  useEffect(() => {
    if (request && !request.opener.closest(".ai-chat-drawer")) openerRef.current = request.opener;
    else if (!openerRef.current && document.activeElement instanceof HTMLElement) openerRef.current = document.activeElement;
    const target = request ? drawerRef.current?.querySelector<HTMLElement>(".assistant-browser h3, .assistant-browser input") ?? null : inputRef.current;
    return enterDrawer(target, openerRef.current);
  }, [request]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
  }, [controller.messages.length, controller.pendingQuestion, controller.error, controller.showMatches]);

  const handleCopy = async (id: string, answer: string) => {
    try {
      await navigator.clipboard.writeText(answer);
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const handleSuggestionClick = (question: string) => {
    controller.onPickSuggestion(question);
    inputRef.current?.focus();
  };

  const handleNewChatClick = () => {
    controller.onNewChat();
    setCopiedId(null);
    inputRef.current?.focus();
  };

  const isEmpty = controller.messages.length === 0 && !controller.pendingQuestion && !controller.showMatches;
  const showNewChat = !request && (controller.messages.length > 0 || controller.busy || controller.error !== null);
  const latestMessageId = controller.messages.at(-1)?.id ?? null;

  return (
    <aside ref={drawerRef} className="drawer ai-chat-drawer" aria-label="StressForge Assistant">
      <div className="drawer-h">
        <Icon n="navChat" s={21} />
        <h2 className="h3 grow">StressForge Assistant</h2>
        {showNewChat && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="New chat"
            onClick={handleNewChatClick}
          >
            New chat
          </button>
        )}
        <button type="button" className="btn btn-ghost icon btn-sm" aria-label="Close chat" onClick={() => setUI({ ai: null })}>
          <Icon n="x" />
        </button>
      </div>

      <div className="assistant-switch" role="group" aria-label="Assistant view">
        <button type="button" aria-pressed={!request} onClick={() => setUI({ ai: "chat", help: false })}>Ask</button>
        <button type="button" aria-pressed={!!request} onClick={event => openConceptHelp("browse", event.currentTarget)}>
          Browse topics
        </button>
      </div>
      {request ? (
        <TopicBrowser
          key={request.sequence}
          initial={request.topic === "browse" ? undefined : entryById(request.topic)}
          canAsk={controller.canSend && !controller.busy}
          onAsk={controller.onTopicFollowUp}
        />
      ) : (
      <>
      <div className="drawer-b" ref={bodyRef}>
        <div className="ai-msgs">
          {!controller.canSend && (
            <div className="note" id="chat-status" role="status">
              <Icon n="info" />
              <div>
                {controller.quotaReached ? "Daily chat limit reached." : controller.signedIn ? "Live chat is off." : "Sign in to use live chat."}
                {" "}Instant answers and Browse topics are available offline.
              </div>
            </div>
          )}

          {isEmpty && (
            <div className="stack ai-starters" aria-label="Suggested starter questions">
              <div className="small muted">Suggested questions</div>
              <div className="row tight">
                {STARTER_QUESTIONS.map((question) => (
                  <button
                    key={question}
                    type="button"
                    className="chip ai-followup"
                    onClick={() => handleSuggestionClick(question)}
                  >
                    {question}
                  </button>
                ))}
              </div>
            </div>
          )}

          {controller.messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="ai-msg user">
                <div className="who">You</div>
                <div className="body">{m.text}</div>
              </div>
            ) : (
              <div key={m.id} className="ai-msg assistant">
                <div className="who">
                  {m.instant ? "Concept Help · Instant" : m.kind === "clarification" ? "Clarification" : "AI Assistant · Grounded"}
                </div>
                {m.instant && <strong>{m.sources[0].title}</strong>}
                <div className="body">{m.answer}</div>
                {m.instant && controller.canSend && !controller.busy && m.id === latestMessageId && (
                  <div>
                    <button type="button" className="btn btn-sm" onClick={() => controller.onSubmit("Can you explain that in more detail with an example?")}>
                      Ask AI to elaborate
                    </button>
                  </div>
                )}
                <div className="row tight ai-msg-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm ai-action-btn"
                    aria-label="Copy answer"
                    onClick={() => void handleCopy(m.id, m.answer)}
                  >
                    <Icon n={copiedId === m.id ? "tick" : "copy"} s={13} />
                    <span>{copiedId === m.id ? "Copied" : "Copy answer"}</span>
                  </button>
                  <span role="status" className="small muted" aria-live="polite">
                    {copiedId === m.id ? "Answer copied." : ""}
                  </span>
                </div>

                {m.kind === "answer" && m.sources.length > 0 && (
                  <details className="ai-sources">
                    <summary className="ai-sources-toggle">
                      Sources ({m.sources.length})
                    </summary>
                    <ul className="ai-source-list">
                      {m.sources.map((source) => (
                        <li key={source.id} className="ai-source-item">
                          <div className="ai-source-title">{source.title}</div>
                          <p className="ai-source-excerpt">{source.excerpt}</p>
                          {source.lesson && (
                            <Link href={source.lesson} className="ai-source-link">
                              Read lesson
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {!controller.busy && m.id === latestMessageId && m.followUps.length > 0 && (
                  <div className="stack ai-followups" aria-label="Suggested follow-up questions">
                    <div className="small muted">Follow-up questions</div>
                    <div className="row tight">
                      {m.followUps.map((followUp) => (
                        <button
                          key={followUp}
                          type="button"
                          className="chip ai-followup"
                          onClick={() => handleSuggestionClick(followUp)}
                        >
                          {followUp}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ),
          )}

          {controller.pendingQuestion && (
            <>
              <div className="ai-msg user">
                <div className="who">You</div>
                <div className="body">{controller.pendingQuestion}</div>
              </div>
              <div className="ai-msg assistant" role="status" aria-live="polite">
                <div className="who">StressForge Assistant</div>
                <div className="body muted">Thinking…</div>
              </div>
            </>
          )}

          {controller.showMatches && (
            <section className="stack tight ai-alternatives" role="status">
              <strong>{alternatives.length ? "Closest Concept Help topics" : "Try another topic"}</strong>
              {alternatives.map(topic => (
                <button className="btn btn-sm" key={topic.id} type="button"
                  onClick={event => openConceptHelp(topic.id, event.currentTarget)}>
                  {topic.title}
                </button>
              ))}
              <button className="btn btn-ghost btn-sm" type="button" onClick={event => openConceptHelp("browse", event.currentTarget)}>
                Browse all topics
              </button>
            </section>
          )}
          {controller.error && (
            <div
              className="note"
              role={controller.error.kind === "cancelled" ? "status" : "alert"}
              aria-live={controller.error.kind === "cancelled" ? "polite" : "assertive"}
            >
              <Icon n={controller.error.kind === "cancelled" ? "info" : "alert"} />
              <div className="stack tight">
                <div>{controller.error.message}</div>
                {(controller.error.kind === "rate_limited" || controller.error.kind === "unavailable") && (
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={(event) => openConceptHelp("browse", event.currentTarget)}
                    >
                      <Icon n="navConcept" /> Open offline Concept Help
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="drawer-f stack">
        {controller.draftPreservedNotice && (
          <div role="status" aria-live="polite" className="small muted">
            Kept your current draft. Clear the box to insert a suggestion.
          </div>
        )}
        <form
          className="ai-input"
          onSubmit={(event) => {
            event.preventDefault();
            controller.onSubmit();
          }}
        >
          <input
            ref={inputRef}
            className="input"
            aria-label="Draft a chat question"
            aria-describedby={!controller.canSend ? "chat-status" : undefined}
            placeholder="Ask about StressForge…"
            maxLength={CHAT_MAX_MESSAGE_CHARS}
            value={controller.draft}
            onChange={(event) => controller.onDraftChange(event.target.value)}
          />
          {controller.busy ? (
            <button
              key="chat-stop-btn"
              type="button"
              className="btn btn-sm"
              aria-label="Stop"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                controller.onStop();
              }}
            >
              Stop
            </button>
          ) : (
            <button
              key="chat-send-btn"
              type="submit"
              className="btn btn-primary icon"
              aria-label="Send"
              disabled={!controller.draft.trim()}
            >
              <Icon n="send" />
            </button>
          )}
        </form>
        <div className="small muted">
          {controller.canSend
            ? "Instant answers are free. Follow-ups use AI. New chat resets the topic."
            : "Instant answers use no AI quota."}
        </div>
      </div>
      </>
      )}
    </aside>
  );
}

/** The workspace tab the drawer was opened from, so answers for that screen rank a little higher. */
function screenOf(pathname: string | null): string | undefined {
  const m = pathname?.match(/^\/designs\/[^/]+\/(edit|traffic|results|limits|history|notes)$/);
  return m ? `ws-${m[1]}` : undefined;
}

function Topics({ list, onPick, disabled }: { list: readonly Entry[]; onPick: (e: Entry) => void; disabled: boolean }) {
  return (
    <div className="row tight">
      {list.map((e) => (
        <button key={e.id} className="chip" onClick={() => onPick(e)} disabled={disabled}>
          {e.title}
        </button>
      ))}
    </div>
  );
}

/** The topic catalog stays local, including when the chat service is unavailable. */
function TopicBrowser({ initial, canAsk, onAsk }: {
  initial?: Entry;
  canAsk: boolean;
  onAsk: (entry: Entry) => void;
}) {
  const [topic, setTopic] = useState(initial);
  const [category, setCategory] = useState<Category | null>(null);
  const [query, setQuery] = useState("");
  const [unanswered, setUnanswered] = useState(() => readUnanswered());
  const [copied, setCopied] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const screen = screenOf(usePathname());
  const text = query.trim();
  const matches = text ? reply(text, screen) : null;
  const visible = matches ? (matches.entry ? [matches.entry, ...matches.also] : matches.also) : ENTRIES;
  const list = category ? visible.filter(e => e.category === category) : visible;
  const lesson = topic?.links?.find(link => isValidLessonPath(link.href));
  const choose = (entry: Entry | undefined) => {
    setTopic(entry);
    setCopied(false);
  };

  useEffect(() => {
    (topic ? heading.current : search.current)?.focus();
  }, [topic]);

  if (topic) return (
    <div className="drawer-b stack assistant-browser">
      <div className="row">
        <button className="btn btn-ghost btn-sm" onClick={() => choose(undefined)}>← All topics</button>
        <span className="small muted">Concept Help · Instant</span>
      </div>
      <h3 tabIndex={-1} ref={heading} className="h3">{topic.title}</h3>
      <div className="body">{flatten(topic)}</div>
      {lesson && <Link href={lesson.href} className="ai-source-link">Read lesson</Link>}
      {canAsk && <div><button className="btn btn-primary btn-sm" onClick={() => onAsk(topic)}>Ask AI a follow-up</button></div>}
      <div className="stack tight">
        <strong className="small">Related topics</strong>
        <Topics list={related(topic)} onPick={choose} disabled={false} />
      </div>
    </div>
  );

  return (
    <div className="drawer-b stack assistant-browser">
      <div className="small muted">Concept Help · {ENTRIES.length} topics · Instant, no AI quota</div>
      <form className="ai-input" onSubmit={event => {
        event.preventDefault();
        if (list[0] && matches?.kind === "answer") choose(list[0]);
        else if (text && matches?.kind === "fallback") setUnanswered(recordUnanswered(text));
      }}>
        <input type="search" className="input" aria-label="Search topics" placeholder="Search topics…" ref={search}
          maxLength={CHAT_MAX_MESSAGE_CHARS} value={query} onChange={e => setQuery(e.currentTarget.value)} />
        <select className="input" aria-label="Filter by category" value={category ?? ""}
          onChange={event => setCategory(CATEGORIES.find(c => c.id === event.target.value)?.id ?? null)}>
          <option value="">All categories</option>
          {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </form>
      {matches?.kind === "fallback" && <div className="small muted">No exact answer. Try a different phrase or check nearby topics.</div>}
      {!list.length && <button className="btn btn-sm" onClick={() => { setQuery(""); setCategory(null); search.current?.focus(); }}>Show all topics</button>}
      {unanswered.length > 0 && (
        <div className="stack tight" data-testid="unanswered-list">
          <div className="small muted">Unanswered searches · saved in this browser only, nothing is sent.</div>
          <ul>{unanswered.map(q => <li key={q}>{q}</li>)}</ul>
          <div className="row tight">
            <button className="chip" onClick={async () => {
              try { await navigator.clipboard.writeText(unanswered.join("\n")); setCopied(true); }
              catch { setCopied(false); }
            }}>{copied ? "Copied" : "Copy this list"}</button>
            <button className="chip" onClick={() => { clearUnanswered(); setUnanswered([]); setCopied(false); }}>Clear this list</button>
          </div>
        </div>
      )}
      <div className="stack tight">
        {list.map(entry => (
          <button key={entry.id} type="button" className="assistant-topic" onClick={() => choose(entry)}>
            <strong>{entry.title}</strong>
            <span className="small muted">{entry.q[0]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
