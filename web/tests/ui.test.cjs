const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://localhost:3000" });
for (const name of ["window", "document", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "KeyboardEvent", "localStorage"]) {
  Object.defineProperty(global, name, { configurable: true, value: dom.window[name] });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
const mediaListeners = new Set();
let osDark = false;
window.matchMedia = () => ({ matches: osDark, addListener: fn => mediaListeners.add(fn), removeListener: fn => mediaListeners.delete(fn) });
HTMLElement.prototype.scrollTo = () => {};
const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");
const h = React.createElement;
let currentSearch = "next=%2Fnew%2Ftemplate%3Faudit%3D1";
let currentPath = "/dashboard";
const router = { push() {}, replace() {}, refresh() {} };
require.cache[require.resolve("next/navigation")] = { exports: { useRouter: () => router, usePathname: () => currentPath, useSearchParams: () => new URLSearchParams(currentSearch) } };
require.cache[require.resolve("next/link")] = { exports: { __esModule: true, default: ({ children, ...props }) => h("a", props, children) } };
require.cache[require.resolve("../src/components/auth/auth-provider.tsx")] = { exports: {
  useAuth: () => ({ user: { displayName: "Test", email: "test@example.test" }, status: "authed", signOut() {} }), initialsOf: () => "T",
} };
const { ThemeProvider } = require("next-themes");
const { ThemeSelect } = require("../src/components/shell/theme-select.tsx");
const { UiProvider, useUi } = require("../src/components/shell/ui-provider.tsx");
// Avoid loading the development-only switcher; React itself stays in development for act().
const originalEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "production";
const { AppShell } = require("../src/components/shell/app-shell.tsx");
process.env.NODE_ENV = originalEnv;
let roots = [];
async function render(content) {
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(content));
  return container;
}
afterEach(async () => {
  await act(async () => roots.forEach(root => root.unmount()));
  roots = []; document.body.innerHTML = ""; localStorage.clear();
});
const click = async target => { target.focus(); await act(async () => target.click()); };
const byLabel = (el, label) => el.querySelector(`[aria-label="${label}"]`);
const themeTree = child => h(ThemeProvider, { attribute: "data-theme", storageKey: "sf-theme", defaultTheme: "system", enableSystem: true }, child);

