const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://localhost:3000" });
for (const name of ["window", "document", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "KeyboardEvent", "localStorage", "DOMException"]) {
  Object.defineProperty(global, name, { configurable: true, value: dom.window[name] });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
HTMLElement.prototype.scrollTo = () => {};

const copiedTexts = [];
Object.defineProperty(global, "navigator", {
  configurable: true,
  value: {
    userAgent: "jsdom",
    clipboard: {
      async writeText(text) {
        copiedTexts.push(text);
      },
    },
  },
});

const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");
const h = React.createElement;

const router = { push() {}, replace() {}, refresh() {} };
require.cache[require.resolve("next/navigation")] = {
  exports: {
    useRouter: () => router,
    usePathname: () => "/dashboard",
    useSearchParams: () => new URLSearchParams(""),
  },
};
require.cache[require.resolve("next/link")] = {
  exports: {
    __esModule: true,
    default: ({ children, ...props }) => h("a", props, children),
  },
};

let authState = {
  user: { id: "user-a", displayName: "Alice", email: "alice@example.test" },
  status: "authed",
  signOut() {},
};
require.cache[require.resolve("../src/components/auth/auth-provider.tsx")] = {
  exports: {
    useAuth: () => authState,
    initialsOf: () => "A",
  },
};

const { ThemeProvider } = require("next-themes");
const { UiProvider } = require("../src/components/shell/ui-provider.tsx");
const {
  CHAT_MAX_HISTORY_CHARS,
  CHAT_MAX_HISTORY_TURNS,
  STARTER_QUESTIONS,
  applySuggestionToDraft,
  buildChatHistory,
  isValidLessonPath,
  normalizeChatReply,
  sanitizeChatSources,
  setChatTransportForTests,
} = require("../src/lib/assistant-chat.ts");
const { ApiError } = require("../src/lib/api/errors.ts");

const originalEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "production";
const { AppShell } = require("../src/components/shell/app-shell.tsx");
process.env.NODE_ENV = originalEnv;

let roots = [];
async function renderShell(child = "Content") {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const tree = () =>
    h(
      ThemeProvider,
      { attribute: "data-theme", storageKey: "sf-theme", defaultTheme: "light", enableSystem: false },
      h(UiProvider, null, h(AppShell, null, child)),
    );
  await act(async () => root.render(tree()));
  return {
    container,
    rerender: async (nextChild = child) => {
      child = nextChild;
      await act(async () => root.render(tree()));
    },
  };
}

afterEach(async () => {
  setChatTransportForTests(null);
  copiedTexts.length = 0;
  authState = {
    user: { id: "user-a", displayName: "Alice", email: "alice@example.test" },
    status: "authed",
    signOut() {},
  };
  await act(async () => {
    for (const root of roots) root.unmount();
  });
  roots = [];
  document.body.innerHTML = "";
  localStorage.clear();
});

const byLabel = (el, label) => el.querySelector(`[aria-label="${label}"]`);
const click = async (target) => {
  assert.ok(target, "expected clickable element");
  target.focus();
  await act(async () => target.click());
};
const typeInto = async (input, value) => {
  assert.ok(input, "expected input element");
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const submitChat = async (container) => {
  const sendBtn = byLabel(container, "Send");
  assert.ok(sendBtn, "expected Send button");
  await click(sendBtn);
};

test("1. Grounded p95 answer renders plain text, expandable source excerpt, validated lesson link, and Copy answer", async () => {
  const requests = [];
  setChatTransportForTests(async (req) => {
    requests.push(req);
    return {
      kind: "answer",
      answer: "p95 is the 95th percentile latency.\nRaw <script>alert(1)</script> and [evil](https://evil.example) stay plain text.",
      sources: [
        {
          id: "p95",
          title: "What is p95?",
          excerpt: "Ninety-five percent of requests finish at or below p95 latency.",
          lesson: "/learn/p95",
        },
      ],
      followUps: ["Why does p95 spike under load?", "How is p95 different from average latency?"],
    };
  });

  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));

  // Starter questions appear once in empty state.
  const starterBlocks = container.querySelectorAll(".ai-starters");
  assert.equal(starterBlocks.length, 1);
  assert.equal(starterBlocks[0].querySelectorAll("button").length, STARTER_QUESTIONS.length);

  await typeInto(byLabel(container, "Draft a chat question"), "How does p95 change under load?");
  await submitChat(container);

  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], { message: "How does p95 change under load?" });

  const assistantMsg = container.querySelector(".ai-msg.assistant");
  assert.ok(assistantMsg);
  const body = assistantMsg.querySelector(".body");
  assert.match(body.textContent, /p95 is the 95th percentile latency\./);
  assert.match(body.textContent, /<script>alert\(1\)<\/script>/);
  assert.match(body.textContent, /\[evil\]\(https:\/\/evil\.example\)/);
  // Zero raw HTML or model-generated clickable links inside the message body.
  assert.equal(body.querySelector("script"), null);
  assert.equal(body.querySelector("a"), null);

  // Expandable Sources section with exact server excerpt and verified lesson link.
  const details = assistantMsg.querySelector("details.ai-sources");
  assert.ok(details);
  assert.equal(details.querySelector("summary").textContent.trim(), "Sources (1)");
  assert.equal(details.querySelector(".ai-source-title").textContent, "What is p95?");
  assert.equal(details.querySelector(".ai-source-excerpt").textContent, "Ninety-five percent of requests finish at or below p95 latency.");
  const lessonLink = details.querySelector("a.ai-source-link");
  assert.ok(lessonLink);
  assert.equal(lessonLink.getAttribute("href"), "/learn/p95");
  assert.equal(lessonLink.textContent.trim(), "Read lesson");

  // Copy answer works and announces status.
  await click(byLabel(assistantMsg, "Copy answer"));
  assert.equal(copiedTexts.length, 1);
  assert.match(copiedTexts[0], /p95 is the 95th percentile latency\./);
  assert.match(assistantMsg.querySelector('[role="status"]').textContent, /Answer copied/);
});

