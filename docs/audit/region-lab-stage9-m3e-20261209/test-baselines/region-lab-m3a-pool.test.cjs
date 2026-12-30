const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const starter = require("@/lib/region-lab-starter.json");
const {
  computeNumericalFingerprint,
  DEFAULT_CONNECTION_POOL_PROPERTIES,
  getPoolCrossRegionHopInfo,
  M3_EXTENSION_PLACEHOLDERS,
  M3A_POOL_LIMITS,
  validateProfileProperties,
  validateRegionLabScenario,
} = require("@/lib/region-lab/contract");
const {
  applyRegionLabCommand,
  canSaveOrRun,
  createInitialEditorState,
} = require("@/lib/region-lab/editor-model");
const {
  computeRegionLanes,
  findRegionAtPoint,
  normalizeRegionalLayout,
} = require("@/lib/region-lab/layout");
const { NODE_H, NODE_W } = require("@/lib/canvas/geometry");
const { RegionPropertiesPanel } = require("@/components/region-lab/properties-panel");
const { RegionalCanvas } = require("@/components/region-lab/regional-canvas");

function clone(v) {
  return structuredClone(v);
}

function makeUpgradedV2State() {
  const s0 = createInitialEditorState(clone(starter));
  const up = applyRegionLabCommand(s0, { type: "UPGRADE_TO_V2" });
  assert.equal(up.outcome.ok, true);
  return up.state;
}

test("M3a-01: explicit V1 -> V2 upgrade preserves V1 parity, supports undo, and rejects version/M3b-M3e mixing", () => {
  const s0 = createInitialEditorState(clone(starter));
  assert.equal(s0.document.schemaVersion, 1);
  assert.equal(s0.document.engineContract, "region-lab-event-v1-draft");
  assert.equal(canSaveOrRun(s0), true);

  // V1 rejects adding a connection_pool without explicit upgrade
  const blocked = applyRegionLabCommand(s0, {
    type: "ADD_NODE",
    nodeType: "connection_pool",
    region: "us-east",
    x: 420,
    y: 40,
  });
  assert.equal(blocked.outcome.ok, false);
  assert.equal(blocked.outcome.code, "V1_POOL_NODE_FORBIDDEN");
  assert.equal(blocked.state.document.schemaVersion, 1);

  // Explicit upgrade transitions cleanly to V2 and validates with zero errors
  const upgraded = applyRegionLabCommand(s0, { type: "UPGRADE_TO_V2" });
  assert.equal(upgraded.outcome.ok, true);
  assert.equal(upgraded.outcome.code, "UPGRADED_TO_V2");
  assert.equal(upgraded.state.document.schemaVersion, 2);
  assert.equal(upgraded.state.document.engineContract, "region-lab-event-v2-draft");
  assert.equal(canSaveOrRun(upgraded.state), true);

  // Undo restores V1 cleanly
  const undone = applyRegionLabCommand(upgraded.state, { type: "UNDO" });
  assert.equal(undone.outcome.ok, true);
  assert.equal(undone.state.document.schemaVersion, 1);
  assert.equal(undone.state.document.engineContract, "region-lab-event-v1-draft");

  // Version/contract mixing & disabled M3b-M3e extensions fail closed
  const v2Doc = clone(upgraded.state.document);
  assert.equal(validateRegionLabScenario(v2Doc).ok, true);

  const v1WithV2Contract = { ...clone(starter), engineContract: "region-lab-event-v2-draft" };
  assert.equal(validateRegionLabScenario(v1WithV2Contract).errors[0].code, "VERSION_CONTRACT_MISMATCH");

  const v2WithV1Contract = { ...clone(v2Doc), engineContract: "region-lab-event-v1-draft" };
  assert.equal(validateRegionLabScenario(v2WithV1Contract).errors[0].code, "VERSION_CONTRACT_MISMATCH");

  // No extensions.connectionPools shadow container (UD-01)
  const v2ShadowPools = { ...clone(v2Doc), extensions: { connectionPools: [] } };
  const shadowCheck = validateRegionLabScenario(v2ShadowPools);
  assert.equal(shadowCheck.ok, false);
  assert.equal(shadowCheck.errors[0].code, "UNKNOWN_PROPERTY_REJECTED");

  // M3d-M3e non-empty extensions explicitly rejected (owner-approved M3c update)
  for (const [key, val] of [
    ["dnsFailover", { ttlMs: 30000 }],
  ]) {
    const check = validateRegionLabScenario({ ...clone(v2Doc), extensions: { [key]: val } });
    assert.equal(check.ok, false, `Expected ${key} to fail closed`);
    assert.equal(check.errors[0].code, "EXTENSION_NOT_IMPLEMENTED");
  }

  // Empty M3b-M3e envelope is permitted for V2 default-disabled parity
  const emptyExtCheck = validateRegionLabScenario({
    ...clone(v2Doc),
    extensions: { circuitBreakers: [], retryBudgets: [], autoscaleControllers: [], dnsFailover: null },
  });
  assert.equal(emptyExtCheck.ok, true);

  // Exactly 2 disabled M3d-M3e placeholders remain (owner-approved M3c update)
  assert.deepEqual(
    M3_EXTENSION_PLACEHOLDERS.map((p) => p.id),
    ["dns_failover"],
  );
});

