const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { validateRegionLabScenario } = require("@/lib/region-lab/contract");
const {
  buildTopologyResultLinkage,
  classifyRegionLabUiState,
  formatVerdictBadge,
} = require("@/lib/region-lab/result-linkage");
const {
  M5_PERF_PROTOCOL_VERSION,
  M5_PERF_THRESHOLDS,
  buildRepresentativeV2Fixture,
  buildMaxSupportedV2Fixture,
  wcagContrastRatio,
} = require("@/lib/region-lab/m5-perf-fixtures");

test("OFF-02 preregistered representative (6n/3e) and max-supported (36n/120e) V2 fixtures pass full scenario validation", () => {
  const rep = buildRepresentativeV2Fixture();
  assert.equal(rep.schemaVersion, 2);
  assert.equal(rep.graph.nodes.length, M5_PERF_THRESHOLDS.representative.expectedNodes);
  assert.equal(rep.graph.edges.length, M5_PERF_THRESHOLDS.representative.expectedEdges);
  const repRes = validateRegionLabScenario(rep);
  assert.equal(repRes.ok, true, JSON.stringify(repRes.errors));

  const max = buildMaxSupportedV2Fixture();
  assert.equal(max.schemaVersion, 2);
  assert.equal(max.regions.length, 3);
  assert.equal(max.graph.nodes.length, 36);
  assert.equal(max.graph.edges.length, 120);
  const maxRes = validateRegionLabScenario(max);
  assert.equal(maxRes.ok, true, JSON.stringify(maxRes.errors));
});

test("OFF-02 M5 performance protocol freezes declared 8 GiB hardware, objective thresholds, and 6 responsive viewports", () => {
  assert.equal(M5_PERF_THRESHOLDS.protocolVersion, M5_PERF_PROTOCOL_VERSION);
  assert.equal(M5_PERF_THRESHOLDS.declaredHardware.ramGiB, 8);
  assert.equal(M5_PERF_THRESHOLDS.declaredHardware.minimumFreeRamMiB, 2048);
  assert.equal(M5_PERF_THRESHOLDS.declaredHardware.minimumLogicalCpus, 4);
  assert.equal(M5_PERF_THRESHOLDS.declaredHardware.acPowerRequired, true);
  assert.equal(M5_PERF_THRESHOLDS.representative.maxSimulationRequestsDuringGesture, 0);
  assert.equal(M5_PERF_THRESHOLDS.representative.maxWorkspaceRerendersDuringDrag, 0);
  assert.equal(M5_PERF_THRESHOLDS.maxSupported.maxSimulationRequestsDuringGesture, 0);
  assert.equal(M5_PERF_THRESHOLDS.maxSupported.maxWorkspaceRerendersDuringDrag, 0);
  assert.equal(M5_PERF_THRESHOLDS.maxSupported.maxUndoActionsPerDrag, 1);
  assert.equal(M5_PERF_THRESHOLDS.a11yViewports.length, 6);
  assert.ok(M5_PERF_THRESHOLDS.wcagContrastMinRatioAA >= 4.5);
});

test("OFF-02 M4 topology-result linkage links recorded telemetry, V2 extensions, and marks bottleneck explicitly derived", () => {
  const scenario = buildRepresentativeV2Fixture();
  const resultPayload = {
    experimentRevision: 3,
    isCurrentRevision: true,
    wireVersion: "region-lab-result-v3",
    regions: [
      { region: "us-east", verdict: "fail", offeredRequests: 2000, successfulRequests: 1600, errorRateRatio: 0.2, latency: { p95Ms: 145 } },
      { region: "eu-west", verdict: "pass", offeredRequests: 1000, successfulRequests: 998, errorRateRatio: 0.002, latency: { p95Ms: 28 } },
    ],
    components: [
      { nodeId: "us_clients", utilizationRatio: 1.0, errorRateRatio: 0.95, latency: { p95Ms: 2500 }, requests: 2000 },
      { nodeId: "us_app", utilizationRatio: 0.55, errorRateRatio: 0.01, latency: { p95Ms: 32 }, queueWait: { p95Ms: 4 }, requests: 2000 },
      { nodeId: "us_pool", utilizationRatio: 0.94, errorRateRatio: 0.18, latency: { p95Ms: 120 }, queueWait: { p95Ms: 88 }, requests: 2000 },
      { nodeId: "primary", utilizationRatio: 0.72, errorRateRatio: 0.02, latency: { p95Ms: 18 }, requests: 1600 },
    ],
    extensions: {
      connectionPools: [{ poolId: "us_pool", targetDbNodeId: "primary", occupancyRatio: 0.96, calls: 2000 }],
      circuitBreakers: [{ breakerId: "cb_us_pool", edgeId: "e_us_pool", rejectedOpenCalls: 42 }],
      autoscaleControllers: [{ controllerId: "as_us_app", targetNodeId: "us_app", maxReadyReplicas: 4 }],
      retryBudgets: [{ budgetId: "rb_global", scopeKind: "global", scopeTarget: "global", retriesGranted: 80 }],
      dnsFailover: { totalResolutions: 3000, cacheHits: 2990, cacheMisses: 10 },
    },
  };

  const linkage = buildTopologyResultLinkage(scenario, resultPayload);
  assert.ok(linkage);
  assert.equal(linkage.recordedRevision, 3);
  assert.equal(linkage.isCurrentRevision, true);
  assert.equal(linkage.nodeById.us_pool.recorded.provenance, "recorded");
  assert.equal(linkage.regionById["us-east"].provenance, "recorded");
  // Client nodes must NEVER be chosen as server bottleneck; us_pool has highest stress (util 0.96 + err 0.18 + open breaker rejections)
  assert.ok(linkage.derivedBottleneck);
  assert.equal(linkage.derivedBottleneck.nodeId, "us_pool");
  assert.equal(linkage.derivedBottleneck.provenance, "derived");
  assert.equal(linkage.nodeById.us_pool.isDerivedBottleneck, true);
  assert.equal(linkage.nodeById.us_clients.isDerivedBottleneck, false);
  assert.equal(linkage.nodeById.us_pool.attachedExtensions.pools.length, 1);
  assert.equal(linkage.nodeById.us_pool.attachedExtensions.breakers.length, 1);
  assert.equal(linkage.nodeById.us_app.attachedExtensions.autoscalers.length, 1);
  assert.equal(linkage.nodeById.us_app.attachedExtensions.dnsRelevant, true);
  assert.match(linkage.derivedNotice, /derived/i);
  assert.match(linkage.derivedNotice, /Recorded telemetry/);
});