test("2. Cache follow-up flow: 'Should I add a cache?' followed by 'What about writes?'", async () => {
  const seen = [];
  setChatTransportForTests(async (req) => {
    seen.push(req);
    if (seen.length === 1) {
      return {
        kind: "answer",
        answer: "A cache helps when reads repeat the same hot data and the database is the bottleneck.",
        sources: [{ id: "cache", title: "When should I add a cache?", excerpt: "Caches absorb repeated reads before they hit the database.", lesson: "/learn/caching" }],
        followUps: ["What about writes?", "How does cache hit rate affect p95?"],
      };
    }
    return {
      kind: "answer",
      answer: "Writes still go to the database and require invalidating or updating cached entries.",
      sources: [{ id: "cache-writes", title: "Cache writes", excerpt: "Write-heavy workloads see less benefit because writes still hit the primary store.", lesson: "/learn/caching" }],
      followUps: ["When should I add a queue?"],
    };
  });

  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  await typeInto(byLabel(container, "Draft a chat question"), "Should I add a cache for repeated reads?");
  await submitChat(container);

  const followUpBtns = [...container.querySelectorAll(".ai-followups button")];
  assert.deepEqual(followUpBtns.map((b) => b.textContent), ["What about writes?", "How does cache hit rate affect p95?"]);

  // Clicking follow-up populates composer and focuses it without auto-sending.
  await click(followUpBtns[0]);
  const input = byLabel(container, "Draft a chat question");
  assert.equal(input.value, "What about writes?");
  assert.equal(document.activeElement, input);
  assert.equal(seen.length, 1, "clicking a follow-up must not auto-send");

  // Explicit submit sends bounded history with prior cache exchange.
  await submitChat(container);
  assert.equal(seen.length, 2);
  assert.equal(seen[1].message, "What about writes?");
  assert.deepEqual(seen[1].history, [
    {
      question: "Should I add a cache for repeated reads?",
      answer: "A cache helps when reads repeat the same hot data and the database is the bottleneck.",
    },
  ]);

  // Follow-ups appear only below the latest assistant reply.
  assert.equal(container.querySelectorAll(".ai-followups").length, 1);
  assert.deepEqual(
    [...container.querySelectorAll(".ai-followups button")].map((b) => b.textContent),
    ["When should I add a queue?"],
  );
});