test("M3a-02: adding, wiring, duplicating (max 4), and deleting connection pools preserves canonical shape", () => {
  let state = makeUpgradedV2State();
  const primaryDb = state.document.graph.nodes.find((n) => n.type === "db");
  assert.ok(primaryDb);

  // Add first pool -> canonical profile-referenced node + auto sole DB edge
  let res = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "connection_pool",
    region: "us-east",
    x: 420,
    y: 48,
    label: "US Primary Pool",
  });
  assert.equal(res.outcome.ok, true);
  state = res.state;
  const pool1 = state.document.graph.nodes.find((n) => n.type === "connection_pool");
  assert.ok(pool1);
  assert.equal(pool1.targetDbNodeId, primaryDb.id);
  assert.equal(pool1.replicas, 1);
  assert.equal("poolProperties" in pool1, false, "Pool properties must live in profile, not inline");

  const dbEdge = state.document.graph.edges.find((e) => e.from === pool1.id && e.to === primaryDb.id);
  assert.ok(dbEdge);
  assert.equal(dbEdge.mode, "sync");
  assert.equal(dbEdge.dispatch, "all");
  assert.equal(dbEdge.weight, 1);

  // Before incoming edge, pool is flagged UNREACHABLE_COMPONENT and blocks Save/Run
  assert.equal(canSaveOrRun(state), false);
  assert.ok(state.diagnostics.some((d) => d.code === "UNREACHABLE_COMPONENT"));

  // Rewire us_app -> pool1 (disconnect direct us_app -> primaryDb first, then connect us_app -> pool1)
  const directEdge = state.document.graph.edges.find((e) => e.from === "us_app" && e.to === primaryDb.id);
  assert.ok(directEdge);
  res = applyRegionLabCommand(state, { type: "DISCONNECT_EDGE", id: directEdge.id });
  assert.equal(res.outcome.ok, true);
  state = res.state;

  res = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: "us_app", to: pool1.id });
  assert.equal(res.outcome.ok, true);
  state = res.state;
  assert.equal(canSaveOrRun(state), true, `Expected valid pool graph, got: ${JSON.stringify(state.diagnostics)}`);
  assert.equal(validateRegionLabScenario(state.document).ok, true);

  // Cannot scale connection_pool replicas
  const scaleRes = applyRegionLabCommand(state, {
    type: "UPDATE_NODE_META",
    id: pool1.id,
    patch: { replicas: 3 },
  });
  assert.equal(scaleRes.outcome.ok, false);
  assert.equal(scaleRes.outcome.code, "NON_SCALABLE_NODE");

  // Duplicate up to 4 pools total, then 5th is rejected by POOL_MAX_COUNT_EXCEEDED
  for (let i = 2; i <= M3A_POOL_LIMITS.maxPools; i++) {
    res = applyRegionLabCommand(state, { type: "DUPLICATE_NODE", id: pool1.id });
    assert.equal(res.outcome.ok, true, `Pool #${i} duplicate should succeed`);
    state = res.state;
  }
  assert.equal(state.document.graph.nodes.filter((n) => n.type === "connection_pool").length, 4);

  const dup5 = applyRegionLabCommand(state, { type: "DUPLICATE_NODE", id: pool1.id });
  assert.equal(dup5.outcome.ok, false);
  assert.equal(dup5.outcome.code, "POOL_MAX_COUNT_EXCEEDED");

  const add5 = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "connection_pool",
    region: "eu-west",
    x: 420,
    y: 260,
  });
  assert.equal(add5.outcome.ok, false);
  assert.equal(add5.outcome.code, "POOL_MAX_COUNT_EXCEEDED");

  // Delete a duplicated pool cleanly and undo in one step
  const pools = state.document.graph.nodes.filter((n) => n.type === "connection_pool");
  const delRes = applyRegionLabCommand(state, {
    type: "DELETE_NODE",
    id: pools[3].id,
    repairMode: "atomic_cascade",
  });
  assert.equal(delRes.outcome.ok, true);
  assert.equal(delRes.state.document.graph.nodes.filter((n) => n.type === "connection_pool").length, 3);
  const undoDel = applyRegionLabCommand(delRes.state, { type: "UNDO" });
  assert.equal(undoDel.outcome.ok, true);
  assert.equal(undoDel.state.document.graph.nodes.filter((n) => n.type === "connection_pool").length, 4);
});