test("OFF-02 M5 verdict badges and UI state classifier cover all 7 required states with non-color-only text", () => {
  for (const [raw, expectedSymbol, expectedTone] of [
    ["pass", "PASS", "pass"],
    ["fail", "FAIL", "fail"],
    ["inconclusive", "INCONCLUSIVE", "warn"],
    [null, "UNAVAILABLE", "neutral"],
  ]) {
    const b = formatVerdictBadge(raw);
    assert.equal(b.symbol, expectedSymbol);
    assert.equal(b.tone, expectedTone);
    assert.equal(b.nonColorText, true);
    assert.ok(b.ariaLabel.includes(expectedSymbol === "UNAVAILABLE" ? "unavailable" : expectedSymbol));
  }

  const offline = classifyRegionLabUiState({ online: false });
  assert.equal(offline.kind, "offline");
  assert.equal(offline.role, "alert");
  assert.equal(offline.blocksMutation, true);

  const forbidden = classifyRegionLabUiState({ online: true, httpStatus: 403 });
  assert.equal(forbidden.kind, "forbidden");
  assert.equal(forbidden.role, "alert");
  assert.equal(forbidden.blocksMutation, true);

  assert.equal(classifyRegionLabUiState({ online: true, loading: true }).kind, "loading");
  assert.equal(classifyRegionLabUiState({ online: true, runStatus: "cancelled" }).kind, "cancelled");
  assert.equal(classifyRegionLabUiState({ online: true, runStatus: "failed" }).kind, "failed");
  assert.equal(classifyRegionLabUiState({ online: true, isCurrentRevision: false }).kind, "stale");
  assert.equal(classifyRegionLabUiState({ online: true, dirty: true }).kind, "stale");
  assert.equal(classifyRegionLabUiState({ online: true, empty: true }).kind, "empty");
  assert.equal(classifyRegionLabUiState({ online: true }).kind, "ready");
});

test("OFF-02 M5 dark and light palette & badge color pairs satisfy >= 4.5:1 WCAG AA contrast", () => {
  const pairs = [
    // Dark theme
    ["#e2edf2", "#111d27", "dark text on panel"],
    ["#a5bdc8", "#111d27", "dark muted on panel"],
    ["#59dec4", "#111d27", "dark accent on panel"],
    ["#8ef2dd", "#133834", "dark recorded pill"],
    ["#ffd48a", "#332510", "dark derived pill"],
    ["#8ff5c6", "#12392b", "dark verdict pass"],
    ["#ffaba8", "#40161a", "dark verdict fail"],
    ["#ffd78c", "#3b280e", "dark verdict warn"],
    // Light theme
    ["#122d38", "#ffffff", "light text on panel"],
    ["#43636f", "#ffffff", "light muted on panel"],
    ["#086b60", "#ffffff", "light accent on panel"],
    ["#0b5345", "#dff5ef", "light recorded pill"],
    ["#7a4100", "#fef1d8", "light derived/warn pill"],
    ["#0d522f", "#dff5e8", "light verdict pass"],
    ["#8f1919", "#fde4e4", "light verdict fail"],
  ];
  for (const [fg, bg, label] of pairs) {
    const ratio = wcagContrastRatio(fg, bg);
    assert.ok(ratio >= M5_PERF_THRESHOLDS.wcagContrastMinRatioAA, `${label} contrast ${ratio} < 4.5`);
  }
});

test("OFF-02 canvas and properties panel isolate drag/pan previews and memoize to prevent whole-workspace rerenders", () => {
  const canvasSrc = fs.readFileSync(path.resolve(__dirname, "../src/components/region-lab/regional-canvas.tsx"), "utf8");
  const propsSrc = fs.readFileSync(path.resolve(__dirname, "../src/components/region-lab/properties-panel.tsx"), "utf8");
  assert.match(canvasSrc, /export const RegionalCanvas = memo\(/);
  assert.match(propsSrc, /export const RegionPropertiesPanel = memo\(/);
  assert.match(canvasSrc, /setLocalViewport\(preview\.viewport\)/);
  assert.match(canvasSrc, /setLocalGesture\(preview\.gesture\)/);
  assert.match(canvasSrc, /aria-live="polite"/);
  assert.match(canvasSrc, /Bottleneck \(derived\)/);
});