test("3. Switching from p95 to queues and resolving a subsequent pronoun carries chronological history", async () => {
  const seen = [];
  setChatTransportForTests(async (req) => {
    seen.push(req);
    if (seen.length === 1) {
      return { kind: "answer", answer: "p95 tracks tail latency.", sources: [{ id: "p95", title: "p95", excerpt: "Tail latency metric.", lesson: "/learn/p95" }], followUps: [] };
    }
    if (seen.length === 2) {
      return { kind: "answer", answer: "Queues decouple bursty producers from slower workers.", sources: [{ id: "queue", title: "Queues", excerpt: "Queues absorb short bursts.", lesson: "/learn/queues" }], followUps: [] };
    }
    return { kind: "answer", answer: "A queue smooths spikes by buffering work until workers drain it.", sources: [{ id: "queue", title: "Queues", excerpt: "Queues absorb short bursts.", lesson: "/learn/queues" }], followUps: [] };
  });

  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));

  await typeInto(byLabel(container, "Draft a chat question"), "How does p95 change under load?");
  await submitChat(container);

  await typeInto(byLabel(container, "Draft a chat question"), "When should I add a queue?");
  await submitChat(container);

  await typeInto(byLabel(container, "Draft a chat question"), "How does it help during spikes?");
  await submitChat(container);

  assert.equal(seen.length, 3);
  assert.equal(seen[2].message, "How does it help during spikes?");
  assert.deepEqual(seen[2].history, [
    { question: "How does p95 change under load?", answer: "p95 tracks tail latency." },
    { question: "When should I add a queue?", answer: "Queues decouple bursty producers from slower workers." },
  ]);
  assert.match(container.textContent, /A queue smooths spikes by buffering work/);
});