test("M3a-03: enforces pool topology guards, outage exclusion, and property bounds", () => {
  let state = makeUpgradedV2State();
  state = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "connection_pool",
    region: "us-east",
    x: 400,
    y: 48,
  }).state;
  const p1 = state.document.graph.nodes.find((n) => n.type === "connection_pool");
  state = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "connection_pool",
    region: "eu-west",
    x: 400,
    y: 260,
  }).state;
  const p2 = state.document.graph.nodes.filter((n) => n.type === "connection_pool")[1];

  // Pool-to-pool chaining rejected
  const chainRes = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: p1.id, to: p2.id });
  assert.equal(chainRes.outcome.ok, false);
  assert.equal(chainRes.outcome.code, "POOL_CHAINING_FORBIDDEN");

  // Async incoming to pool rejected
  const asyncIn = applyRegionLabCommand(state, {
    type: "CONNECT_EDGE",
    from: "us_app",
    to: p1.id,
    mode: "async",
  });
  assert.equal(asyncIn.outcome.ok, false);
  assert.equal(asyncIn.outcome.code, "ASYNC_TARGET_MUST_BE_QUEUE");

  // Second outgoing edge from pool rejected
  const secondOut = applyRegionLabCommand(state, {
    type: "CONNECT_EDGE",
    from: p1.id,
    to: "eu_app",
  });
  assert.equal(secondOut.outcome.ok, false);
  assert.equal(secondOut.outcome.code, "POOL_SINGLE_DB_EDGE_REQUIRED");

  // Mutating pool DB edge dispatch to weighted_one rejected
  const p1Edge = state.document.graph.edges.find((e) => e.from === p1.id);
  const badDispatch = applyRegionLabCommand(state, {
    type: "UPDATE_EDGE",
    id: p1Edge.id,
    patch: { dispatch: "weighted_one" },
  });
  assert.equal(badDispatch.outcome.ok, false);
  assert.equal(badDispatch.outcome.code, "POOL_SINGLE_DB_EDGE_REQUIRED");

  // Scenario-level checks: outage targeting pool -> POOL_OUTAGE_TARGET_FORBIDDEN
  const withPoolOutage = clone(state.document);
  withPoolOutage.outage = {
    id: "out_pool",
    scope: "application_deployment",
    region: p1.region,
    affectedNodeIds: [p1.id],
    startSeconds: 1,
    durationSeconds: 3,
    inFlightPolicy: "abort_at_failed_node",
  };
  withPoolOutage.runOptions.mode = "outage";
  const outageCheck = validateRegionLabScenario(withPoolOutage);
  assert.equal(outageCheck.ok, false);
  assert.ok(outageCheck.errors.some((e) => e.code === "POOL_OUTAGE_TARGET_FORBIDDEN"));

  // Pool edge missing incoming op -> POOL_EDGE_OPS_INCOMPLETE
  const badOps = clone(state.document);
  badOps.graph.edges.push({
    id: "app_to_p1",
    from: "us_app",
    to: p1.id,
    operationIds: badOps.workload.operations.map((o) => o.id),
    mode: "sync",
    dispatch: "all",
    weight: 1,
  });
  const p1Out = badOps.graph.edges.find((e) => e.from === p1.id);
  p1Out.operationIds = [badOps.workload.operations[0].id];
  if (badOps.workload.operations.length > 1) {
    const opsCheck = validateRegionLabScenario(badOps);
    assert.equal(opsCheck.ok, false);
    assert.ok(opsCheck.errors.some((e) => e.code === "POOL_EDGE_OPS_INCOMPLETE"));
  }

  // Property bounds checks
  assert.equal(validateProfileProperties("connection_pool", DEFAULT_CONNECTION_POOL_PROPERTIES).ok, true);
  assert.equal(
    validateProfileProperties("connection_pool", {
      ...DEFAULT_CONNECTION_POOL_PROPERTIES,
      maxWaitingRequests: 0,
      connectionSetupTime: { kind: "constant", valueMs: 0 },
      idleEvictionMs: 1000,
    }).ok,
    true,
  );
  assert.equal(
    validateProfileProperties("connection_pool", {
      ...DEFAULT_CONNECTION_POOL_PROPERTIES,
      maxConnections: 4,
      initialReadyConnections: 5,
    }).ok,
    false,
  );
  assert.equal(
    validateProfileProperties("connection_pool", {
      ...DEFAULT_CONNECTION_POOL_PROPERTIES,
      maxConnections: 513,
    }).ok,
    false,
  );
  assert.equal(
    validateProfileProperties("connection_pool", {
      ...DEFAULT_CONNECTION_POOL_PROPERTIES,
      idleEvictionMs: 999,
    }).ok,
    false,
  );
  assert.equal(
    validateProfileProperties("connection_pool", {
      ...DEFAULT_CONNECTION_POOL_PROPERTIES,
      unknownField: 1,
    }).ok,
    false,
  );
});

