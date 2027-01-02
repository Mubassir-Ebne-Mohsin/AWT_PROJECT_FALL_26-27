const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ApiError } = require("../src/lib/api/errors.ts");
const F = require("../src/lib/fixes.ts");

// The words around verified fixes. Every figure in them comes from the server's measures; none is computed here.
const m = (verdict, p95, errorRate, maxRho = 1) => ({ verdict, p95, errorRate, maxRho });
const fixes = (over = {}) => ({
  designId: "d", runId: "r", revision: 1, status: "SUGGESTIONS", baseline: m("fail", 1842, 0.672), limiter: { id: "n4", label: "App servers", type: "app" },
  suggestions: [], tried: 3, skipped: 0, ...over,
});

test("a fix that makes the design pass says so, with what changed", () => {
  assert.equal(F.changeText(m("fail", 914, 0.067), m("pass", 46, 0)), "The design would pass. Errors fall from 6.7% to 0% and p95 falls from 914 ms to 46 ms.");
});

test("a fix that only helps says it would still fail, never that it fixes the design", () => {
  const text = F.changeText(m("fail", 1842, 0.672), m("fail", 1788, 0.343));
  assert.match(text, /^It would still fail, but less badly\./);
  assert.match(text, /errors fall from 67.2% to 34.3%/i);
  assert.match(text, /p95 falls from 1,842 ms to 1,788 ms/);
  assert.doesNotMatch(text, /would pass|fixes/);
});

test("a fix that moves a failing design to strained says exactly that", () => {
  assert.match(F.changeText(m("fail", 900, 0.2), m("strained", 115, 0)), /^The design would be strained instead of failing\./);
  assert.match(F.changeText(m("strained", 200, 0), m("strained", 100, 0)), /^It would still be strained, but less badly\. P95 falls from 200 ms to 100 ms\.$/);
});

test("it mentions only the measures that really improved", () => {
  assert.equal(F.changeText(m("fail", 1000, 0.3), m("fail", 1000, 0.2)), "It would still fail, but less badly. Errors fall from 30% to 20%.");
  assert.equal(F.changeText(m("fail", 1000, 0.3), m("fail", 900, 0.3)), "It would still fail, but less badly. P95 falls from 1,000 ms to 900 ms.");
  assert.equal(F.changeText(m("fail", 1000, 0.3), m("fail", 999.5, 0.3)), "It would still fail, but less badly.");
});

test("each status has its own plain sentence, and the useful one says what was aimed at", () => {
  assert.equal(F.statusText(fixes({ status: "SUGGESTIONS" })), "");
  assert.equal(F.statusText(fixes({ status: "NOTHING_TO_FIX" })), "This run passes, so there is nothing to fix.");
  assert.match(F.statusText(fixes({ status: "INCOMPLETE" })), /busy.*no fix could be checked/);
  assert.match(F.statusText(fixes({ status: "NO_IMPROVEMENT_FOUND" })), /None of the 3 fixes tried for "App servers" improved this design\./);
  assert.match(F.statusText(fixes({ status: "NO_IMPROVEMENT_FOUND", limiter: null })), /no single component to aim at/);
});

test("verdicts are put in plain words", () => {
  assert.deepEqual(["pass", "strained", "fail"].map(F.verdictWord), ["passes", "is strained", "fails"]);
});

test("every failure is explained and says what to do, without leaking a server message", () => {
  const err = (status, code, details) => new ApiError(code, "server detail", status, details);
  const cases = [
    [err(422, "VALIDATION_FAILED", { reason: "RUN_NOT_CURRENT" }), /not for the saved design.*run the test again/i],
    [err(422, "VALIDATION_FAILED", { reason: "RUN_NOT_USABLE" }), /completed test run/],
    [err(409, "CONFLICT"), /design changed.*run the test again/],
    [err(429, "RATE_LIMITED"), /capacity is busy/],
    [err(401, "UNAUTHENTICATED"), /session ended/],
    [err(0, "NETWORK"), /Could not reach the server/],
    [err(500, "INTERNAL"), /could not be made/],
    [new Error("boom"), /could not be made/],
  ];
  for (const [error, pattern] of cases) {
    const text = F.fixesError(error);
    assert.match(text, pattern);
    assert.doesNotMatch(text, /server detail|boom/);
  }
});

test("the note says the figures are a model's estimates and that nothing changes until the person saves", () => {
  assert.match(F.FIXES_NOTE, /same model as your test runs/);
  assert.match(F.FIXES_NOTE, /estimates from a model, not measurements of real infrastructure/);
  assert.match(F.FIXES_NOTE, /Nothing changes until you apply a fix and save/);
});

