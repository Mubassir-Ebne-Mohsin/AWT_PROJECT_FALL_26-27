const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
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
let authState = {
  user: { id: "user-a", displayName: "Alice", email: "alice@example.test" },
  status: "authed",
  signOut() {},
};
require.cache[require.resolve("../src/components/auth/auth-provider.tsx")] = {
  exports: { useAuth: () => authState, initialsOf: () => "A" },
};

const { ThemeProvider } = require("next-themes");
const { UiProvider } = require("../src/components/shell/ui-provider.tsx");
const { CHAT_REQUEST_TIMEOUT_MS, setChatTransportForTests } = require("../src/lib/assistant-chat.ts");

const originalEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "production";
const { AppShell } = require("../src/components/shell/app-shell.tsx");
process.env.NODE_ENV = originalEnv;

let roots = [];
async function renderShell() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const tree = () =>
    h(
      ThemeProvider,
      { attribute: "data-theme", storageKey: "sf-theme", defaultTheme: "light", enableSystem: false },
      h(UiProvider, null, h(AppShell, null, "Content")),
    );
  await act(async () => root.render(tree()));
  return {
    container,
    rerender: async () => act(async () => root.render(tree())),
  };
}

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

afterEach(async () => {
  setChatTransportForTests(null);
  authState = { user: { id: "user-a", displayName: "Alice", email: "alice@example.test" }, status: "authed", signOut() {} };
  await act(async () => {
    for (const root of roots) root.unmount();
  });
  roots = [];
  document.body.innerHTML = "";
  localStorage.clear();
});

test("Stop settles immediately when transport ignores AbortSignal, and late stale reply after a newer request succeeds is ignored", async () => {
  const deferreds = [];
  setChatTransportForTests(() => new Promise((resolve, reject) => {
    // Deliberately ignores AbortSignal.
    deferreds.push({ resolve, reject });
  }));

  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  await typeInto(byLabel(container, "Draft a chat question"), "First question");
  await click(byLabel(container, "Send"));
  assert.match(container.textContent, /Thinking/);
  assert.equal(deferreds.length, 1);

  // Stop MUST end Thinking immediately, preserve draft, and re-enable Send.
  await click(byLabel(container, "Stop"));
  assert.doesNotMatch(container.textContent, /Thinking/);
  assert.match(container.textContent, /Request stopped/);
  assert.equal(byLabel(container, "Draft a chat question").value, "First question");
  assert.ok(byLabel(container, "Send"), "Send button must reappear immediately after Stop");
  assert.equal(byLabel(container, "Send").disabled, false);

  // Submit a second explicit request while first transport is still pending.
  await typeInto(byLabel(container, "Draft a chat question"), "Second question");
  await click(byLabel(container, "Send"));
  assert.equal(deferreds.length, 2);

  // Second request succeeds.
  await act(async () => {
    deferreds[1].resolve({
      kind: "answer",
      answer: "Fresh answer for second question.",
      sources: [],
      followUps: [],
    });
  });
  assert.match(container.textContent, /Fresh answer for second question\./);
  assert.equal(container.querySelectorAll(".ai-msg.assistant").length, 1);

  // Now the stale first transport finally resolves late — MUST NOT overwrite or append.
  await act(async () => {
    deferreds[0].resolve({
      kind: "answer",
      answer: "STALE_OVERWRITE_SHOULD_NOT_APPEAR",
      sources: [],
      followUps: [],
    });
  });
  assert.doesNotMatch(container.textContent, /STALE_OVERWRITE_SHOULD_NOT_APPEAR/);
  assert.equal(container.querySelectorAll(".ai-msg.assistant").length, 1);
});

test("10-second client timeout settles immediately with fake timers even when transport never settles", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let resolveNever;
  setChatTransportForTests(() => new Promise((resolve) => {
    resolveNever = resolve;
  }));

  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  await typeInto(byLabel(container, "Draft a chat question"), "Slow question");
  await click(byLabel(container, "Send"));
  assert.match(container.textContent, /Thinking/);

  // Advance fake timers to 10s timeout.
  await act(async () => {
    t.mock.timers.tick(CHAT_REQUEST_TIMEOUT_MS);
  });

  assert.doesNotMatch(container.textContent, /Thinking/);
  assert.match(container.textContent, /took too long/);
  assert.equal(byLabel(container, "Draft a chat question").value, "Slow question");
  assert.ok(byLabel(container, "Send"));

  // Late resolution after timeout must be ignored.
  await act(async () => {
    resolveNever({ kind: "answer", answer: "LATE_AFTER_TIMEOUT", sources: [], followUps: [] });
  });
  assert.doesNotMatch(container.textContent, /LATE_AFTER_TIMEOUT/);
});

test("synchronous throw in transport settles cleanly without leaving Thinking stuck", async () => {
  setChatTransportForTests(() => {
    throw new Error("Synchronous transport failure");
  });

  const { container } = await renderShell();
  await click(byLabel(container, "StressForge Assistant"));
  await typeInto(byLabel(container, "Draft a chat question"), "Sync crash test");
  await click(byLabel(container, "Send"));

  assert.doesNotMatch(container.textContent, /Thinking/);
  assert.match(container.textContent, /Could not get a reply right now/);
  assert.equal(byLabel(container, "Draft a chat question").value, "Sync crash test");
  assert.equal(byLabel(container, "Send").disabled, false);
});

test("late rejection after Stop, New chat, or account switch causes no unhandled rejection and does not overwrite state", async () => {
  let rejectPending;
  setChatTransportForTests(() => new Promise((_resolve, reject) => {
    rejectPending = reject;
  }));

  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const { container, rerender } = await renderShell();
    await click(byLabel(container, "StressForge Assistant"));
    await typeInto(byLabel(container, "Draft a chat question"), "Will be abandoned");
    await click(byLabel(container, "Send"));
    assert.match(container.textContent, /Thinking/);

    // Switch account while request is still pending.
    authState = { user: { id: "user-b", displayName: "Bob", email: "bob@example.test" }, status: "authed", signOut() {} };
    await rerender();
    assert.equal(byLabel(container, "Draft a chat question").value, "");

    // Now the old account's transport rejects late.
    await act(async () => {
      rejectPending(new Error("Late failure from account A"));
    });
    assert.equal(unhandled.length, 0, "must not produce unhandledRejection");
    assert.doesNotMatch(container.textContent, /Could not get a reply right now/);
    assert.equal(byLabel(container, "Draft a chat question").value, "");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});