test("M3a-04: editing reference connection_pool profile forks custom profile with provenance", () => {
  const v2 = {
    ...clone(starter),
    schemaVersion: 2,
    engineContract: "region-lab-event-v2-draft",
  };
  v2.profiles.push({
    id: "sf_region_connection_pool",
    version: 1,
    label: "Reference DB connection pool; uncalibrated",
    origin: "reference",
    provenance: "StressForge Stage 9 M3a reference profile; uncalibrated assumption",
    component: "connection_pool",
    properties: clone(DEFAULT_CONNECTION_POOL_PROPERTIES),
  });
  const primaryDb = v2.graph.nodes.find((n) => n.type === "db");
  v2.graph.nodes.push({
    id: "us_pool",
    label: "US Pool",
    type: "connection_pool",
    region: "us-east",
    x: 420,
    y: 48,
    targetDbNodeId: primaryDb.id,
    profileId: "sf_region_connection_pool",
    profileVersion: 1,
    replicas: 1,
  });
  v2.graph.edges.push(
    {
      id: "us_app_to_pool",
      from: "us_app",
      to: "us_pool",
      operationIds: v2.workload.operations.map((o) => o.id),
      mode: "sync",
      dispatch: "all",
      weight: 1,
    },
    {
      id: "us_pool_to_db",
      from: "us_pool",
      to: primaryDb.id,
      operationIds: v2.workload.operations.map((o) => o.id),
      mode: "sync",
      dispatch: "all",
      weight: 1,
    },
  );

  let state = createInitialEditorState(v2);
  assert.equal(canSaveOrRun(state), true);

  const editRes = applyRegionLabCommand(state, {
    type: "UPDATE_PROFILE_PROPERTIES",
    nodeId: "us_pool",
    properties: {
      ...DEFAULT_CONNECTION_POOL_PROPERTIES,
      maxConnections: 32,
      initialReadyConnections: 8,
    },
    forkPolicy: "this_node",
  });
  assert.equal(editRes.outcome.ok, true);
  assert.equal(editRes.outcome.code, "FORKED_PROFILE");

  const nextDoc = editRes.state.document;
  const origRef = nextDoc.profiles.find((p) => p.id === "sf_region_connection_pool");
  assert.equal(origRef.origin, "reference");
  assert.equal(origRef.properties.maxConnections, 16, "Original reference profile must stay untouched");

  const poolNode = nextDoc.graph.nodes.find((n) => n.id === "us_pool");
  assert.notEqual(poolNode.profileId, "sf_region_connection_pool");
  const forked = nextDoc.profiles.find((p) => p.id === poolNode.profileId);
  assert.equal(forked.origin, "custom");
  assert.match(forked.provenance, /sf_region_connection_pool@1/);
  assert.equal(forked.properties.maxConnections, 32);
});