test("applying a suggested fix pauses the 750ms autosave and keeps the confirmation banner mounted (F-08)", async () => {
  const Module = require("node:module");
  const { JSDOM } = require("jsdom");
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://127.0.0.1:55446" });
  const savedGlobals = {};
  for (const name of ["window", "document", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "location", "navigator", "IS_REACT_ACT_ENVIRONMENT"]) {
    savedGlobals[name] = Object.getOwnPropertyDescriptor(global, name);
    Object.defineProperty(global, name, { configurable: true, writable: true, value: name === "IS_REACT_ACT_ENVIRONMENT" ? true : dom.window[name] });
  }
  const origCss = require.extensions[".css"];
  require.extensions[".css"] = (m) => { m.exports = new Proxy({}, { get: (_t, k) => (k === "__esModule" ? false : String(k)) }); };

  const nativeSet = global.setTimeout;
  const nativeClear = global.clearTimeout;
  const fakeTimers = new Map();
  let fakeNow = 0;
  let fakeId = 10000;
  global.setTimeout = (fn, ms, ...args) => {
    if (ms === 750) {
      const id = ++fakeId;
      fakeTimers.set(id, { fn, args, at: fakeNow + ms });
      return id;
    }
    return nativeSet(fn, ms, ...args);
  };
  global.clearTimeout = (id) => {
    if (fakeTimers.has(id)) fakeTimers.delete(id);
    else nativeClear(id);
  };
  const advanceFake = async (ms) => {
    const target = fakeNow + ms;
    while (true) {
      const due = [...fakeTimers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at);
      if (!due.length) break;
      const [id, timer] = due[0];
      fakeTimers.delete(id);
      fakeNow = timer.at;
      timer.fn(...timer.args);
    }
    fakeNow = target;
    await act(async () => { await new Promise((r) => nativeSet(r, 15)); });
  };

  const React = require("react");
  const { act } = React;
  const { createRoot } = require("react-dom/client");
  const uuid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const auth = { user: { id: uuid(1), email: "fix@example.test", displayName: "Fix tester", role: "user" } };
  const search = new URLSearchParams("run=" + uuid(3));
  const originalLoad = Module._load;
  Module._load = function (name, ...args) {
    if (name === "next/navigation") return { useRouter: () => ({ push() {}, replace() {}, refresh() {} }), useSearchParams: () => search, usePathname: () => "/designs/" + uuid(2) + "/results" };
    if (name === "next/link") return { __esModule: true, default: ({ children, prefetch, ...props }) => React.createElement("a", props, children) };
    if (name === "@/components/auth/auth-provider") return { useAuth: () => auth };
    return originalLoad.call(this, name, ...args);
  };

  const designs = require("../src/lib/api/designs.ts");
  const ai = require("../src/lib/api/ai.ts");
  const aiDescribe = require("../src/lib/ai-describe.ts");
  const reportApi = require("../src/lib/api/report.ts");
  const notesApi = require("../src/lib/api/notes.ts");
  const origDesigns = { fetchDesign: designs.fetchDesign, fetchRun: designs.fetchRun, saveDesign: designs.saveDesign };
  const origAiReady = ai.fetchAiReadiness;
  const origTasksReady = aiDescribe.fetchAiTasksReadiness;
  const origReport = reportApi.fetchReport;
  const origNotes = notesApi.fetchNotes;
  const origRequestFixes = F.requestFixes;
  const origFetch = global.fetch;

  const traffic = { preset: "steady", rps: 500, readRatio: 0.8, burst: 1, durationMin: 10, sloP95: 100, errorBudget: 0.01, shape: "steady" };
  const graph = {
    nodes: [
      { id: "c1", type: "client", label: "Users", x: 0, y: 0, region: "us-east", props: { share: 1 } },
      { id: "a1", type: "app", label: "App servers", x: 180, y: 0, region: "us-east", props: { replicas: 1, capacity: 200, latency: 20 } },
    ],
    edges: [{ id: "e1", from: "c1", to: "a1" }],
  };
  const fixedGraph = { ...graph, nodes: [graph.nodes[0], { ...graph.nodes[1], props: { ...graph.nodes[1].props, replicas: 3 } }] };
  const design = { id: uuid(2), name: "Fix test", description: "", schemaVersion: 1, revision: 1, source: "blank", templateId: null, graph, traffic, createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z" };
  const run = {
    id: uuid(3), designId: uuid(2), kind: "simulation", status: "completed", designRevision: 1, engineVersion: "reference-port-v1",
    createdAt: "2027-01-01T00:00:00Z", completedAt: "2027-01-01T00:00:01Z", snapshot: { graph, traffic }, inputHash: "a".repeat(64),
    result: {
      kind: "simulation",
      summary: {
        verdict: "fail", p50: 400, p95: 900, p99: 1500, errorRate: 0.25, throughput: 375, rps: 500, maxRho: 1, bottleneckId: "a1",
        nodes: [{
          id: "a1", label: "App servers", type: "app", rho: 1, peak: 500,
          cap: { kind: "finite", value: 200 }, satRps: { kind: "finite", value: 200 },
          S: 20, Wq: 880, T: 900, errors: 0.25, contribution: 1, status: "fail", background: false,
        }],
        queues: [], backgroundIssues: [], crossRegion: [], warnings: [], traffic,
      },
      timeline: [], paths: [],
    },
  };

  let saveCalls = 0;
  designs.fetchDesign = async () => structuredClone(design);
  designs.fetchRun = async () => structuredClone(run);
  designs.saveDesign = async () => { saveCalls += 1; return { ...structuredClone(design), revision: 2, graph: fixedGraph }; };
  ai.fetchAiReadiness = async () => ({ enabled: false, ready: false, reason: "DISABLED" });
  aiDescribe.fetchAiTasksReadiness = async () => ({ tasks: [] });
  reportApi.fetchReport = async () => ({ run: null });
  notesApi.fetchNotes = async () => [];
  F.requestFixes = async () => ({
    designId: design.id, runId: run.id, revision: 1, status: "SUGGESTIONS", filter: F.NO_FILTER,
    baseline: m("fail", 900, 0.25, 1), limiter: { id: "a1", label: "App servers", type: "app" },
    suggestions: [{ id: "s1", kind: "replicas", title: "Scale App servers", detail: "Set replicas to 3.", assumption: "", graph: fixedGraph, after: m("pass", 45, 0, 0.45) }],
    tried: 1, skipped: 0,
  });
  global.fetch = async () => { throw new Error("UNEXPECTED_NETWORK"); };

  const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
  const { DraftProvider } = require("../src/components/workspace/draft-provider.tsx");
  const { UiProvider } = require("../src/components/shell/ui-provider.tsx");
  const { Workspace } = require("../src/components/workspace/workspace.tsx");
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const flush = () => act(async () => { await new Promise((r) => nativeSet(r, 15)); });
  const tree = (tab) => React.createElement(QueryClientProvider, { client: queries }, React.createElement(DraftProvider, null, React.createElement(UiProvider, null, React.createElement(Workspace, { id: design.id, tab }))));

  try {
    await act(async () => root.render(tree("results")));
    for (let i = 0; i < 4; i++) await flush();

    const suggestBtn = container.querySelector('[data-testid="fixes-button"]');
    assert.ok(suggestBtn, "expected fixes-button on results tab");
    await act(async () => suggestBtn.click());
    await flush();

    const applyBtn = container.querySelector('[data-testid="fix-apply"]');
    assert.ok(applyBtn, "expected fix-apply button");
    await act(async () => applyBtn.click());
    await flush();
    assert.equal(container.querySelector('[data-testid="fix-apply"]').textContent, "Applied to your draft");

    // Advance well past the 750ms autosave interval on the Results tab.
    await advanceFake(1500);
    assert.equal(saveCalls, 0, "applying a fix must not trigger 750ms autosave on results tab");
    const banner = container.querySelector('[data-testid="fix-applied"]');
    assert.equal(Boolean(banner), true, "confirmation banner must stay mounted");
    assert.match(banner.textContent, /Applied to your draft as an unsaved change/);
    assert.equal(container.querySelector('[data-testid="fix-apply"]')?.textContent, "Applied to your draft");

    // Switching away from Results (e.g. to Traffic) must also keep autosave paused until explicit Save.
    await act(async () => root.render(tree("traffic")));
    await flush();
    await advanceFake(1500);
    assert.equal(saveCalls, 0, "fix draft must remain unsaved after leaving results tab until explicitly saved");
  } finally {
    await act(async () => root.unmount());
    queries.clear();
    global.setTimeout = nativeSet;
    global.clearTimeout = nativeClear;
    global.fetch = origFetch;
    designs.fetchDesign = origDesigns.fetchDesign;
    designs.fetchRun = origDesigns.fetchRun;
    designs.saveDesign = origDesigns.saveDesign;
    ai.fetchAiReadiness = origAiReady;
    aiDescribe.fetchAiTasksReadiness = origTasksReady;
    reportApi.fetchReport = origReport;
    notesApi.fetchNotes = origNotes;
    F.requestFixes = origRequestFixes;
    Module._load = originalLoad;
    require.extensions[".css"] = origCss;
    for (const [name, desc] of Object.entries(savedGlobals)) {
      if (desc) Object.defineProperty(global, name, desc);
      else delete global[name];
    }
  }
});
