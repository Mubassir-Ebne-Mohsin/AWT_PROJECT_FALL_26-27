const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { JSDOM } = require("jsdom");
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");

const webSrc = path.resolve(__dirname, "../src");
const starter = require("../src/lib/region-lab-starter.json");
const { computePreviewEdgeFlow } = require("../src/lib/region-lab/preview-flow.ts");

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function setupDom(url = "http://localhost:3000/region-lab/experiments") {
  const dom = new JSDOM("<html><body><div id='root'></div></body></html>", { url });
  const savedGlobals = {};
  for (const key of [
    "window",
    "document",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "SVGElement",
    "Element",
    "Node",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
    "navigator",
    "matchMedia",
    "localStorage",
  ]) {
    savedGlobals[key] = Object.getOwnPropertyDescriptor(global, key);
    if (key === "matchMedia") {
      Object.defineProperty(global, key, {
        configurable: true,
        value: () => ({
          matches: false,
          addListener() {},
          removeListener() {},
          addEventListener() {},
          removeEventListener() {},
        }),
      });
    } else if (dom.window[key] !== undefined) {
      Object.defineProperty(global, key, { configurable: true, value: dom.window[key] });
    }
  }
  const prevAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const origCss = require.extensions[".css"];
  require.extensions[".css"] = () => {};

  const restore = () => {
    dom.window.close();
    require.extensions[".css"] = origCss;
    global.IS_REACT_ACT_ENVIRONMENT = prevAct;
    for (const [key, desc] of Object.entries(savedGlobals)) {
      if (desc) Object.defineProperty(global, key, desc);
      else delete global[key];
    }
  };
  return { dom, restore };
}

function makeChainScenario(depth) {
  const s = clone(starter);
  s.regions = ["us-east"];
  s.profiles = [s.profiles[0], s.profiles[1]];
  s.network = [s.network[0]];
  s.workload.baselineRps = 120;
  s.workload.regionalShares = [{ region: "us-east", shareBps: 10000 }];
  s.workload.operations = [
    { ...s.workload.operations[0], id: "read", shareBps: 10000, retry: { ...s.workload.operations[0].retry, maxAttempts: 1 } },
  ];
  const nodes = [
    { id: "c1", label: "Client", type: "client", region: "us-east", x: 0, y: 0 },
  ];
  for (let i = 0; i <= depth; i++) {
    nodes.push({
      id: `n${i}`,
      label: `App ${i}`,
      type: "app",
      region: "us-east",
      x: (i + 1) * 200,
      y: 0,
      profileId: "app_reference",
      profileVersion: 1,
      replicas: 1,
    });
  }
  const edges = [];
  for (let i = 0; i < depth; i++) {
    edges.push({
      id: `e${i}`,
      from: `n${i}`,
      to: `n${i + 1}`,
      operationIds: ["read"],
      dispatch: "all",
      weight: 1,
      mode: "sync",
    });
  }
  s.graph = { nodes, edges };
  s.routing = [
    {
      originRegion: "us-east",
      operationId: "read",
      policy: "explicit",
      primaryEntryNodeId: "n0",
      fallbackEntryNodeIds: [],
      detectionMs: 1000,
      switchMs: 500,
      failbackMs: 1000,
      returnOnRecovery: true,
    },
  ];
  return s;
}

function makeWeightedScenario() {
  const s = clone(starter);
  s.workload.baselineRps = 200;
  s.workload.regionalShares = [
    { region: "us-east", shareBps: 7000 },
    { region: "eu-west", shareBps: 3000 },
  ];
  s.workload.operations = [
    { ...s.workload.operations[0], id: "browse", shareBps: 6000 },
    { ...s.workload.operations[1], id: "checkout", shareBps: 4000 },
  ];
  s.graph.nodes.push({
    id: "db_b",
    label: "Secondary DB",
    type: "db",
    region: "eu-west",
    x: 500,
    y: 200,
    profileId: "db_reference",
    profileVersion: 1,
    replicas: 1,
  });
  // us_app -> primary (weight 3) & db_b (weight 1) for browse/checkout (weighted_one)
  // eu_app -> primary & db_b (all fan-out)
  s.graph.edges = [
    { id: "us_p", from: "us_app", to: "primary", operationIds: ["browse", "checkout"], dispatch: "weighted_one", weight: 3, mode: "sync" },
    { id: "us_s", from: "us_app", to: "db_b", operationIds: ["browse", "checkout"], dispatch: "weighted_one", weight: 1, mode: "sync" },
    { id: "eu_p", from: "eu_app", to: "primary", operationIds: ["browse"], dispatch: "all", weight: 1, mode: "sync" },
    { id: "eu_s", from: "eu_app", to: "db_b", operationIds: ["browse"], dispatch: "all", weight: 1, mode: "sync" },
  ];
  return s;
}