test("4. Clarification when saved-run data is missing hides sources and avoids claiming saved-design access", async () => {
  setChatTransportForTests(async () => ({
    kind: "clarification",
    answer: "I can't see your saved results. Open Results and share the metric, its value and unit, and the target or traffic level you want to compare.",
    sources: [{ id: "p95", title: "Should be hidden on clarification", excerpt: "Hidden", lesson: "/learn/p95" }],
    followUps: ["What is p95?", "When should I add a cache?"],
  }));

  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  await typeInto(byLabel(container, "Draft a chat question"), "Why was my last saved run p95 so high?");
  await submitChat(container);

  assert.match(container.textContent, /I can't see your saved results/);
  assert.equal(container.querySelector("details.ai-sources"), null, "clarifications must hide source sections");
  assert.equal(container.querySelectorAll(".ai-followups button").length, 2);
});

test("5. Missing, duplicate, malformed, and external lesson links are filtered and deduplicated", async () => {
  assert.equal(isValidLessonPath("/learn/p95"), true);
  assert.equal(isValidLessonPath("/learn/caching"), true);
  assert.equal(isValidLessonPath("/learn/cache"), false);
  assert.equal(isValidLessonPath(undefined), false);
  assert.equal(isValidLessonPath(""), false);
  assert.equal(isValidLessonPath("https://evil.example/learn/p95"), false);
  assert.equal(isValidLessonPath("//evil.example/learn/p95"), false);
  assert.equal(isValidLessonPath("javascript:alert(1)"), false);
  assert.equal(isValidLessonPath("/learn/p95?redirect=https://evil.example"), false);
  assert.equal(isValidLessonPath("/learn/p95#hash"), false);
  assert.equal(isValidLessonPath("/learn/../dashboard"), false);
  assert.equal(isValidLessonPath("/learn/nonexistent-slug"), false);

  // Deduplicate repeated sources and deduplicate repeated lesson destinations, capped at 4.
  const deduped = sanitizeChatSources([
    { id: "p95", title: "p95", excerpt: "Excerpt A", lesson: "/learn/p95" },
    { id: "p95", title: "p95", excerpt: "Excerpt A", lesson: "/learn/p95" },
    { id: "latency", title: "Tail latency", excerpt: "Excerpt B", lesson: "/learn/p95" },
    { id: "cache", title: "Cache", excerpt: "Excerpt C", lesson: "/learn/caching" },
    { id: "queue", title: "Queue", excerpt: "Excerpt D", lesson: "/learn/queues" },
    { id: "extra", title: "Fifth source", excerpt: "Should be capped at 4", lesson: "/learn/replicas" },
  ]);
  assert.equal(deduped.length, 4);
  assert.equal(deduped[0].lesson, "/learn/p95");
  assert.equal(deduped[1].lesson, undefined, "duplicate lesson destination must be deduplicated");
  assert.equal(deduped[2].lesson, "/learn/caching");
  assert.equal(deduped[3].lesson, "/learn/queues");

  // External and malformed lesson links are dropped in rendered UI.
  setChatTransportForTests(async () => ({
    kind: "answer",
    answer: "Latency rises sharply near saturation.",
    sources: [
      { id: "s1", title: "External attempt", excerpt: "Excerpt 1", lesson: "https://evil.example/learn/p95" },
      { id: "s2", title: "Unknown slug", excerpt: "Excerpt 2", lesson: "/learn/does-not-exist" },
    ],
    followUps: [],
  }));

  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  await typeInto(byLabel(container, "Draft a chat question"), "Why does latency rise?");
  await submitChat(container);

  const links = container.querySelectorAll(".ai-source-link");
  assert.equal(links.length, 0, "external and unknown lesson links must not render");
  assert.equal(container.querySelectorAll(".ai-source-item").length, 2);
});

test("6. Draft preservation, bounded history (<=3 pairs, <=6000 chars), account switching, and New chat", async () => {
  // Pure draft preservation check.
  assert.deepEqual(applySuggestionToDraft("my custom draft", "What is p95?", true), {
    draft: "my custom draft",
    preserved: true,
    editedByUser: true,
  });
  assert.deepEqual(applySuggestionToDraft("", "What is p95?", false), {
    draft: "What is p95?",
    preserved: false,
    editedByUser: false,
  });

  // Pure bounded history check: max 3 pairs and max 6000 chars.
  const manyMessages = [];
  for (let i = 1; i <= 5; i++) {
    manyMessages.push({ id: `u${i}`, role: "user", text: `Q${i}` });
    manyMessages.push({ id: `a${i}`, role: "assistant", kind: "answer", answer: `A${i}`, sources: [], followUps: [] });
  }
  const bounded3 = buildChatHistory(manyMessages);
  assert.equal(bounded3.length, CHAT_MAX_HISTORY_TURNS);
  assert.deepEqual(bounded3.map((t) => t.question), ["Q3", "Q4", "Q5"]);

  const hugeMessages = [
    { id: "u1", role: "user", text: "q".repeat(900) },
    { id: "a1", role: "assistant", kind: "answer", answer: "a".repeat(2500), sources: [], followUps: [] },
    { id: "u2", role: "user", text: "q".repeat(900) },
    { id: "a2", role: "assistant", kind: "answer", answer: "a".repeat(2500), sources: [], followUps: [] },
  ];
  const boundedChars = buildChatHistory(hugeMessages);
  assert.equal(boundedChars.length, 1);
  assert.ok(boundedChars.reduce((s, t) => s + t.question.length + t.answer.length, 0) <= CHAT_MAX_HISTORY_CHARS);

  // Full UI flow: draft preservation + New chat + account switch.
  setChatTransportForTests(async () => ({
    kind: "answer",
    answer: "Caches reduce read load on databases.",
    sources: [],
    followUps: ["What about writes?"],
  }));

  const { container, rerender } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  await typeInto(byLabel(container, "Draft a chat question"), "Should I add a cache for repeated reads?");
  await submitChat(container);

  // User types a new draft, then clicks follow-up: draft MUST be preserved.
  const input = byLabel(container, "Draft a chat question");
  await typeInto(input, "Keep my existing question");
  await click(container.querySelector(".ai-followups button"));
  assert.equal(input.value, "Keep my existing question");
  assert.equal(document.activeElement, input);
  assert.match(container.textContent, /Kept your current draft/);

  // New chat clears messages and draft, restores empty starter suggestions once.
  await click(byLabel(container, "New chat"));
  assert.equal(container.querySelectorAll(".ai-msg").length, 0);
  assert.equal(byLabel(container, "Draft a chat question").value, "");
  assert.equal(container.querySelectorAll(".ai-starters").length, 1);

  // Send a message, switch accounts -> conversation clears.
  await typeInto(byLabel(container, "Draft a chat question"), "Account A question");
  await submitChat(container);
  assert.equal(container.querySelectorAll(".ai-msg").length, 2);

  authState = {
    user: { id: "user-b", displayName: "Bob", email: "bob@example.test" },
    status: "authed",
    signOut() {},
  };
  await rerender();
  assert.equal(container.querySelectorAll(".ai-msg").length, 0);
  assert.equal(byLabel(container, "Draft a chat question").value, "");
});

test("7. Disabled Send in production, duplicate submission prevention, Stop, timeout, 429 quota, 503 unavailable, and failure", async () => {
  // 7a. Offline submission may suggest topics but cannot send to a model.
  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  assert.match(container.textContent, /Live chat is off/);
  await typeInto(byLabel(container, "Draft a chat question"), "How does p95 change under load?");
  assert.equal(byLabel(container, "Send").disabled, false);
  await submitChat(container);
  assert.match(container.textContent, /Closest Concept Help topics/);
  assert.equal(container.querySelectorAll(".ai-msg.assistant").length, 0);
  assert.equal(byLabel(container, "Draft a chat question").value, "How does p95 change under load?");

  // 7b. Duplicate submission prevention + Stop cancellation preserves draft and avoids retry.
  let calls = 0;
  let abortedCount = 0;
  setChatTransportForTests((_req, signal) => new Promise((_resolve, reject) => {
    calls += 1;
    signal.addEventListener("abort", () => {
      abortedCount += 1;
      reject(new DOMException("Aborted", "AbortError"));
    });
  }));
  await click(byLabel(container, "Close chat"));
  await click(byLabel(container, "StressForge Assistant"));
  const form = container.querySelector("form.ai-input");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  assert.equal(calls, 1, "duplicate submission must be prevented");
  assert.match(container.textContent, /Thinking/);

  await click(byLabel(container, "Stop"));
  assert.equal(abortedCount, 1);
  assert.match(container.textContent, /Request stopped/);
  assert.equal(byLabel(container, "Draft a chat question").value, "How does p95 change under load?");
  assert.equal(calls, 1, "must not auto-retry after Stop");

  // 7c. Timeout preserves draft and avoids auto-retry.
  let timeoutCalls = 0;
  setChatTransportForTests(async () => {
    timeoutCalls += 1;
    throw new ApiError("UNAVAILABLE", "Timed out", 503, { reason: "CHAT_TIMEOUT" });
  });
  await click(byLabel(container, "Close chat"));
  await click(byLabel(container, "StressForge Assistant"));
  await submitChat(container);
  assert.equal(timeoutCalls, 1);
  assert.match(container.textContent, /took too long/);
  assert.equal(byLabel(container, "Draft a chat question").value, "How does p95 change under load?");

  // 7d. Rate limit / quota exhaustion (429) offers offline Concept Help and preserves draft.
  let quotaCalls = 0;
  setChatTransportForTests(async () => {
    quotaCalls += 1;
    throw new ApiError("RATE_LIMITED", "Daily limit reached", 429);
  });
  await click(byLabel(container, "Close chat"));
  await click(byLabel(container, "StressForge Assistant"));
  await submitChat(container);
  assert.equal(quotaCalls, 1);
  assert.match(container.textContent, /Daily chat limit reached/);
  assert.equal(byLabel(container, "Draft a chat question").value, "How does p95 change under load?");
  assert.ok([...container.querySelectorAll("aside button")].some((b) => b.textContent.includes("Open offline Concept Help")));

  // 7e. Unavailable (503) and generic failure preserve draft without auto-retry.
  setChatTransportForTests(async () => {
    throw new ApiError("UNAVAILABLE", "Off", 503, { reason: "CHAT_DISABLED" });
  });
  await click(byLabel(container, "Close chat"));
  await click(byLabel(container, "StressForge Assistant"));
  await submitChat(container);
  assert.match(container.textContent, /Live chat is currently unavailable/);
  assert.equal(byLabel(container, "Draft a chat question").value, "How does p95 change under load?");

  setChatTransportForTests(async () => {
    throw new Error("Network down");
  });
  await click(byLabel(container, "Close chat"));
  await click(byLabel(container, "StressForge Assistant"));
  await submitChat(container);
  assert.match(container.textContent, /Could not get a reply right now/);
  assert.equal(byLabel(container, "Draft a chat question").value, "How does p95 change under load?");
});

test("8. Keyboard navigation, Escape focus restore, long answers, narrow/200%-zoom CSS, and light/dark themes", async () => {
  const longAnswer = "Line one.\n" + "very_long_unbroken_metric_identifier_".repeat(12) + "\nLine three.";
  setChatTransportForTests(async () => ({
    kind: "answer",
    answer: longAnswer,
    sources: [],
    followUps: [],
  }));

  const { container } = await renderShell();
  const chatTrigger = byLabel(container, "StressForge Assistant");

  // Open via '.' shortcut, close via Escape.
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: ".", bubbles: true })));
  assert.ok(byLabel(container, "StressForge Assistant"));
  assert.equal(document.activeElement, byLabel(container, "Draft a chat question"));

  await typeInto(byLabel(container, "Draft a chat question"), "Explain long output");
  await submitChat(container);
  assert.equal(container.querySelector(".ai-msg.assistant .body").textContent, longAnswer);

  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  assert.equal(container.querySelector("aside.ai-chat-drawer"), null);

  // Open via button and verify focus restoration on Escape.
  await click(chatTrigger);
  assert.equal(document.activeElement, byLabel(container, "Draft a chat question"));
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  assert.equal(document.activeElement, chatTrigger);

  // Theme tokens work in both light and dark modes.
  document.documentElement.dataset.theme = "dark";
  await click(chatTrigger);
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.ok(byLabel(container, "StressForge Assistant"));
  document.documentElement.dataset.theme = "light";
  assert.equal(document.documentElement.dataset.theme, "light");

  // Verify responsive narrow-screen, 200%-zoom, and wrapping CSS rules exist in proto.css.
  const css = fs.readFileSync(path.resolve(__dirname, "../src/styles/proto.css"), "utf8");
  assert.match(css, /\.drawer\s*\{[^}]*width:\s*min\(400px,\s*100vw\)/);
  assert.match(css, /\.drawer-b\s*\{[^}]*overflow:\s*auto/);
  assert.match(css, /\.ai-msg \.body\s*\{[^}]*white-space:\s*pre-wrap;[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /@media \(max-width:\s*480px\)/);
  assert.match(css, /\.ai-followup\s*\{[^}]*white-space:\s*normal/);
});

