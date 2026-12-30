const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
  url: "http://localhost:3000/region-lab/experiments",
});
for (const name of [
  "window",
  "document",
  "HTMLElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "KeyboardEvent",
  "PopStateEvent",
  "localStorage",
]) {
  Object.defineProperty(global, name, { configurable: true, value: dom.window[name] });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
HTMLElement.prototype.scrollTo = () => {};

const rafQueue = [];
global.requestAnimationFrame = (fn) => {
  const id = rafQueue.length + 1;
  rafQueue.push({ id, fn, cancelled: false });
  return id;
};
global.cancelAnimationFrame = (id) => {
  const item = rafQueue.find((entry) => entry.id === id);
  if (item) item.cancelled = true;
};
function flushRaf() {
  const batch = rafQueue.splice(0, rafQueue.length);
  for (const item of batch) {
    if (!item.cancelled) item.fn(0);
  }
}

const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");
const h = React.createElement;

let currentPath = "/region-lab/experiments";
const router = { push() {}, replace() {}, refresh() {} };
require.cache[require.resolve("next/navigation")] = {
  exports: {
    useRouter: () => router,
    usePathname: () => currentPath,
    useSearchParams: () => new URLSearchParams(""),
  },
};
require.cache[require.resolve("next/link")] = {
  exports: { __esModule: true, default: ({ children, ...props }) => h("a", props, children) },
};
require.cache[require.resolve("../src/components/auth/auth-provider.tsx")] = {
  exports: {
    useAuth: () => ({
      user: { displayName: "Test", email: "test@example.test" },
      status: "authed",
      signOut() {},
    }),
    initialsOf: () => "T",
  },
};

const { ThemeProvider } = require("next-themes");
const { UiProvider } = require("../src/components/shell/ui-provider.tsx");
const originalEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "production";
const { AppShell } = require("../src/components/shell/app-shell.tsx");
process.env.NODE_ENV = originalEnv;

const {
  defaultRightScenarioSide,
  resolveRightScenarioSide,
  formatRegionLabError,
} = require("@/lib/region-lab/run-comparison-helpers");

let roots = [];
async function renderShell(initialPath, children) {
  currentPath = initialPath;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const tree = (child) =>
    h(
      ThemeProvider,
      { attribute: "data-theme", storageKey: "sf-theme", defaultTheme: "system", enableSystem: true },
      h(UiProvider, null, h(AppShell, null, child)),
    );
  await act(async () => {
    root.render(tree(children));
  });
  return {
    container,
    async rerender(nextPath, nextChildren = children) {
      currentPath = nextPath;
      await act(async () => {
        root.render(tree(nextChildren));
      });
    },
  };
}

afterEach(async () => {
  rafQueue.length = 0;
  await act(async () => roots.forEach((r) => r.unmount()));
  roots = [];
  document.body.innerHTML = "";
  localStorage.clear();
  window.history.replaceState(null, "", "/region-lab/experiments");
});

test("defaultRightScenarioSide and resolveRightScenarioSide handle baseline-only, paired, and cross-run modes", () => {
  assert.equal(defaultRightScenarioSide(["baseline"], "baseline"), "baseline");
  assert.equal(defaultRightScenarioSide(undefined, "baseline"), "baseline");
  assert.equal(defaultRightScenarioSide([], "baseline"), "baseline");
  assert.equal(defaultRightScenarioSide(["unknown"], "baseline"), "baseline");
  assert.equal(defaultRightScenarioSide(["baseline", "outage"], "baseline"), "outage");
  assert.equal(defaultRightScenarioSide(["baseline", "outage"], "outage"), "baseline");

  // Same run: baseline-only run clamps outage -> baseline
  assert.equal(resolveRightScenarioSide(["baseline"], "baseline", "outage", false), "baseline");
  assert.equal(resolveRightScenarioSide(["baseline"], "baseline", "baseline", false), "baseline");

  // Same run: paired run preserves valid choice and falls back to opposite side
  assert.equal(resolveRightScenarioSide(["baseline", "outage"], "baseline", "outage", false), "outage");
  assert.equal(resolveRightScenarioSide(["baseline", "outage"], "baseline", "baseline", false), "baseline");
  assert.equal(resolveRightScenarioSide(["baseline", "outage"], "baseline", "invalid", false), "outage");
  assert.equal(resolveRightScenarioSide(["baseline", "outage"], "outage", "invalid", false), "baseline");

  // Cross-run: preserves explicit outage or baseline even if current run is baseline-only
  assert.equal(resolveRightScenarioSide(["baseline"], "baseline", "outage", true), "outage");
  assert.equal(resolveRightScenarioSide(["baseline"], "baseline", "baseline", true), "baseline");
  assert.equal(resolveRightScenarioSide(["baseline"], "baseline", "invalid", true), "baseline");
});

test("formatRegionLabError hides raw JSON and internal reason codes across Region Lab error shapes", () => {
  const unavailableErr = Object.assign(new Error("REGION_SIDE_OR_REPETITION_UNAVAILABLE"), {
    details: { reason: "REGION_SIDE_OR_REPETITION_UNAVAILABLE" },
  });
  const msg = formatRegionLabError(unavailableErr);
  assert.doesNotMatch(msg, /REGION_SIDE_OR_REPETITION_UNAVAILABLE/);
  assert.doesNotMatch(msg, /\{|\}|"reason"/);
  assert.match(msg, /scenario side or repetition was not recorded/i);

  const mappedCases = [
    ["REGION_RESULT_NOT_COMPLETED", /only available after a simulation run completes/i],
    ["REVISION_MISMATCH", /changed in another tab or session/i],
    ["ACTIVE_RUN", /already active/i],
    ["REQUEST_ID_REUSED", /already submitted/i],
    ["REGION_QUEUE_FULL", /queue is currently full/i],
    ["EXTENSION_NOT_IMPLEMENTED", /not supported for execution/i],
  ];
  for (const [code, pattern] of mappedCases) {
    const out = formatRegionLabError(
      Object.assign(new Error("Region Lab revision or lifecycle changed"), { details: { reason: code } }),
    );
    assert.ok(!out.includes(code), `Should not expose raw code ${code}: ${out}`);
    assert.doesNotMatch(out, /\{|\}/);
    assert.match(out, pattern);
  }

  const fieldErr = Object.assign(new Error("Validation failed"), {
    details: {
      fields: [
        { path: "a", message: "first" },
        { path: "b", message: "second" },
        { path: "c", message: "third" },
        { path: "d", message: "fourth" },
      ],
    },
  });
  const fieldMsg = formatRegionLabError(fieldErr);
  assert.equal(fieldMsg, "Validation failed (a: first; b: second; c: third)");
  assert.doesNotMatch(fieldMsg, /\{|\}|fourth/);

  const unmappedCode = formatRegionLabError(new Error("SOME_INTERNAL_REASON_CODE"));
  assert.doesNotMatch(unmappedCode, /SOME_INTERNAL_REASON_CODE/);
  assert.match(unmappedCode, /could not be completed/i);

  assert.equal(formatRegionLabError(new Error("Network timeout")), "Network timeout");
  assert.equal(formatRegionLabError(null), "Request did not complete. Retry when ready.");
});

test("region-lab.tsx wires run comparison clamping, disabled outage option, and formatRegionLabError", () => {
  const src = fs.readFileSync(
    path.join(__dirname, "../src/components/region-lab/region-lab.tsx"),
    "utf8",
  );
  assert.match(src, /formatRegionLabError\(e\)/);
  assert.match(src, /formatRegionLabError\(queryError\)/);
  assert.doesNotMatch(src, /JSON\.stringify\(\(e as any\)\?\.details\)/);
  assert.match(src, /resolveRightScenarioSide\(/);
  assert.match(src, /sameRunMissingOutage/);
  assert.match(src, /disabled=\{sameRunMissingOutage\}/);
  assert.match(src, /Other run UUID/);
  assert.match(src, /Right scenario/);
  assert.match(src, /Compare saved results/);
});

test("AppShell does not steal focus on initial mount", async () => {
  const { container } = await renderShell(
    "/region-lab/experiments",
    h("button", { id: "page-btn" }, "Inside"),
  );
  const main = container.querySelector("#main");
  assert.ok(main);
  assert.notEqual(document.activeElement, main);
  assert.equal(document.activeElement, document.body);
});

test("AppShell moves focus to #main on client pathname transitions including back to experiments", async () => {
  const view = await renderShell(
    "/region-lab/experiments",
    h("button", { id: "page-btn" }, "Open run"),
  );
  const main = view.container.querySelector("#main");
  document.body.focus();
  await view.rerender("/region-lab/runs/123", h("p", null, "Run details"));
  assert.equal(document.activeElement, main);

  // Also moves focus from an element outside #main (e.g., header nav link).
  const outsideBtn = document.createElement("button");
  document.body.insertBefore(outsideBtn, view.container);
  outsideBtn.focus();
  assert.equal(document.activeElement, outsideBtn);
  await view.rerender("/region-lab/experiments", h("p", null, "Experiments"));
  assert.equal(document.activeElement, main);

  // If a subsequent frame drops focus back to body, rAF restores it to #main.
  document.body.focus();
  await act(async () => {
    flushRaf();
  });
  assert.equal(document.activeElement, main);
});

test("AppShell restores focus to #main on popstate when dropped to body without stealing active control focus", async () => {
  const view = await renderShell(
    "/region-lab/experiments",
    h("button", { id: "inside-btn" }, "Inside control"),
  );
  const main = view.container.querySelector("#main");
  const inside = view.container.querySelector("#inside-btn");

  // Dropped to body on popstate -> restored to #main.
  document.body.focus();
  await act(async () => {
    window.dispatchEvent(new PopStateEvent("popstate"));
    flushRaf();
  });
  assert.equal(document.activeElement, main);

  // Active control inside #main on popstate -> preserved.
  inside.focus();
  await act(async () => {
    window.dispatchEvent(new PopStateEvent("popstate"));
    flushRaf();
  });
  assert.equal(document.activeElement, inside);
});

test("AppShell does not steal focus from active controls inside #main or open modal layers", async () => {
  const view = await renderShell(
    "/region-lab/experiments",
    h("button", { id: "inside-btn" }, "Inside control"),
  );
  const inside = view.container.querySelector("#inside-btn");
  inside.focus();

  // Navigating while an element inside #main holds focus preserves it.
  await view.rerender("/region-lab/runs/456", h("button", { id: "inside-btn" }, "Inside control"));
  assert.equal(document.activeElement, inside);

  // Open shortcuts modal ('?'), drop focus to body, navigate and popstate -> does NOT steal focus behind modal.
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }));
  });
  document.body.focus();
  await view.rerender("/region-lab/experiments", h("button", { id: "inside-btn" }, "Inside control"));
  await act(async () => {
    window.dispatchEvent(new PopStateEvent("popstate"));
    flushRaf();
  });
  assert.notEqual(document.activeElement, view.container.querySelector("#main"));
});
