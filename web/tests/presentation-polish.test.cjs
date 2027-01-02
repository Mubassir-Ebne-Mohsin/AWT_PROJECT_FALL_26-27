const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { JSDOM } = require("jsdom");

const webRoot = path.resolve(__dirname, "..");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
for (const name of ["window", "document", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "KeyboardEvent", "HTMLInputElement", "HTMLTextAreaElement", "localStorage"]) {
  Object.defineProperty(global, name, { configurable: true, value: dom.window[name] });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
global.SVGElement = dom.window.SVGElement;
HTMLElement.prototype.scrollIntoView = () => {};
require.extensions[".css"] = (m) => { m.exports = {}; };

const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const h = React.createElement;

let roots = [];
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 15)); });
async function render(node) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(node));
  await settle();
  return container;
}
afterEach(async () => {
  await act(async () => roots.forEach((r) => r.unmount()));
  roots = [];
  document.body.innerHTML = "";
});

function withMocks(mocks, fn) {
  const orig = Module._load;
  Module._load = function (name, ...args) {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    return orig.call(this, name, ...args);
  };
  try {
    return fn();
  } finally {
    Module._load = orig;
  }
}

const nextLink = { __esModule: true, default: ({ children, prefetch, ...props }) => h("a", props, children) };
const nextNav = { useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams("") };

test("GalleryShareSection shows inline error for < or > and disables submit (F-16)", async () => {
  const auth = { useAuth: () => ({ user: { id: "u1", displayName: "Owner" }, status: "authed" }) };
  const designsApi = require("../src/lib/api/designs.ts");
  const origFetchDesign = designsApi.fetchDesign;
  designsApi.fetchDesign = async () => ({ id: "d1", name: "API Gateway", revision: 1 });
  const { GalleryShareSection } = withMocks({ "next/link": nextLink, "next/navigation": nextNav, "@/components/auth/auth-provider": auth }, () =>
    require("../src/components/share/gallery-share-section.tsx"),
  );
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  try {
    const container = await render(
      h(QueryClientProvider, { client: queries },
        h(GalleryShareSection, {
          id: "d1",
          versions: [{ revision: 1, createdAt: "2027-01-01T00:00:00Z" }],
          completedRuns: [{ id: "r1", designRevision: 1, createdAt: "2027-01-01T00:00:00Z", verdict: "pass" }],
        }),
      ),
    );
    const owns = [...container.querySelectorAll('input[type="checkbox"]')][1];
    const desc = container.querySelector("textarea");
    const submit = () => [...container.querySelectorAll("button")].find((b) => b.textContent.includes("Share on Gallery"));
    await act(async () => owns.click());
    assert.equal(submit().disabled, false);
    assert.equal(container.querySelector('[data-testid="gallery-share-angle-error"]'), null);

    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(desc, "p95 < 150ms");
      desc.dispatchEvent(new window.Event("input", { bubbles: true }));
      desc.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    const alert = container.querySelector('[data-testid="gallery-share-angle-error"]');
    assert.ok(alert, "expected inline angle-bracket error");
    assert.equal(alert.getAttribute("role"), "alert");
    assert.equal(submit().disabled, true);

    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(desc, "p95 under 150ms");
      desc.dispatchEvent(new window.Event("input", { bubbles: true }));
      desc.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(container.querySelector('[data-testid="gallery-share-angle-error"]'), null);
    assert.equal(submit().disabled, false);
  } finally {
    designsApi.fetchDesign = origFetchDesign;
    queries.clear();
  }
});

test("CommandPalette, ShortcutsSheet, and Learn guides remove broken links, dev routes, duplicates, and phase labels (F-16)", () => {
  const paletteSrc = fs.readFileSync(path.join(webRoot, "src/components/shell/command-palette.tsx"), "utf8");
  assert.doesNotMatch(paletteSrc, /\bCHALLENGES\b/);
  assert.doesNotMatch(paletteSrc, /Phase \$\{|"Phase 4"|"Phase 5"/);
  assert.doesNotMatch(paletteSrc, /add\("App", "Region Lab"/);
  assert.doesNotMatch(paletteSrc, /add\("App", "Settings"/);
  assert.match(paletteSrc, /r\.area === "dev" \|\| r\.path === "\/compare"/);

  const shortcutsSrc = fs.readFileSync(path.join(webRoot, "src/components/shell/shortcuts-sheet.tsx"), "utf8");
  assert.doesNotMatch(shortcutsSrc, /phase \d/i);
  assert.match(shortcutsSrc, /"Design workspace"/);
  assert.match(shortcutsSrc, /"Canvas editor"/);

  const learnSrc = fs.readFileSync(path.join(webRoot, "src/lib/learn-guides-workflows.ts"), "utf8");
  assert.doesNotMatch(learnSrc, /"\/compare"/);
  assert.match(learnSrc, /"href": "\/designs"/);
});

test("DescribeDesign and BlankDesign omit debug button and outdated M5-M6 copy (F-16)", () => {
  const describeSrc = fs.readFileSync(path.join(webRoot, "src/components/creation/describe.tsx"), "utf8");
  assert.doesNotMatch(describeSrc, /Show invalid scripted output/);
  assert.doesNotMatch(describeSrc, /when the canvas tools arrive/i);

  const blankSrc = fs.readFileSync(path.join(webRoot, "src/components/creation/blank.tsx"), "utf8");
  assert.doesNotMatch(blankSrc, /M5[–-]M6/);
  assert.doesNotMatch(blankSrc, /becomes actionable/i);
});

test("Dashboard labels BudgetDonut with recent count of total designs so it never contradicts KPI (F-16)", async () => {
  const dashboardSrc = fs.readFileSync(path.join(webRoot, "src/components/dashboard/dashboard.tsx"), "utf8");
  assert.match(dashboardSrc, /recent \(of \$\{data\.counts\.designs\} total\)/);
  assert.match(dashboardSrc, /subtitle=/);
});

test("proto.css, m4.css, and m7.css apply quick presentation accessibility fixes (F-11)", () => {
  const protoCss = fs.readFileSync(path.join(webRoot, "src/styles/proto.css"), "utf8");
  assert.match(protoCss, /\.sr:focus,\s*\.sr:focus-visible\s*\{[^}]*position:\s*fixed;[^}]*width:\s*auto;[^}]*height:\s*auto;[^}]*clip:\s*auto;/s);

  const m4Css = fs.readFileSync(path.join(webRoot, "src/styles/m4.css"), "utf8");
  assert.match(m4Css, /\.tag\.warn\s*\{\s*color:\s*var\(--warn-ink\);\s*\}/);

  const m7Css = fs.readFileSync(path.join(webRoot, "src/styles/m7.css"), "utf8");
  assert.match(m7Css, /\.m7-chart \.slo-t\s*\{\s*fill:\s*var\(--warn-ink\);\s*\}/);
});