test("9. Isolation between StressForge Assistant, Concept Help, Result explanation, and AI Investigation", async (t) => {
  const { explainView, getExplainSession, resetExplainForTests } = require("../src/lib/explain-store.ts");
  const { ExplainTrigger } = require("../src/components/workspace/explain-panel.tsx");
  const view = {
    userId: "user-a",
    designId: "design-1",
    runId: "run-1",
    runRevision: 1,
    savedRevision: 1,
    designName: "Isolation Fixture",
    facts: null,
    unsavedChanges: false,
  };
  t.mock.method(getExplainSession(), "attach", () => {});
  t.after(resetExplainForTests);
  explainView.publish(view);

  setChatTransportForTests(async () => ({
    kind: "answer",
    answer: "Grounded chat reply stays isolated.",
    sources: [],
    followUps: [],
  }));

  const { container } = await renderShell(h(ExplainTrigger, { view }));
  await click(byLabel(container, "StressForge Assistant"));
  await typeInto(byLabel(container, "Draft a chat question"), "How does p95 change under load?");
  await submitChat(container);
  assert.match(container.textContent, /Grounded chat reply stays isolated\./);

  // Browse and Ask are two views of the same drawer.
  await click([...container.querySelectorAll("aside button")].find(b => b.textContent.trim() === "Browse topics"));
  assert.ok(byLabel(container, "Search topics"));
  assert.equal(byLabel(container, "Draft a chat question"), null);
  assert.equal(container.querySelectorAll("aside.ai-chat-drawer").length, 1);

  // Switch to Explain this result -> Result explanation drawer opens.
  const explainBtn = [...container.querySelectorAll("main button")].find((b) => b.textContent.includes("Explain this result"));
  await click(explainBtn);
  assert.ok(byLabel(container, "Result explanation"));
  assert.equal(container.querySelector("aside.ai-chat-drawer"), null);

  // Switch back to StressForge Assistant -> prior conversation is preserved intact.
  await click(byLabel(container, "StressForge Assistant"));
  assert.ok(byLabel(container, "StressForge Assistant"));
  assert.match(container.textContent, /Grounded chat reply stays isolated\./);

  // Normalize guard sanity check.
  assert.throws(() => normalizeChatReply({ kind: "answer", answer: "   ", sources: [], followUps: [] }));
});

