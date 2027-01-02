const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://localhost:3000" });
for (const name of ["window", "document", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "KeyboardEvent", "localStorage", "DOMException"]) {
  Object.defineProperty(global, name, { configurable: true, value: dom.window[name] });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
HTMLElement.prototype.scrollTo = () => {};
Object.defineProperty(global, "navigator", {
  configurable: true,
  value: { userAgent: "jsdom", clipboard: { async writeText() {} } },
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
  exports: { __esModule: true, default: ({ children, ...props }) => h("a", props, children) },
};
require.cache[require.resolve("../src/components/auth/auth-provider.tsx")] = {
  exports: {
    useAuth: () => ({ user: { id: "synthetic-user", displayName: "Synth", email: "synth@example.test" }, status: "authed", signOut() {} }),
    initialsOf: () => "S",
  },
};

// Ephemeral isolated test server on random port (never port 5001).
let server;
let handler = async (_req, res) => {
  res.writeHead(404).end();
};

async function startTestServer() {
  server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bodyText = Buffer.concat(chunks).toString("utf8");
    const body = bodyText ? JSON.parse(bodyText) : undefined;
    await handler({ method: req.method, url: req.url, headers: req.headers, body }, res);
  });
  await new Promise((resolve) => server.listen(0, "localhost", resolve));
  const { port } = server.address();
  process.env.NEXT_PUBLIC_API_URL = `http://localhost:${port}/v1`;
}

let roots = [];
afterEach(async () => {
  const { setChatTransportForTests } = require("../src/lib/assistant-chat.ts");
  const { dropSession } = require("../src/lib/api/client.ts");
  setChatTransportForTests(null);
  dropSession();
  await act(async () => {
    for (const root of roots) root.unmount();
  });
  roots = [];
  document.body.innerHTML = "";
  localStorage.clear();
});

test("askAssistantChat prevents automatic 401 replay, forwards auth/cancellation, validates replies, and handles 401/422/429/503/malformed/network", async (t) => {
  await startTestServer();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { adoptSession } = require("../src/lib/api/client.ts");
  const { askAssistantChat } = require("../src/lib/api/ai-chat.ts");
  const { ApiError } = require("../src/lib/api/errors.ts");

  const session = {
    accessToken: "synthetic-token-1",
    user: { id: "synthetic-user", email: "synth@example.test", displayName: "Synth" },
  };
  adoptSession(session);

  // 1. 401 MUST NOT automatically replay POST /v1/ai/chat even if /auth/refresh succeeds.
  let chatPosts = 0;
  let refreshPosts = 0;
  handler = async (req, res) => {
    if (req.url === "/v1/ai/chat") {
      chatPosts += 1;
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Expired token" } }));
      return;
    }
    if (req.url === "/v1/auth/refresh") {
      refreshPosts += 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: { ...session, accessToken: "synthetic-token-2" } }));
      return;
    }
    res.writeHead(404).end();
  };

  await assert.rejects(
    () => askAssistantChat({ message: "What is p95?" }),
    (err) => err instanceof ApiError && err.status === 401,
  );
  assert.equal(chatPosts, 1, "chargeable POST /v1/ai/chat must NEVER replay automatically on 401");
  assert.equal(refreshPosts, 1, "session refresh may still run for the next explicit user action");

  // 2. Subsequent explicit call uses refreshed token and validates grounded reply envelope.
  let seenAuth = "";
  let seenBody = null;
  handler = async (req, res) => {
    seenAuth = req.headers.authorization;
    seenBody = req.body;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      data: {
        kind: "answer",
        answer: "p95 is the 95th percentile latency.",
        sources: [
          { id: "p95", title: "What is p95?", excerpt: "95% of requests complete at or below p95.", lesson: "/learn/p95" },
        ],
        followUps: ["Why does p95 spike under load?"],
      },
    }));
  };

  const reply = await askAssistantChat({ message: "  What is p95?  " });
  assert.equal(seenAuth, "Bearer synthetic-token-2");
  assert.deepEqual(seenBody, { message: "What is p95?" });
  assert.equal(reply.kind, "answer");
  assert.equal(reply.sources[0].lesson, "/learn/p95");

  // 3. 422, 429, 503 surface exact ApiError codes without auto-retry.
  for (const [status, code] of [[422, "VALIDATION_FAILED"], [429, "RATE_LIMITED"], [503, "UNAVAILABLE"]]) {
    let calls = 0;
    handler = async (_req, res) => {
      calls += 1;
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code, message: `Error ${status}` } }));
    };
    await assert.rejects(
      () => askAssistantChat({ message: "Test status" }),
      (err) => err instanceof ApiError && err.status === status && err.code === code,
    );
    assert.equal(calls, 1);
  }

  // 4. Malformed response fails runtime validation.
  handler = async (_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data: { kind: "unknown", answer: "" } }));
  };
  await assert.rejects(() => askAssistantChat({ message: "Malformed test" }), /Invalid assistant reply/);

  // 5. Cancellation forwards AbortSignal immediately.
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(() => askAssistantChat({ message: "Cancelled" }, ac.signal));

  // 6. Connected drawer + askAssistantChat exercises real HTTP envelope end-to-end.
  const { ThemeProvider } = require("next-themes");
  const { UiProvider } = require("../src/components/shell/ui-provider.tsx");
  const { setChatTransportForTests } = require("../src/lib/assistant-chat.ts");
  const origEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const { AppShell } = require("../src/components/shell/app-shell.tsx");
  process.env.NODE_ENV = origEnv;

  handler = async (req, res) => {
    const msg = req.body.message;
    const replyData = msg.includes("last saved run")
      ? {
          kind: "clarification",
          answer: "I can't see your saved results. Share the metric, value, units, and target.",
          sources: [],
          followUps: ["What is p95?", "When should I add a cache?"],
        }
      : {
          kind: "answer",
          answer: `Simulated backend answer for: ${msg}`,
          sources: [{ id: "queues", title: "Queues", excerpt: "Queues absorb short bursts.", lesson: "/learn/queues" }],
          followUps: ["How does it help during spikes?"],
        };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data: replyData }));
  };

  setChatTransportForTests((req, signal) => askAssistantChat(req, signal));

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      h(ThemeProvider, { attribute: "data-theme", storageKey: "sf-theme", defaultTheme: "light", enableSystem: false },
        h(UiProvider, null, h(AppShell, null, "Content"))),
    ),
  );

  const byLabel = (label) => container.querySelector(`[aria-label="${label}"]`);
  await act(async () => byLabel("StressForge Assistant").click());
  const setInput = async (v) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(byLabel("Draft a chat question"), v);
    byLabel("Draft a chat question").dispatchEvent(new Event("input", { bubbles: true }));
  });

  const waitForText = async (pattern) => {
    for (let i = 0; i < 40; i++) {
      if (pattern.test(container.textContent)) return;
      await act(async () => new Promise((r) => setTimeout(r, 25)));
    }
  };

  await setInput("When should I add a queue for slow email delivery?");
  await act(async () => byLabel("Send").click());
  await waitForText(/Simulated backend answer for: When should I add a queue for slow email delivery\?/);
  assert.match(container.textContent, /Simulated backend answer for: When should I add a queue for slow email delivery\?/);
  assert.equal(container.querySelector("a.ai-source-link").getAttribute("href"), "/learn/queues");

  await setInput("Why was my last saved run slow?");
  await act(async () => byLabel("Send").click());
  await waitForText(/I can't see your saved results/);
  assert.match(container.textContent, /I can't see your saved results/);
});