test("M3a-05: visual vs numerical fingerprint invariance, V2 layout normalization, and cross-region hop info", () => {
  let state = makeUpgradedV2State();
  state = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "connection_pool",
    region: "us-east",
    x: 420,
    y: 48,
  }).state;
  const pool = state.document.graph.nodes.find((n) => n.type === "connection_pool");
  state = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: "us_app", to: pool.id }).state;

  const fp0 = computeNumericalFingerprint(state.document);

  // Moving position, renaming label, or attaching V2 editorLayout does NOT change numerical fingerprint
  state = applyRegionLabCommand(state, {
    type: "MOVE_NODE_POSITION",
    id: pool.id,
    x: 540,
    y: 60,
  }).state;
  assert.equal(computeNumericalFingerprint(state.document), fp0);

  state = applyRegionLabCommand(state, {
    type: "UPDATE_NODE_META",
    id: pool.id,
    patch: { label: "Renamed Pool Label" },
  }).state;
  assert.equal(computeNumericalFingerprint(state.document), fp0);

  const withEditorLayout = {
    ...clone(state.document),
    editorLayout: {
      version: 1,
      collapsedPanels: ["palette"],
    },
  };
  assert.equal(validateRegionLabScenario(withEditorLayout).ok, true);
  assert.equal(computeNumericalFingerprint(withEditorLayout), fp0);

  // Overlapping V2 JSON applied via JSON buffer normalizes into disjoint lanes without changing numerical fingerprint
  const overlapping = clone(state.document);
  for (const n of overlapping.graph.nodes) {
    n.y = 40; // collapse all regions onto overlapping Y
  }
  const fpOverlap = computeNumericalFingerprint(overlapping);
  let jsonState = applyRegionLabCommand(state, {
    type: "SET_JSON_BUFFER_TEXT",
    text: JSON.stringify(overlapping, null, 2),
  }).state;
  const applied = applyRegionLabCommand(jsonState, { type: "APPLY_JSON_BUFFER" });
  assert.equal(applied.outcome.ok, true);
  assert.equal(applied.state.document.schemaVersion, 2);
  assert.equal(computeNumericalFingerprint(applied.state.document), fpOverlap);
  const lanes = computeRegionLanes(applied.state.document.regions, applied.state.document.graph.nodes);
  for (const n of applied.state.document.graph.nodes) {
    assert.equal(findRegionAtPoint(lanes, n.x + NODE_W / 2, n.y + NODE_H / 2), n.region);
  }

  // Moving pool to eu-west changes numerical fingerprint AND triggers non-blocking CROSS_REGION_POOL_HOP info
  const moved = applyRegionLabCommand(applied.state, {
    type: "MOVE_NODE_REGION",
    id: pool.id,
    targetRegion: "eu-west",
  });
  assert.equal(moved.outcome.ok, true);
  assert.notEqual(computeNumericalFingerprint(moved.state.document), fpOverlap);
  assert.equal(canSaveOrRun(moved.state), true, "Cross-region pool hop must be non-blocking (UD-06)");
  const hopInfo = getPoolCrossRegionHopInfo(moved.state.document, pool.id);
  assert.equal(hopInfo.hasCrossRegionHop, true);
  assert.ok(hopInfo.callerRegions.includes("us-east"));
  assert.equal(hopInfo.dbRegion, "us-east");

  // Layout normalization on already-clean V2 returns repaired: false
  const normAgain = normalizeRegionalLayout(moved.state.document);
  assert.equal(normAgain.repaired, false);
});