test("Liquid dark/light switch toggles theme, persists, and follows OS changes before manual toggle", async () => {
  const container = await render(themeTree(h(ThemeSelect)));
  let toggle = byLabel(container, "Color theme");
  assert.equal(toggle.tagName, "INPUT");
  assert.equal(toggle.type, "checkbox");
  assert.equal(toggle.getAttribute("role"), "switch");
  assert.equal(toggle.checked, false);
  assert.equal(document.documentElement.dataset.theme, "light");
  // Before manual toggle, system default tracks OS preference
  await act(async () => { osDark = true; for (const fn of mediaListeners) fn({ matches: true }); });
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(toggle.checked, true);
  await act(async () => { osDark = false; for (const fn of mediaListeners) fn({ matches: false }); });
  assert.equal(document.documentElement.dataset.theme, "light");
  assert.equal(toggle.checked, false);
  // Toggling switch sets dark and persists
  await click(toggle);
  assert.equal(toggle.checked, true);
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(localStorage.getItem("sf-theme"), "dark");
  assert.equal(container.querySelector(".sf-theme-switch").classList.contains("is-dark"), true);
  // Reload restores persisted dark theme
  await act(async () => roots.pop().unmount());
  const reloaded = await render(themeTree(h(ThemeSelect)));
  toggle = byLabel(reloaded, "Color theme");
  assert.equal(toggle.checked, true);
  assert.equal(document.documentElement.dataset.theme, "dark");
  // Toggling back sets light and persists
  await click(toggle);
  assert.equal(toggle.checked, false);
  assert.equal(document.documentElement.dataset.theme, "light");
  assert.equal(localStorage.getItem("sf-theme"), "light");
});
test("one assistant trigger switches between Ask and Browse topics", async () => {
  const container = await render(themeTree(h(UiProvider, null, h(AppShell, null, "Content"))));
  const trigger = byLabel(container, "StressForge Assistant");
  assert.equal(byLabel(container, "Concept help"), null);
  await click(trigger);
  const tab = label => [...container.querySelectorAll("aside button")].find(b => b.textContent.trim() === label);
  assert.equal(tab("Ask").getAttribute("aria-pressed"), "true");
  assert.equal(document.activeElement, byLabel(container, "Draft a chat question"));
  await click(tab("Browse topics"));
  assert.equal(tab("Browse topics").getAttribute("aria-pressed"), "true");
  assert.equal(trigger.getAttribute("aria-pressed"), "true");
  assert.equal(document.activeElement, byLabel(container, "Search topics"));
  await click(byLabel(container, "Close chat"));
  assert.equal(document.activeElement, trigger);
});
test("workspace help opens the requested lesson in the unified drawer and restores focus", async () => {
  function Trigger() {
    const { openConceptHelp } = useUi();
    return h("button", { id: "inline-help", onClick: event => openConceptHelp("p95", event.currentTarget) }, "Explain p95");
  }
  const container = await render(themeTree(h(UiProvider, null, h(AppShell, null, h(Trigger)))));
  const trigger = container.querySelector("#inline-help");
  await click(trigger);
  assert.equal(container.querySelectorAll("aside.ai-chat-drawer").length, 1);
  assert.equal(container.querySelector(".assistant-browser a").getAttribute("href"), "/learn/p95");
  assert.equal(document.activeElement, container.querySelector(".assistant-browser h3"));
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  assert.equal(document.activeElement, trigger);
});
test("chat keeps a local draft across Results and Concept Help, then clears it on account change", async (t) => {
  const { explainView, getExplainSession, resetExplainForTests } = require("../src/lib/explain-store.ts");
  const { ExplainTrigger } = require("../src/components/workspace/explain-panel.tsx");
  const view = { userId: "owner", designId: "design", runId: "run", runRevision: 2, savedRevision: 2, designName: "Fixture", facts: null, unsavedChanges: false };
  t.mock.method(getExplainSession(), "attach", () => {});
  t.after(resetExplainForTests);
  explainView.publish(view);
  const container = await render(themeTree(h(UiProvider, null, h(AppShell, null, h(ExplainTrigger, { view })))));
  const chat = byLabel(container, "StressForge Assistant");
  const draft = () => byLabel(container, "Draft a chat question");
  const trigger = [...container.querySelectorAll("main button")].find(b => b.textContent.includes("Explain this result"));
  await click(chat);
  assert.ok(draft(), "saved results must not redirect chat to explanation");
  assert.equal(document.activeElement, draft());
  assert.ok(byLabel(container, "Send").disabled);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(draft(), "Explain p95");
    draft().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click(trigger);
  assert.ok(byLabel(container, "Result explanation"));
  assert.equal(chat.getAttribute("aria-pressed"), "false");
  assert.equal(draft(), null);
  await click(chat);
  assert.equal(byLabel(container, "Result explanation"), null);
  assert.equal(draft().value, "Explain p95");
  await click([...container.querySelectorAll("aside button")].find(b => b.textContent.trim() === "Browse topics"));
  assert.ok(byLabel(container, "Search topics"));
  assert.equal(draft(), null);
  byLabel(container, "Search topics").blur(); // Do not intercept periods typed into search.
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: ".", bubbles: true })));
  assert.equal(draft().value, "Explain p95");
  await click(byLabel(container, "Close chat"));
  await click(chat);
  assert.equal(draft().value, "Explain p95");
  const auth = require("../src/components/auth/auth-provider.tsx");
  const current = auth.useAuth();
  t.mock.method(auth, "useAuth", () => ({ ...current, user: { ...current.user, id: "another-owner" } }));
  await act(async () => roots.at(-1).render(themeTree(h(UiProvider, null, h(AppShell, null, "Content")))));
  assert.equal(draft().value, "");
});
for (const [opener, closer, initial] of [["Help for this screen", "Close help", "Close help"], ["StressForge Assistant", "Close chat", "Draft a chat question"]]) {
  for (const closeWith of ["button", "Escape"]) {
    test(`${opener} returns focus on ${closeWith} through the actual shell`, async () => {
      const container = await render(themeTree(h(UiProvider, null, h(AppShell, null, h("button", { id: "content" }, "Content")))));
      const trigger = byLabel(container, opener);
      await click(trigger);
      assert.equal(document.activeElement, byLabel(container, initial));
      if (closeWith === "button") await click(byLabel(container, closer));
      else await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
      assert.equal(document.activeElement, trigger);
      assert.equal(container.querySelector("aside"), null);
    });
  }
}
test("nonmodal drawer does not steal focus back after focus moves into page content", async () => {
  const container = await render(themeTree(h(UiProvider, null, h(AppShell, null, h("button", { id: "content" }, "Content")))));
  await click(byLabel(container, "Help for this screen"));
  const content = container.querySelector("#content"); content.focus();
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  assert.equal(document.activeElement, content);
});
test("auth form links carry the same validated destination", async () => {
  currentSearch = "next=%2Fnew%2Ftemplate%3Faudit%3D1";
  const { LoginForm } = require("../src/components/auth/login-form.tsx");
  const { RegisterForm } = require("../src/components/auth/register-form.tsx");
  const login = await render(h(LoginForm));
  assert.equal(new URL(login.querySelector('a[href^="/register?"]').href).searchParams.get("next"), "/new/template?audit=1");
  const register = await render(h(RegisterForm));
  assert.equal(new URL(register.querySelector('a[href^="/login?"]').href).searchParams.get("next"), "/new/template?audit=1");
});