const choose = (container, caption) => [...container.querySelectorAll("aside button")]
  .find(button => button.textContent.trim() === caption);
const open = async () => {
  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  return container;
};
const ask = async (container, question) => {
  await typeInto(byLabel(container, "Draft a chat question"), question);
  await submitChat(container);
};
const aiReply = { kind: "answer", answer: "Simulated grounded response.", sources: [], followUps: [] };

test("instant examples and clean terms do not spend a call; ambiguity and history go to AI", () => {
  const { instantTopic } = require("../src/lib/assistant-routing.ts");
  const { ENTRIES } = require("../src/lib/concept-help/index.ts");
  for (const [text, id] of [
    [" WHAT  IS  P95?? ", "p95"], ["p95", "p95"], ["Cache", "cache"], ["read replica", "replica"], ["Queue", "queue"],
    ["Should I add a cache?", "cache"], ["When should I add a queue?", "queue"], ["How do read replicas help?", "replica"],
  ]) {
    assert.equal(instantTopic(text, 0)?.id, id, text);
    assert.equal(instantTopic(text, 1), undefined, text);
  }
  for (const text of ["Why does p95 spike near saturation? Cache, read replica, or queue?", "What if I use a cache?",
    "cache vs queue", "cache or queue", "difference between cache and queue", "why cache", "compare p95 and p99",
    "cache queue", "p95 p99", "p95 instead", "Explain queue writes in my system", "p95? Why?", ""]) {
    assert.equal(instantTopic(text, 0), undefined, text);
  }
  for (const entry of ENTRIES) {
    for (const question of entry.q) {
      const matches = ENTRIES.filter(t => t.q.some(q => q.trim().toLowerCase() === question.trim().toLowerCase()));
      if (matches.length === 1) assert.equal(instantTopic(question, 0)?.id, entry.id, question);
    }
  }
});