test("RegionTopologyPreview helper + DOM: starter 0x/1x/2x, labeling, suppressions, weighted_one, fan-out, and >12-hop DAG", async () => {
  const { dom, restore } = setupDom();
  const { createRoot } = require("react-dom/client");
  const { act } = React;
  const h = React.createElement;
  const previewPath = require.resolve(path.join(webSrc, "components/region-lab/region-topology-preview.tsx"));
  const savedPreview = require.cache[previewPath];
  delete require.cache[previewPath];
  const { RegionTopologyPreview } = require(previewPath);
  const root = createRoot(dom.window.document.getElementById("root"));

  const renderPreview = async (scenario, title = "Starter") => {
    await act(async () => {
      root.render(h(RegionTopologyPreview, { scenario, title }));
    });
    const pills = [...dom.window.document.querySelectorAll(".rl-edge-flow-label")].map((el) => el.textContent);
    const basisEl = dom.window.document.querySelector(".rl-preview-basis");
    const svg = dom.window.document.querySelector("svg[role='img']");
    return {
      pills,
      basisText: basisEl?.textContent ?? "",
      basisKind: basisEl?.getAttribute("data-flow-basis") ?? "",
      ariaLabel: svg?.getAttribute("aria-label") ?? "",
    };
  };

  try {
    // 1) Starter 0x: 0 offered, NO positive edge pills
    const s0 = clone(starter);
    s0.workload.schedule = [{ atSeconds: 0, multiplier: 0 }, { atSeconds: 20, multiplier: 0 }];
    const r0 = await renderPreview(s0, "Starter 0x");
    assert.deepEqual(r0.pills, []);
    assert.equal(r0.basisKind, "zero_offered");
    assert.match(r0.basisText, /0 rps offered/i);
    assert.match(r0.ariaLabel, /Zero offered traffic/i);

    // 2) Starter 1x: 100 offered, 50/s on us_db and eu_db
    const s1 = clone(starter);
    s1.workload.schedule = [{ atSeconds: 0, multiplier: 1 }, { atSeconds: 20, multiplier: 1 }];
    const r1 = await renderPreview(s1, "Starter 1x");
    assert.deepEqual(r1.pills, ["50/s", "50/s"]);
    assert.equal(r1.basisKind, "estimated_offered");
    assert.match(r1.basisText, /Estimated offered flow.*1×.*100 rps total/);
    assert.match(r1.ariaLabel, /Regional topology for Starter 1x:/);
    assert.match(r1.ariaLabel, /Estimated offered flow/);

    // 3) Starter 2x: 200 offered, 100/s on us_db and eu_db
    const s2 = clone(starter);
    s2.workload.schedule = [{ atSeconds: 0, multiplier: 2 }, { atSeconds: 20, multiplier: 2 }];
    const r2 = await renderPreview(s2, "Starter 2x");
    assert.deepEqual(r2.pills, ["100/s", "100/s"]);
    assert.equal(r2.basisKind, "estimated_offered");
    assert.match(r2.basisText, /Estimated offered flow.*2×.*200 rps total/);

    // 4) Suppression cases: variable schedule, nearest_healthy, outage, cache, cdn, retries, V2 DNS failover, V2 circuit breaker, queue/worker, cycle
    const suppressCases = [
      ["variable_schedule", (s) => { s.workload.schedule = [{ atSeconds: 0, multiplier: 1 }, { atSeconds: 20, multiplier: 2 }]; }],
      ["nearest_healthy", (s) => { s.routing[0].policy = "nearest_healthy"; }],
      ["outage", (s) => { s.outage = { id: "o1", scope: "application_deployment", region: "us-east", affectedNodeIds: ["us_app"], startSeconds: 1, durationSeconds: 5, inFlightPolicy: "abort_at_failed_node" }; }],
      ["probabilistic_node", (s) => { s.graph.nodes.push({ id: "cache1", label: "Cache", type: "cache", region: "us-east", x: 100, y: 100, profileId: "app_reference", profileVersion: 1, replicas: 1 }); }],
      ["probabilistic_node", (s) => { s.graph.nodes.push({ id: "cdn1", label: "CDN", type: "cdn", region: "us-east", x: 100, y: 100, profileId: "app_reference", profileVersion: 1, replicas: 1 }); }],
      ["retries", (s) => { s.workload.operations[0].retry.maxAttempts = 2; }],
      ["dns_failover", (s) => { s.schemaVersion = 2; s.engineContract = "region-lab-event-v2-draft"; s.extensions = { dnsFailover: { enabled: true } }; }],
      ["circuit_breaker", (s) => { s.schemaVersion = 2; s.engineContract = "region-lab-event-v2-draft"; s.extensions = { circuitBreakers: [{ id: "cb1", enabled: true }] }; }],
      ["async_queue", (s) => { s.graph.nodes.push({ id: "q1", label: "Queue", type: "queue", region: "us-east", x: 100, y: 100, profileId: "app_reference", profileVersion: 1, replicas: 1 }); }],
      ["cycle", (s) => { s.graph.edges.push({ id: "cyc", from: "primary", to: "us_app", operationIds: ["browse"], dispatch: "all", weight: 1, mode: "sync" }); }],
    ];

    for (const [expectedReason, mutate] of suppressCases) {
      const sc = clone(starter);
      mutate(sc);
      const calc = computePreviewEdgeFlow(sc);
      assert.equal(calc.edgeRps.size, 0, `Expected empty edge map for ${expectedReason}`);
      assert.equal(calc.basis.kind, "suppressed");
      assert.equal(calc.basis.reason, expectedReason);
      const domRes = await renderPreview(sc, expectedReason);
      assert.deepEqual(domRes.pills, [], `Expected no pills rendered for ${expectedReason}`);
      assert.equal(domRes.basisKind, "suppressed");
      assert.ok(domRes.ariaLabel.length > 20);
    }

    // 5) Unequal regional/operation shares + weighted_one (3:1) + all fan-out
    const ws = makeWeightedScenario();
    const wCalc = computePreviewEdgeFlow(ws);
    assert.equal(wCalc.basis.kind, "estimated_offered");
    // us-east gets 200 * 0.7 = 140 rps (browse 84 + checkout 56 = 140) -> 3:1 => 105 & 35
    // eu-west gets 200 * 0.3 = 60 rps; browse = 60 * 0.6 = 36 -> fan-out "all" => 36 on BOTH eu_p & eu_s
    assert.equal(wCalc.edgeRps.get("us_p"), 105);
    assert.equal(wCalc.edgeRps.get("us_s"), 35);
    assert.equal(wCalc.edgeRps.get("eu_p"), 36);
    assert.equal(wCalc.edgeRps.get("eu_s"), 36);

    // 6) Deep DAG (>12 hops: 15 edges) propagates all the way with NO silent truncation
    const deep = makeChainScenario(15);
    const dCalc = computePreviewEdgeFlow(deep);
    assert.equal(dCalc.basis.kind, "estimated_offered");
    assert.equal(dCalc.edgeRps.get("e0"), 120);
    assert.equal(dCalc.edgeRps.get("e14"), 120);
    assert.equal(dCalc.edgeRps.size, 15);
  } finally {
    await act(async () => root.unmount());
    if (savedPreview) require.cache[previewPath] = savedPreview;
    else delete require.cache[previewPath];
    restore();
  }
});