test("real error screen focuses its heading and the segment Retry invokes Next's retry callback", async () => {
  const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
  const { default: ErrorPage } = require("../src/app/error.tsx");
  const originalError = console.error;
  const error = new Error("test-only boundary failure");
  console.error = value => { if (value !== error) originalError(value); };
  try {
    let retries = 0;
    const container = await render(h(QueryClientProvider, { client: new QueryClient() }, h(UiProvider, null, h(ErrorPage, { error, retry: () => { retries++; } }))));
    assert.equal(document.activeElement, container.querySelector(".sys-title"));
    const button = [...container.querySelectorAll("button")].find(button => button.textContent.includes("Try again"));
    await click(button);
    await act(async () => new Promise(resolve => setTimeout(resolve, 750)));
    assert.equal(retries, 1);
  } finally { console.error = originalError; }
});
test("global boundary is self-contained and Try again invokes Next's retry callback", async () => {
  const { default: GlobalError } = require("../src/app/global-error.tsx");
  const originalError = console.error;
  const error = new Error("test-only root failure");
  console.error = value => { if (value !== error) originalError(value); };
  const doc = document.implementation.createHTMLDocument("boundary");
  const root = createRoot(doc); roots.push(root);
  let retries = 0;
  try {
    await act(async () => root.render(h(GlobalError, { error, retry: () => { retries++; } })));
    assert.equal(doc.title, "Server error · StressForge");
    await act(async () => doc.querySelector("button").click());
    assert.equal(retries, 1);
  } finally { console.error = originalError; }
});

test("canvas labels total baseline traffic and shows the selected client's weighted share with preview off", async () => {
  const { NodeProperties } = require("../src/components/canvas/node-properties.tsx");
  const { LiveBar } = require("../src/components/workspace/live-preview.tsx");
  const asia = { id: "asia", type: "client", label: "Asia", props: {} };
  const us = { id: "us", type: "client", label: "US", props: { share: 3 } };
  const app = { id: "app", type: "app", label: "App", props: { share: 1 } };
  const session = {
    state: { design: { graph: { nodes: [asia, us, app] }, traffic: { rps: 628 } }, inputErrors: [] },
    inputError() {},
  };
  const entry = { label: "Clients", editableProperties: ["share"], defaults: { share: 1 } };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const show = async node => act(async () => root.render(h(React.Fragment, null,
    h(LiveBar, { session, v: { enabled: false, state: {} } }),
    h(NodeProperties, { node, session, entry, catalog: {} }),
  )));
  const estimate = () => {
    const input = container.querySelector('input[type="number"]');
    return document.getElementById(input.getAttribute("aria-describedby"))?.textContent;
  };

  await show(asia);
  assert.equal(container.querySelector('label[for="live-rps"]').textContent, "Total baseline traffic");
  assert.equal(estimate(), "Estimated baseline: 157 RPS (25%)");
  await show(us);
  assert.equal(estimate(), "Estimated baseline: 471 RPS (75%)");

  session.state.design.traffic.rps = 800;
  await show(us);
  assert.equal(estimate(), "Estimated baseline: 600 RPS (75%)");
  asia.props.share = 0;
  us.props.share = 0;
  await show(asia);
  assert.equal(estimate(), "Estimated baseline: 0 RPS (0%)");
});

test("username checks debounce, ignore stale results, and leave submission possible if unavailable", async () => {
  const { UsernameField } = require("../src/components/auth/username-field.tsx");
  const requests = [];
  const fetchBefore = global.fetch;
  global.fetch = (url, options) => new Promise((resolve) => {
    assert.match(url, /\/auth\/username-availability$/);
    requests.push({ ...options, resolve });
  });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let setValue;
  function Fixture() {
    const [value, set] = React.useState("");
    setValue = set;
    return h(UsernameField, { value, onChange: set, disabled: false });
  }
  try {
    const container = await render(h(Fixture));
    const input = container.querySelector("input");
    const feedback = container.querySelector('[role="status"]');
    const enter = async value => act(async () => setValue(value));
    const reply = async (index, data, status = 200) => act(async () => {
      requests[index].resolve(new Response(JSON.stringify(data), { status }));
    });

    await enter("bad email@example.test");
    assert.equal(input.getAttribute("aria-invalid"), "true");
    await act(() => wait(375));
    assert.equal(requests.length, 0);

    await enter("Aaa");
    await enter("Aaa_b");
    assert.match(feedback.textContent, /Checking/);
    await act(() => wait(375));
    assert.deepEqual(requests.map(request => JSON.parse(request.body)), [{ username: "aaa_b" }]);

    await enter("Next_User");
    await act(() => wait(375));
    assert.equal(requests.length, 2);
    assert.equal(requests[0].signal.aborted, true);
    await reply(1, { data: { available: false } });
    assert.match(feedback.textContent, /already taken/);
    await reply(0, { data: { available: true } });
    assert.match(feedback.textContent, /already taken/);

    await enter("Yet_Another");
    await act(() => wait(375));
    await reply(2, { data: { available: true } });
    assert.equal(feedback.textContent, "Username available.");

    await enter("Offline_User");
    await act(() => wait(375));
    await reply(3, { error: { code: "RATE_LIMITED" } }, 429);
    assert.match(feedback.textContent, /You can still submit/);
  } finally {
    global.fetch = fetchBefore;
  }
});