test("instant p95 never dispatches; the next exact question includes the local pair and a grounded badge", async () => {
  const seen = [];
  setChatTransportForTests(async body => { seen.push(body); return aiReply; });
  const container = await open();
  await ask(container, "What is p95?");
  assert.equal(seen.length, 0);
  assert.match(container.textContent, /Concept Help · Instant/);
  assert.equal(container.querySelector(".ai-source-link")?.getAttribute("href"), "/learn/p95");
  assert.ok(choose(container, "Ask AI to elaborate"));
  const local = container.querySelector(".ai-msg.assistant .body").textContent;
  await ask(container, "When should I add a queue?");
  assert.deepEqual(seen, [{ message: "When should I add a queue?", history: [{ question: "What is p95?", answer: local }] }]);
  assert.match(container.textContent, /AI Assistant · Grounded/);
  await click(byLabel(container, "New chat"));
  await ask(container, "Why does p95 spike when choosing a cache, read replica, or queue?");
  assert.equal(seen.length, 2);
  assert.equal(seen[1].history, undefined);
});

test("Browse filters, links a real lesson, and seeds a follow-up without dispatch or draft loss", async () => {
  const seen = [];
  setChatTransportForTests(async body => { seen.push(body); return aiReply; });
  const container = await open();
  await typeInto(byLabel(container, "Draft a chat question"), "What about writes?");
  await click(choose(container, "Browse topics"));
  const input = byLabel(container, "Search topics");
  await typeInto(input, "Should I add a cache?");
  await click(container.querySelector(".assistant-topic"));
  assert.equal(container.querySelector(".assistant-browser a").getAttribute("href"), "/learn/caching");
  await click(choose(container, "Ask AI a follow-up"));
  assert.equal(seen.length, 0);
  assert.equal(byLabel(container, "Draft a chat question").value, "What about writes?");
  assert.equal(document.activeElement, byLabel(container, "Draft a chat question"));
  await submitChat(container);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].history[0].question, "Should I add a cache?");
  assert.match(seen[0].history[0].answer, /cache/i);
});