test("RegionLab dashboard (25 experiments): server search/sort/filter, concurrency limit, stale-response guard, account isolation, failed previews, and states", async () => {
  const { dom, restore } = setupDom("http://localhost:3000/region-lab/experiments");
  const { createRoot } = require("react-dom/client");
  const { act } = React;
  const h = React.createElement;

  const mockedPaths = [
    require.resolve("next/navigation"),
    require.resolve("next/link"),
    require.resolve(path.join(webSrc, "components/auth/auth-provider.tsx")),
    require.resolve(path.join(webSrc, "components/shell/top-bar.tsx")),
    require.resolve(path.join(webSrc, "components/region-lab/regional-canvas.tsx")),
    require.resolve(path.join(webSrc, "components/region-lab/properties-panel.tsx")),
    require.resolve(path.join(webSrc, "lib/api/client.ts")),
    require.resolve(path.join(webSrc, "components/region-lab/region-lab.tsx")),
  ];
  const savedCache = new Map(mockedPaths.map((p) => [p, require.cache[p]]));

  let currentOwner = "owner-a";
  let currentUser = { id: "owner-a", displayName: "Alice", email: "alice@example.test", roles: ["user"] };
  const requests = [];
  let inFlightPreviews = 0;
  let maxInFlightPreviews = 0;
  let failPreviewIds = new Set();
  let forceListError = false;
  let delayNextListPromise = null;
  let forceLegacyResponse = false;

  const makeItems = (owner) => {
    if (owner === "owner-empty") return [];
    const count = owner === "owner-b" ? 3 : 25;
    const baseMs = Date.parse("2026-12-01T00:00:00.000Z");
    return Array.from({ length: count }, (_, idx) => {
      const i = idx + 1;
      const isV2 = i % 3 === 0 || (owner === "owner-a" && i === 25);
      const sc = clone(starter);
      sc.schemaVersion = isV2 ? 2 : 1;
      sc.engineContract = isV2 ? "region-lab-event-v2-draft" : "region-lab-event-v1-draft";
      const id = `exp-${owner}-${String(i).padStart(2, "0")}`;
      let name = owner === "owner-b" ? `Private B ${i}` : `Experiment ${String(i).padStart(2, "0")}`;
      let description = `Topology note ${i}`;
      let updatedAt = new Date(baseMs + i * 60_000).toISOString();
      if (owner === "owner-a" && i === 1) {
        name = "Beyond Page One Exact";
        description = "Hidden oldest item";
        updatedAt = new Date(baseMs + 1000).toISOString();
      }
      if (owner === "owner-a" && i === 2) {
        name = "Desc Holder";
        description = "only-in-description-xyz";
      }
      return {
        id,
        name,
        description,
        revision: (i % 4) + 1,
        createdAt: new Date(baseMs + i * 60_000).toISOString(),
        updatedAt,
        engineVersion: isV2 ? "region-v2" : "region-v1",
        calibration: "uncalibrated",
        schemaVersion: isV2 ? 2 : 1,
        nodeCount: sc.graph.nodes.length,
        edgeCount: sc.graph.edges.length,
        regions: sc.regions,
        baselineRps: sc.workload.baselineRps,
        _scenario: sc,
      };
    });
  };

  const stores = {
    "owner-a": makeItems("owner-a"),
    "owner-b": makeItems("owner-b"),
    "owner-empty": [],
  };

  const serveList = (url) => {
    const parsed = new URL("http://localhost" + url);
    const q = (parsed.searchParams.get("q") ?? "").trim().toLowerCase();
    const sort = parsed.searchParams.get("sort") ?? "created";
    const sv = parsed.searchParams.get("schemaVersion");
    const limit = Number(parsed.searchParams.get("limit") ?? 20);
    const cursor = parsed.searchParams.get("cursor");
    const all = stores[currentOwner] ?? [];
    const summary = {
      totalExperiments: all.length,
      totalRevisions: all.reduce((s, x) => s + x.revision, 0),
      v1Count: all.filter((x) => x.schemaVersion === 1).length,
      v2Count: all.filter((x) => x.schemaVersion === 2).length,
      totalNodes: all.reduce((s, x) => s + x.nodeCount, 0),
      totalEdges: all.reduce((s, x) => s + x.edgeCount, 0),
    };
    let rows = all.filter((x) => {
      if (sv === "1" && x.schemaVersion !== 1) return false;
      if (sv === "2" && x.schemaVersion !== 2) return false;
      if (!q) return true;
      return x.name.toLowerCase().includes(q) || x.description.toLowerCase().includes(q);
    });
    rows = rows.slice().sort((a, b) => {
      if (sort === "name") return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      if (sort === "revision") return b.revision - a.revision;
      if (sort === "updated") return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
    const offset = cursor ? Number(cursor) : 0;
    const slice = rows.slice(offset, offset + limit).map(({ _scenario, ...pub }) => pub);
    const nextCursor = offset + limit < rows.length ? String(offset + limit) : null;
    if (forceLegacyResponse) {
      // Omit totalCount, filteredCount, summary, schemaVersion to verify legacy fallback never counts missing previews as V1
      return {
        items: slice.map(({ schemaVersion, nodeCount, edgeCount, regions, baselineRps, ...legacy }) => legacy),
        nextCursor,
      };
    }
    return {
      items: slice,
      nextCursor,
      totalCount: all.length,
      filteredCount: rows.length,
      summary,
    };
  };

  require.cache[require.resolve("next/navigation")] = {
    exports: {
      usePathname: () => "/region-lab/experiments",
      useRouter: () => ({ push() {}, replace() {}, back() {}, forward() {} }),
    },
  };
  require.cache[require.resolve("next/link")] = {
    exports: { __esModule: true, default: ({ children, ...props }) => h("a", props, children) },
  };
  require.cache[require.resolve(path.join(webSrc, "components/auth/auth-provider.tsx"))] = {
    exports: { useAuth: () => ({ status: "authed", user: currentUser }) },
  };
  require.cache[require.resolve(path.join(webSrc, "components/shell/top-bar.tsx"))] = {
    exports: { TopBarUtilities: () => null },
  };
  require.cache[require.resolve(path.join(webSrc, "components/region-lab/regional-canvas.tsx"))] = {
    exports: { RegionalCanvas: () => null },
  };
  require.cache[require.resolve(path.join(webSrc, "components/region-lab/properties-panel.tsx"))] = {
    exports: { RegionPropertiesPanel: () => null },
  };
  require.cache[require.resolve(path.join(webSrc, "lib/api/client.ts"))] = {
    exports: {
      api: async (url) => {
        requests.push(url);
        if (url.startsWith("/region-lab/experiments?")) {
          if (forceListError) {
            const err = new Error("Simulated server outage");
            err.status = 500;
            throw err;
          }
          if (delayNextListPromise) {
            const d = delayNextListPromise;
            delayNextListPromise = null;
            return d;
          }
          return serveList(url);
        }
        const detailMatch = url.match(/^\/region-lab\/experiments\/([^?]+)$/);
        if (detailMatch) {
          const targetId = detailMatch[1];
          inFlightPreviews++;
          if (inFlightPreviews > maxInFlightPreviews) maxInFlightPreviews = inFlightPreviews;
          await new Promise((r) => setTimeout(r, 15));
          inFlightPreviews--;
          if (failPreviewIds.has(targetId)) {
            const err = new Error("Preview failed");
            err.status = 503;
            throw err;
          }
          const found = (stores[currentOwner] ?? []).find((x) => x.id === targetId);
          return found ? { ...found, scenario: found._scenario } : null;
        }
        return { items: [], nextCursor: null };
      },
    },
  };

  delete require.cache[require.resolve(path.join(webSrc, "components/region-lab/region-lab.tsx"))];
  const { RegionLab } = require(path.join(webSrc, "components/region-lab/region-lab.tsx"));

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const root = createRoot(dom.window.document.getElementById("root"));
  const rerender = async () => {
    await act(async () => {
      root.render(
        h(QueryClientProvider, { client: queryClient }, h(RegionLab, { view: "experiments" })),
      );
    });
  };
  const flush = async (ms = 80) => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
  };
  const setInputValue = async (el, val) => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
    await act(async () => {
      setter.call(el, val);
      el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      el.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
  };

  try {
    // 1) Initial load of 25 experiments: verifies summary totals (25), page size (20), concurrency cap <= 4, failed preview handling
    failPreviewIds = new Set(["exp-owner-a-25"]);
    await rerender();
    await flush(250);

    const cardTitles = () =>
      [...dom.window.document.querySelectorAll(".rl-exp-card-title")].map((el) => el.textContent);
    assert.equal(cardTitles().length, 20);
    assert.ok(maxInFlightPreviews <= 4, `Expected preview concurrency <= 4, got ${maxInFlightPreviews}`);
    assert.ok(requests.some((u) => u.includes("sort=updated") && u.includes("limit=20")));
    assert.match(dom.window.document.querySelector(".rl-dash-count").textContent, /Showing 20 of 25 matching/);
    assert.equal(
      dom.window.document.querySelector(".rl-dash-readout strong").textContent,
      "25",
    );
    // Failed preview card still shows authoritative V2 badge + Preview unavailable message
    const failedCard = [...dom.window.document.querySelectorAll(".rl-exp-card")].find((c) =>
      c.textContent.includes("Experiment 25"),
    );
    assert.ok(failedCard, "Expected Experiment 25 card");
    assert.match(failedCard.textContent, /V2 POLICIES/);
    assert.match(failedCard.textContent, /Preview unavailable/);

    // 2) Paginate to page 2, then change search -> cursor must reset!
    const olderBtn = [...dom.window.document.querySelectorAll("button")].find((b) =>
      b.textContent.includes("Older experiments"),
    );
    assert.ok(olderBtn);
    await act(async () => olderBtn.click());
    await flush(150);
    assert.equal(cardTitles().length, 5);
    assert.ok(requests.some((u) => u.includes("cursor=20")));

    // Switching sort to Name (A–Z) resets cursor and shows sort-appropriate pager label "Next page"
    const sortSelect = dom.window.document.querySelector("select[aria-label='Sort experiments']");
    const selectSetter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value").set;
    await act(async () => {
      selectSetter.call(sortSelect, "name");
      sortSelect.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    await flush(150);
    assert.ok(
      [...dom.window.document.querySelectorAll(".rl-dash-pager button")].some((b) => b.textContent.trim() === "Next page"),
      "Pager must display 'Next page' when sort is Name (A–Z)",
    );
    const nextPageBtn = [...dom.window.document.querySelectorAll(".rl-dash-pager button")].find(
      (b) => b.textContent.trim() === "Next page",
    );
    await act(async () => nextPageBtn.click());
    await flush(150);
    assert.ok(
      [...dom.window.document.querySelectorAll(".rl-dash-pager button")].some((b) => b.textContent.trim() === "First page"),
      "Pager must display 'First page' on page 2 when sort is Name (A–Z)",
    );

    // Exact-name search beyond page 1
    const searchInput = dom.window.document.querySelector("input[aria-label='Search experiments']");
    await setInputValue(searchInput, "Beyond Page One Exact");
    await flush(150);
    assert.deepEqual(cardTitles(), ["Beyond Page One Exact"]);
    const lastSearchReq = requests.filter((u) => u.includes("Beyond+Page+One+Exact")).at(-1);
    assert.ok(lastSearchReq, "Expected server search query with Beyond+Page+One+Exact");
    assert.equal(lastSearchReq.includes("cursor="), false, "Changing search must reset cursor");

    // Description-only search
    await setInputValue(searchInput, "only-in-description-xyz");
    await flush(150);
    assert.deepEqual(cardTitles(), ["Desc Holder"]);

    // 3) Out-of-order delayed response must NOT overwrite newer selection!
    let resolveSlow;
    delayNextListPromise = new Promise((res) => { resolveSlow = res; });
    await setInputValue(searchInput, "SlowOldQuery");
    await flush(20);
    // Now immediately switch to a newer query that resolves first
    await setInputValue(searchInput, "Desc Holder");
    await flush(120);
    assert.deepEqual(cardTitles(), ["Desc Holder"]);
    // Now resolve the stale slow response with completely different data
    await act(async () => {
      resolveSlow({
        items: [{ id: "stale-id", name: "STALE OVERWRITE", description: "", revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), schemaVersion: 1, nodeCount: 2, edgeCount: 1, regions: ["us-east"], baselineRps: 10 }],
        nextCursor: null,
        totalCount: 1,
        filteredCount: 1,
        summary: { totalExperiments: 1, totalRevisions: 1, v1Count: 1, v2Count: 0, totalNodes: 2, totalEdges: 1 },
      });
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.deepEqual(cardTitles(), ["Desc Holder"], "Stale delayed response must never overwrite newer search");

    // 4) Clear search and verify editing an older experiment moves it first under Recently updated
    await setInputValue(searchInput, "");
    stores["owner-a"].find((x) => x.id === "exp-owner-a-01").updatedAt = new Date("2027-01-01T00:00:00.000Z").toISOString();
    await act(async () => {
      queryClient.invalidateQueries({ queryKey: ["region", "owner-a"] });
    });
    await flush(200);
    assert.equal(cardTitles()[0], "Beyond Page One Exact");

    // 5) V1 / V2 authoritative filtering independent of failed previews
    const v1Btn = [...dom.window.document.querySelectorAll("button")].find((b) => b.textContent === "V1");
    await act(async () => v1Btn.click());
    await flush(150);
    assert.ok(requests.some((u) => u.includes("schemaVersion=1")));
    assert.equal(
      cardTitles().includes("Experiment 25"),
      false,
      "Failed V2 preview must NEVER appear under V1 filter",
    );

    const v2Btn = [...dom.window.document.querySelectorAll("button")].find((b) => b.textContent === "V2");
    await act(async () => v2Btn.click());
    await flush(150);
    assert.ok(requests.some((u) => u.includes("schemaVersion=2")));
    assert.ok(cardTitles().includes("Experiment 25"));

    // 6) No matches + Clear filters
    await setInputValue(searchInput, "absolutely-no-match-999");
    await flush(120);
    assert.match(dom.window.document.body.textContent, /No matching experiments/);
    const clearBtn = [...dom.window.document.querySelectorAll("button")].find((b) => b.textContent === "Clear filters");
    await act(async () => clearBtn.click());
    await flush(150);
    assert.equal(cardTitles().length, 20);

    // 7) Account switch clears previous owner's experiments & counts
    currentOwner = "owner-b";
    currentUser = { id: "owner-b", displayName: "Bob", email: "bob@example.test", roles: ["user"] };
    await rerender();
    await flush(150);
    assert.equal(cardTitles().length, 3);
    assert.ok(cardTitles().every((t) => t.startsWith("Private B ")));
    assert.equal(dom.window.document.querySelector(".rl-dash-readout strong").textContent, "3");

    // 8) Empty account state
    currentOwner = "owner-empty";
    currentUser = { id: "owner-empty", displayName: "Eve", email: "eve@example.test", roles: ["user"] };
    await rerender();
    await flush(120);
    assert.match(dom.window.document.body.textContent, /Your first regional experiment starts here/);

    // 9) Error state with working Retry button (list query has retry: 1 with ~1s backoff)
    forceListError = true;
    currentOwner = "owner-b";
    currentUser = { id: "owner-b", displayName: "Bob", email: "bob@example.test", roles: ["user"] };
    await act(async () => queryClient.removeQueries());
    await rerender();
    for (let attempt = 0; attempt < 25; attempt++) {
      if (/Could not load experiments/.test(dom.window.document.body.textContent)) break;
      await flush(100);
    }
    assert.match(dom.window.document.body.textContent, /Could not load experiments/);
    forceListError = false;
    const retryBtns = [...dom.window.document.querySelectorAll("button")].filter((b) => b.textContent === "Retry");
    assert.ok(retryBtns.length > 0);
    await act(async () => retryBtns.at(-1).click());
    await flush(150);
    assert.equal(cardTitles().length, 3);

    // 10) Legacy response (no summary / schemaVersion) with failed previews NEVER counts missing previews as V1
    forceLegacyResponse = true;
    failPreviewIds = new Set(["exp-owner-b-01", "exp-owner-b-02", "exp-owner-b-03"]);
    await act(async () => queryClient.removeQueries());
    await rerender();
    await flush(150);
    assert.match(dom.window.document.querySelector(".rl-dash-readouts").textContent, /On loaded page/);
    const v1BtnLegacy = [...dom.window.document.querySelectorAll("button")].find((b) => b.textContent === "V1");
    await act(async () => v1BtnLegacy.click());
    await flush(100);
    assert.equal(cardTitles().length, 0, "Failed/missing previews in legacy fallback must NEVER be counted as V1");
  } finally {
    await act(async () => root.unmount());
    queryClient.clear();
    for (const [p, entry] of savedCache.entries()) {
      if (entry) require.cache[p] = entry;
      else delete require.cache[p];
    }
    restore();
  }
});

test("RegionLab real-header integration: renders inside REAL <UiProvider> with REAL <TopBarUtilities> and usePathname", async () => {
  const { dom, restore } = setupDom("http://localhost:3000/region-lab/experiments");
  const { createRoot } = require("react-dom/client");
  const { act } = React;
  const h = React.createElement;

  const mockedPaths = [
    require.resolve("next/navigation"),
    require.resolve("next/link"),
    require.resolve(path.join(webSrc, "components/auth/auth-provider.tsx")),
    require.resolve(path.join(webSrc, "components/notifications/notification-bell.tsx")),
    require.resolve(path.join(webSrc, "components/shell/theme-select.tsx")),
    require.resolve(path.join(webSrc, "lib/api/client.ts")),
    require.resolve(path.join(webSrc, "components/region-lab/region-lab.tsx")),
  ];
  const savedCache = new Map(mockedPaths.map((p) => [p, require.cache[p]]));

  const root = createRoot(dom.window.document.getElementById("root"));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    require.cache[require.resolve("next/navigation")] = {
      exports: {
        usePathname: () => "/region-lab/experiments",
        useRouter: () => ({ push() {}, replace() {}, back() {}, forward() {} }),
      },
    };
    require.cache[require.resolve("next/link")] = {
      exports: { __esModule: true, default: ({ children, ...props }) => h("a", props, children) },
    };
    require.cache[require.resolve(path.join(webSrc, "components/auth/auth-provider.tsx"))] = {
      exports: {
        initialsOf: (s) => (s || "U").slice(0, 2).toUpperCase(),
        useAuth: () => ({
          status: "authed",
          user: { id: "u1", displayName: "Real Header User", email: "rh@example.test", roles: ["user"] },
          signOut: async () => {},
        }),
      },
    };
    require.cache[require.resolve(path.join(webSrc, "components/notifications/notification-bell.tsx"))] = {
      exports: { NotificationBell: () => null },
    };
    require.cache[require.resolve(path.join(webSrc, "components/shell/theme-select.tsx"))] = {
      exports: { ThemeSelect: () => h("button", { type: "button", "aria-label": "Theme" }, "Theme") },
    };
    require.cache[require.resolve(path.join(webSrc, "lib/api/client.ts"))] = {
      exports: {
        api: async () => ({
          items: [],
          nextCursor: null,
          totalCount: 0,
          filteredCount: 0,
          summary: { totalExperiments: 0, totalRevisions: 0, v1Count: 0, v2Count: 0, totalNodes: 0, totalEdges: 0 },
        }),
      },
    };

    delete require.cache[require.resolve(path.join(webSrc, "components/region-lab/region-lab.tsx"))];
    const { UiProvider } = require(path.join(webSrc, "components/shell/ui-provider.tsx"));
    const { RegionLab } = require(path.join(webSrc, "components/region-lab/region-lab.tsx"));

    await act(async () => {
      root.render(
        h(
          QueryClientProvider,
          { client: queryClient },
          h(UiProvider, null, h(RegionLab, { view: "experiments" })),
        ),
      );
      await new Promise((r) => setTimeout(r, 60));
    });

    assert.ok(dom.window.document.querySelector("button[aria-label='StressForge Assistant']"), "Real TopBarUtilities assistant button must render");
    assert.ok(dom.window.document.querySelector("button[aria-label='Account menu']"), "Real TopBarUtilities account menu must render");
    assert.ok(dom.window.document.querySelector("h1")?.textContent === "Your experiments");
    assert.match(dom.window.document.body.textContent, /Signed in as Real Header User/);
  } finally {
    await act(async () => root.unmount());
    queryClient.clear();
    for (const [p, entry] of savedCache.entries()) {
      if (entry) require.cache[p] = entry;
      else delete require.cache[p];
    }
    restore();
  }
});