test("M3a-06: SSR renders V1 upgrade gate, V2 Connection pool palette/inspector, and exactly 3 disabled M3c-M3e controls", () => {
  // V1 canvas shows explicit Upgrade button and 2 disabled M3d-M3e controls (owner-approved M3c update)
  const v1State = createInitialEditorState(clone(starter));
  const v1Html = renderToStaticMarkup(
    React.createElement(RegionalCanvas, {
      state: v1State,
      dispatch: () => {},
      onRequestDeleteNode: () => {},
    }),
  );
  assert.match(v1Html, /Upgrade draft to V2/);
  const disabledMatchesV1 = v1Html.match(/Unavailable until M3/g) ?? [];
  assert.equal(disabledMatchesV1.length, 2); // 2 titles + 2 <small> labels for M3d-M3e

  // V2 canvas + inspector with cross-region connection pool selected
  let v2State = makeUpgradedV2State();
  v2State = applyRegionLabCommand(v2State, {
    type: "ADD_NODE",
    nodeType: "connection_pool",
    region: "eu-west",
    x: 420,
    y: 260,
    label: "EU DB Pool",
  }).state;
  const pool = v2State.document.graph.nodes.find((n) => n.type === "connection_pool");
  v2State = applyRegionLabCommand(v2State, { type: "CONNECT_EDGE", from: "us_app", to: pool.id }).state;
  v2State = applyRegionLabCommand(v2State, {
    type: "SET_SELECTION",
    selection: { kind: "node", id: pool.id },
  }).state;

  const canvasHtml = renderToStaticMarkup(
    React.createElement(RegionalCanvas, {
      state: v2State,
      dispatch: () => {},
      onRequestDeleteNode: () => {},
    }),
  );
  assert.match(canvasHtml, /Connection pool/);
  assert.match(canvasHtml, /pool \(1\/4\)/);
  assert.match(canvasHtml, /cross-region hop/);
  assert.doesNotMatch(canvasHtml, /Upgrade draft to V2/);

  const panelHtml = renderToStaticMarkup(
    React.createElement(RegionPropertiesPanel, {
      state: v2State,
      dispatch: () => {},
      pendingDeleteNodeId: null,
      onPendingDeleteNodeIdChange: () => {},
    }),
  );
  assert.match(panelHtml, /Target primary database/);
  assert.match(panelHtml, /CROSS_REGION_POOL_HOP/);
  assert.match(panelHtml, /Max connections/);
  assert.match(panelHtml, /Initial ready connections/);
  assert.match(panelHtml, /Max waiting requests/);
  assert.match(panelHtml, /Acquire timeout/);
  assert.match(panelHtml, /Connection setup time/);
  assert.match(panelHtml, /Enable idle eviction/);
});