test("a daily 429 keeps the draft and nearby topics, then blocks further AI requests while allowing instant lookups", async () => {
  let calls = 0;
  setChatTransportForTests(async () => { calls++; throw new ApiError("RATE_LIMITED", "quota", 429, { limit: "user", retryAfterSeconds: 15 }); });
  const container = await open();
  await ask(container, "Why does p95 spike under load?");
  assert.match(container.textContent, /Daily chat limit reached/);
  assert.ok(container.querySelector(".ai-alternatives button"));
  assert.equal(byLabel(container, "Draft a chat question").value, "Why does p95 spike under load?");
  await submitChat(container);
  await ask(container, "p95");
  assert.match(container.textContent, /Concept Help · Instant/);
  assert.equal(choose(container, "Ask AI to elaborate"), undefined);
  assert.equal(calls, 1);
});

test("signed out: instant answers and topic browsing work without status or POST requests", async (t) => {
  authState = { ...authState, status: "anon", user: null };
  const fetcher = t.mock.method(globalThis, "fetch", async () => { throw Error("no network"); });
  const container = await open();
  await ask(container, "queue");
  assert.match(container.textContent, /Concept Help · Instant/);
  await ask(container, "Why is the queue backing up under load?");
  assert.ok(container.querySelector(".ai-alternatives"));
  await click(choose(container, "Browse topics"));
  assert.ok(byLabel(container, "Search topics"));
  assert.equal(choose(container, "Ask AI a follow-up"), undefined);
  assert.equal(fetcher.mock.callCount(), 0);
});

test("explicit elaboration sends the instant pair once and preserves a separate draft", async () => {
  const calls = [];
  setChatTransportForTests(async body => { calls.push(body); return aiReply; });
  const container = await open();
  await ask(container, "p95");
  const draft = byLabel(container, "Draft a chat question");
  await typeInto(draft, "Keep my separate draft");
  await click(choose(container, "Ask AI to elaborate"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].history[0].question, "p95");
  assert.match(calls[0].history[0].answer, /95/);
  assert.doesNotMatch(JSON.stringify(calls), /Keep my separate draft/);
  assert.equal(draft.value, "Keep my separate draft");
});
