const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const starter = require("@/lib/region-lab-starter.json");
const {
  canonicalJsonStringify,
  computeNumericalFingerprint,
  DEFAULT_COMPONENT_PROPERTIES,
  M3_EXTENSION_PLACEHOLDERS,
  REGION_LAB_LIMITS,
  validateProfileProperties,
  validateRegionLabScenario,
} = require("@/lib/region-lab/contract");
const {
  applyRegionLabCommand,
  canSaveOrRun,
  createInitialEditorState,
  getSaveRunBlockReason,
  inspectDeleteNodeImpact,
} = require("@/lib/region-lab/editor-model");
const {
  computeFocusViewport,
  computeRegionLanes,
  findRegionAtPoint,
  normalizeRegionalLayout,
} = require("@/lib/region-lab/layout");
const { NODE_H, NODE_W, screen } = require("@/lib/canvas/geometry");
const { RegionPropertiesPanel } = require("@/components/region-lab/properties-panel");
const { RegionalCanvas } = require("@/components/region-lab/regional-canvas");

function clone(v) {
  return structuredClone(v);
}

test("Region Lab palette omits the empty M3 section and keeps the active controls", () => {
  const html = renderToStaticMarkup(
    React.createElement(RegionalCanvas, {
      state: createInitialEditorState(clone(starter)),
      dispatch: () => {},
      onRequestDeleteNode: () => {},
    }),
  );
  assert.match(html, /class="rl-palette-list"/);
  assert.match(html, /class="rl-palette-v2"/);
  assert.doesNotMatch(html, /Planned extensions \(M3\)|rl-palette-extensions/);
});

test("Tab focus brings the Inspector JSON editor into view without changing the draft", async (t) => {
  const { JSDOM } = require("jsdom");
  const dom = new JSDOM("<div id='inspector'></div>");
  const oldWindow = global.window;
  const oldDocument = global.document;
  const oldAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = require("react-dom/client");
  const root = createRoot(document.getElementById("inspector"));
  t.after(async () => {
    await React.act(async () => root.unmount());
    dom.window.close();
    global.window = oldWindow;
    global.document = oldDocument;
    global.IS_REACT_ACT_ENVIRONMENT = oldAct;
  });

  const state = createInitialEditorState(clone(starter));
  state.viewState.selection = { kind: "node", id: "us_app" };
  const dispatch = t.mock.fn();
  await React.act(async () => {
    root.render(React.createElement(RegionPropertiesPanel, {
      state, dispatch, pendingDeleteNodeId: null, onPendingDeleteNodeIdChange: () => {},
    }));
  });
  const editor = document.querySelector("textarea.rl-code");
  assert.ok(editor);
  editor.scrollIntoView = t.mock.fn();
  await React.act(async () => editor.focus());
  assert.equal(document.activeElement, editor);
  assert.equal(editor.scrollIntoView.mock.callCount(), 1);
  assert.equal(editor.scrollIntoView.mock.calls[0].arguments[0].block, "nearest");
  assert.equal(dispatch.mock.callCount(), 0);
});

test("AT-M2-01: V1 starter validates cleanly and enforces server bounds & M3 exclusions", () => {
  const res = validateRegionLabScenario(starter);
  assert.equal(res.ok, true, `Starter should be valid: ${JSON.stringify(res.errors)}`);
  assert.equal(res.errors.length, 0);

  // A04: warmupSeconds > 120 must fail (matching server cap, not legacy 600)
  const badWarmup = clone(starter);
  badWarmup.workload.warmupSeconds = 121;
  const warmupRes = validateRegionLabScenario(badWarmup);
  assert.equal(warmupRes.ok, false);
  assert.ok(warmupRes.errors.some((e) => e.path.includes("warmupSeconds")));

  // V1 must reject V2 fields
  const v1WithExt = { ...clone(starter), extensions: {} };
  const extRes = validateRegionLabScenario(v1WithExt);
  assert.equal(extRes.ok, false);
  assert.ok(extRes.errors.some((e) => e.code === "V1_EXTENSIONS_FORBIDDEN"));

  const v1WithLayout = { ...clone(starter), editorLayout: { nodes: {} } };
  const layoutRes = validateRegionLabScenario(v1WithLayout);
  assert.equal(layoutRes.ok, false);
  assert.ok(layoutRes.errors.some((e) => e.code === "V1_EDITOR_LAYOUT_FORBIDDEN"));

  // V2 schemaVersion with V1 engineContract fails closed with VERSION_CONTRACT_MISMATCH (owner-approved M3a update)
  const v2Doc = { ...clone(starter), schemaVersion: 2 };
  const v2Res = validateRegionLabScenario(v2Doc);
  assert.equal(v2Res.ok, false);
  assert.ok(v2Res.errors.some((e) => e.code === "VERSION_CONTRACT_MISMATCH"));
});

test("AT-M2-02: visual metadata edits do not change numerical fingerprint; numerical edits do", () => {
  let state = createInitialEditorState(clone(starter));
  const fp0 = computeNumericalFingerprint(state.document);

  // Move node position
  let step = applyRegionLabCommand(state, {
    type: "MOVE_NODE_POSITION",
    id: "us_app",
    x: 312,
    y: 48,
  });
  assert.equal(step.outcome.ok, true);
  state = step.state;
  assert.equal(computeNumericalFingerprint(state.document), fp0);

  // Rename label
  step = applyRegionLabCommand(state, {
    type: "UPDATE_NODE_META",
    id: "us_app",
    patch: { label: "US API Tier (Renamed)" },
  });
  assert.equal(step.outcome.ok, true);
  state = step.state;
  assert.equal(computeNumericalFingerprint(state.document), fp0);

  // Update visual-only provenance text
  step = applyRegionLabCommand(state, {
    type: "UPDATE_SCENARIO_PATCH",
    updater: (s) => {
      s.network[0].provenance = "Updated operator note only";
    },
  });
  assert.equal(step.outcome.ok, true);
  state = step.state;
  assert.equal(computeNumericalFingerprint(state.document), fp0);

  // Numerical edit (replicas) MUST change fingerprint
  step = applyRegionLabCommand(state, {
    type: "UPDATE_NODE_META",
    id: "us_app",
    patch: { replicas: 5 },
  });
  assert.equal(step.outcome.ok, true);
  assert.notEqual(computeNumericalFingerprint(step.state.document), fp0);
});

test("AT-M2-03: ADD_NODE activates inactive region validly and enforces caps & M3 gate", () => {
  let state = createInitialEditorState(clone(starter));

  // Adding connection_pool onto a V1 draft is rejected explicitly (owner-approved M3a update)
  const poolRes = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "connection_pool",
    region: "us-east",
    x: 400,
    y: 40,
  });
  assert.equal(poolRes.outcome.ok, false);
  assert.equal(poolRes.outcome.code, "V1_POOL_NODE_FORBIDDEN");

  // Both remaining M3d-M3e extension attachments remain rejected (owner-approved M3c update)
  assert.equal(M3_EXTENSION_PLACEHOLDERS.length, 0);
  for (const ext of M3_EXTENSION_PLACEHOLDERS) {
    const res = applyRegionLabCommand(state, {
      type: "ATTACH_EXTENSION",
      extensionKind: ext.id,
    });
    assert.equal(res.outcome.ok, false);
    assert.equal(res.outcome.code, "EXTENSION_NOT_IMPLEMENTED");
  }

  // Adding a node in inactive ap-south auto-activates region, client, network, shares, routing;
  // intermediate disconnected component stays editable but flags UNREACHABLE_COMPONENT and blocks Save/Run
  const addAp = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "app",
    region: "ap-south",
    x: 240,
    y: 400,
    label: "AP application",
  });
  assert.equal(addAp.outcome.ok, true);
  state = addAp.state;
  const apAppId = state.viewState.selection.id;
  assert.ok(state.document.regions.includes("ap-south"));
  assert.ok(state.document.graph.nodes.some((n) => n.type === "client" && n.region === "ap-south"));
  const shareSum = state.document.workload.regionalShares.reduce((acc, s) => acc + s.shareBps, 0);
  assert.equal(shareSum, 10000);
  assert.equal(validateRegionLabScenario(state.document).ok, false);
  assert.ok(state.diagnostics.some((d) => d.code === "UNREACHABLE_COMPONENT"));
  assert.equal(canSaveOrRun(state), false);

  // Connecting ap_app into the reachable graph clears diagnostics and enables Save/Run
  const connectedAp = applyRegionLabCommand(state, {
    type: "CONNECT_EDGE",
    from: "us_app",
    to: apAppId,
  });
  assert.equal(connectedAp.outcome.ok, true);
  state = connectedAp.state;
  assert.equal(validateRegionLabScenario(state.document).ok, true);
  assert.equal(canSaveOrRun(state), true);

  // Singleton db guard
  const secondDb = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "db",
    region: "eu-west",
    x: 600,
    y: 200,
  });
  assert.equal(secondDb.outcome.ok, false);
  assert.equal(secondDb.outcome.code, "SINGLETON_DB");

  // Enforce 36-node cap
  while (state.document.graph.nodes.length < REGION_LAB_LIMITS.maxNodes) {
    const r = applyRegionLabCommand(state, {
      type: "ADD_NODE",
      nodeType: "cache",
      region: "us-east",
      x: 100,
      y: 100,
    });
    assert.equal(r.outcome.ok, true);
    state = r.state;
  }
  const overCap = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "cache",
    region: "us-east",
    x: 100,
    y: 100,
  });
  assert.equal(overCap.outcome.ok, false);
  assert.equal(overCap.outcome.code, "NODE_LIMIT_EXCEEDED");
});

test("AT-M2-03: CONNECT_EDGE enforces client, leaf, cycle, async-queue, queue-worker, and replica-write rules", () => {
  let state = createInitialEditorState(clone(starter));

  // Client edge forbidden (and clears stale connectFromNodeId so next click starts a fresh connection)
  const armed = applyRegionLabCommand(state, { type: "SET_CONNECT_FROM", nodeId: "us_clients" }).state;
  let r = applyRegionLabCommand(armed, { type: "CONNECT_EDGE", from: "us_clients", to: "us_app" });
  assert.equal(r.outcome.ok, false);
  assert.equal(r.outcome.code, "CLIENT_EDGE_FORBIDDEN");
  assert.equal(r.state.viewState.connectFromNodeId, null);

  // Self edge forbidden
  r = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: "us_app", to: "us_app" });
  assert.equal(r.outcome.ok, false);
  assert.equal(r.outcome.code, "SELF_EDGE_FORBIDDEN");

  // Leaf outgoing forbidden (db -> us_app)
  r = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: "primary", to: "us_app" });
  assert.equal(r.outcome.ok, false);
  assert.equal(r.outcome.code, "LEAF_OUTGOING_EDGE_FORBIDDEN");

  // Add cache, queue, worker, replica
  state = applyRegionLabCommand(state, { type: "ADD_NODE", nodeType: "cache", region: "us-east", x: 380, y: 80 }).state;
  const cacheId = state.viewState.selection.id;
  state = applyRegionLabCommand(state, { type: "ADD_NODE", nodeType: "queue", region: "us-east", x: 380, y: 140 }).state;
  const queueId = state.viewState.selection.id;
  state = applyRegionLabCommand(state, { type: "ADD_NODE", nodeType: "worker", region: "us-east", x: 520, y: 140 }).state;
  const workerId = state.viewState.selection.id;
  state = applyRegionLabCommand(state, { type: "ADD_NODE", nodeType: "replica", region: "eu-west", x: 500, y: 200 }).state;
  const replicaId = state.viewState.selection.id;

  // Cycle check: us_app -> cache succeeds, cache -> us_app fails
  r = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: "us_app", to: cacheId });
  assert.equal(r.outcome.ok, true);
  state = r.state;
  r = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: cacheId, to: "us_app" });
  assert.equal(r.outcome.ok, false);
  assert.equal(r.outcome.code, "GRAPH_CYCLE_DETECTED");

  // Async mode requires queue target
  r = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: "eu_app", to: cacheId, mode: "async" });
  assert.equal(r.outcome.ok, false);
  assert.equal(r.outcome.code, "ASYNC_TARGET_MUST_BE_QUEUE");

  // Valid async edge into queue
  r = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: "us_app", to: queueId, mode: "async" });
  assert.equal(r.outcome.ok, true);
  state = r.state;

  // Queue outgoing must target worker
  r = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: queueId, to: cacheId });
  assert.equal(r.outcome.ok, false);
  assert.equal(r.outcome.code, "QUEUE_OUTGOING_INVALID");

  r = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: queueId, to: workerId });
  assert.equal(r.outcome.ok, true);
  state = r.state;

  // Replica write prohibition: checkout is write -> rejected; browse is read -> accepted
  r = applyRegionLabCommand(state, {
    type: "CONNECT_EDGE",
    from: "eu_app",
    to: replicaId,
    operationIds: ["checkout"],
  });
  assert.equal(r.outcome.ok, false);
  assert.equal(r.outcome.code, "REPLICA_WRITE_FORBIDDEN");

  r = applyRegionLabCommand(state, {
    type: "CONNECT_EDGE",
    from: "eu_app",
    to: replicaId,
    operationIds: ["browse"],
  });
  assert.equal(r.outcome.ok, true);
  assert.equal(validateRegionLabScenario(r.state.document).ok, true);
});

test("AT-M2-03: MOVE_NODE_REGION outage conflict & DELETE_NODE atomic cascade + single-step undo", () => {
  let state = createInitialEditorState(clone(starter));

  // Enable outage targeting eu_app (in eu-west)
  state = applyRegionLabCommand(state, {
    type: "UPDATE_SCENARIO_PATCH",
    updater: (s) => {
      s.outage = {
        id: "deployment_outage",
        scope: "application_deployment",
        region: "eu-west",
        affectedNodeIds: ["eu_app"],
        startSeconds: 3,
        durationSeconds: 5,
        inFlightPolicy: "abort_at_failed_node",
      };
      s.runOptions.mode = "paired";
    },
  }).state;

  // Moving eu_app to us-east without atomicRepair is blocked
  const blockedMove = applyRegionLabCommand(state, {
    type: "MOVE_NODE_REGION",
    id: "eu_app",
    targetRegion: "us-east",
  });
  assert.equal(blockedMove.outcome.ok, false);
  assert.equal(blockedMove.outcome.code, "OUTAGE_REGION_CONFLICT");

  // With atomicRepair, moves region & coordinates in 1 undo step, clears empty outage
  const okMove = applyRegionLabCommand(state, {
    type: "MOVE_NODE_REGION",
    id: "eu_app",
    targetRegion: "us-east",
    x: 280,
    y: 72,
    atomicRepair: "remove_from_outage",
  });
  assert.equal(okMove.outcome.ok, true);
  assert.equal(okMove.state.document.outage, null);
  assert.equal(okMove.state.document.runOptions.mode, "baseline");
  assert.equal(okMove.state.document.graph.nodes.find((n) => n.id === "eu_app").region, "us-east");

  // Undo restores outage + region atomically
  const undoneMove = applyRegionLabCommand(okMove.state, { type: "UNDO" }).state;
  assert.equal(undoneMove.document.graph.nodes.find((n) => n.id === "eu_app").region, "eu-west");
  assert.equal(undoneMove.document.outage.affectedNodeIds[0], "eu_app");

  // Delete impact checks: sole DB and client are blocked
  assert.equal(inspectDeleteNodeImpact(undoneMove.document, "primary").blocked, true);
  assert.equal(inspectDeleteNodeImpact(undoneMove.document, "us_clients").blocked, true);

  // Deleting eu_app is allowed because us_app is fallback in eu-west routes
  const impact = inspectDeleteNodeImpact(undoneMove.document, "eu_app");
  assert.equal(impact.blocked, false);
  assert.ok(impact.affectedEdgeIds.includes("eu_db"));
  assert.equal(impact.affectedOutage, true);

  const beforeDelete = clone(undoneMove.document);
  const deleted = applyRegionLabCommand(undoneMove, {
    type: "DELETE_NODE",
    id: "eu_app",
    repairMode: "atomic_cascade",
  });
  assert.equal(deleted.outcome.ok, true);
  assert.equal(deleted.state.document.graph.nodes.some((n) => n.id === "eu_app"), false);
  assert.equal(deleted.state.document.graph.edges.some((e) => e.id === "eu_db"), false);
  assert.equal(validateRegionLabScenario(deleted.state.document).ok, true);

  // Single undo restores node, edges, routes, and outage
  const restored = applyRegionLabCommand(deleted.state, { type: "UNDO" }).state;
  assert.deepEqual(restored.document, beforeDelete);
});

test("A04/A09: reference/measured profiles are NEVER mutated in place and always fork with provenance", () => {
  const doc = clone(starter);
  doc.profiles[0].origin = "reference";
  let state = createInitialEditorState(doc);

  const origProfileBefore = clone(state.document.profiles[0]);
  const res = applyRegionLabCommand(state, {
    type: "UPDATE_PROFILE_PROPERTIES",
    nodeId: "us_app",
    properties: {
      serviceTime: { kind: "constant", valueMs: 18 },
      serviceSlotsPerReplica: 8,
      waitingCapacity: 120,
    },
    forkPolicy: "this_node",
  });
  assert.equal(res.outcome.ok, true);
  state = res.state;

  // Original reference profile MUST remain completely intact
  const origProfileAfter = state.document.profiles.find((p) => p.id === origProfileBefore.id);
  assert.deepEqual(origProfileAfter, origProfileBefore);

  // us_app is rebound to a new custom profile; eu_app still uses the reference profile
  const usApp = state.document.graph.nodes.find((n) => n.id === "us_app");
  const euApp = state.document.graph.nodes.find((n) => n.id === "eu_app");
  assert.notEqual(usApp.profileId, origProfileBefore.id);
  assert.equal(euApp.profileId, origProfileBefore.id);

  const forked = state.document.profiles.find((p) => p.id === usApp.profileId);
  assert.equal(forked.origin, "custom");
  assert.ok(forked.provenance.includes(origProfileBefore.id));
  assert.equal(validateRegionLabScenario(state.document).ok, true);
});

test("AT-M2-04 & A03: dirty or invalid JSON buffer hard-blocks Save/Run; Apply/Discard & Undo/Redo preserve viewport", () => {
  let state = createInitialEditorState(clone(starter));
  state = applyRegionLabCommand(state, {
    type: "SET_VIEWPORT",
    viewport: { x: 123, y: 45, k: 1.25 },
  }).state;
  assert.equal(canSaveOrRun(state), true);

  // Syntax error in JSON buffer blocks Save/Run
  state = applyRegionLabCommand(state, {
    type: "SET_JSON_BUFFER_TEXT",
    text: "{ broken json",
  }).state;
  assert.equal(canSaveOrRun(state), false);
  assert.ok(getSaveRunBlockReason(state));

  // Syntactically valid but semantically invalid (warmupSeconds = 500) cannot apply and blocks Save/Run
  const invalidDoc = clone(starter);
  invalidDoc.workload.warmupSeconds = 500;
  state = applyRegionLabCommand(state, {
    type: "SET_JSON_BUFFER_TEXT",
    text: JSON.stringify(invalidDoc, null, 2),
  }).state;
  assert.equal(canSaveOrRun(state), false);

  const applyBad = applyRegionLabCommand(state, { type: "APPLY_JSON_BUFFER" });
  assert.equal(applyBad.outcome.ok, false);
  assert.equal(applyBad.state.document.workload.warmupSeconds, starter.workload.warmupSeconds);
  assert.equal(canSaveOrRun(applyBad.state), false);

  // Valid JSON edit: dirty blocks Save/Run until applied
  const validDoc = clone(starter);
  validDoc.workload.baselineRps = 450;
  state = applyRegionLabCommand(applyBad.state, {
    type: "SET_JSON_BUFFER_TEXT",
    text: JSON.stringify(validDoc, null, 2),
  }).state;
  assert.equal(state.jsonBuffer.dirty, true);
  assert.equal(canSaveOrRun(state), false);

  // Apply commits to authoritative document and re-enables Save/Run
  const applied = applyRegionLabCommand(state, { type: "APPLY_JSON_BUFFER" });
  assert.equal(applied.outcome.ok, true);
  state = applied.state;
  assert.equal(state.document.workload.baselineRps, 450);
  assert.equal(state.jsonBuffer.dirty, false);
  assert.equal(canSaveOrRun(state), true);

  // Undo & Redo preserve viewport
  const undone = applyRegionLabCommand(state, { type: "UNDO" }).state;
  assert.equal(undone.document.workload.baselineRps, starter.workload.baselineRps);
  assert.deepEqual(undone.viewState.viewport, { x: 123, y: 45, k: 1.25 });

  const redone = applyRegionLabCommand(undone, { type: "REDO" }).state;
  assert.equal(redone.document.workload.baselineRps, 450);
  assert.deepEqual(redone.viewState.viewport, { x: 123, y: 45, k: 1.25 });

  // Discard reverts dirty buffer
  const dirtyAgain = applyRegionLabCommand(redone, {
    type: "SET_JSON_BUFFER_TEXT",
    text: "{}",
  }).state;
  assert.equal(canSaveOrRun(dirtyAgain), false);
  const discarded = applyRegionLabCommand(dirtyAgain, { type: "DISCARD_JSON_BUFFER" }).state;
  assert.equal(discarded.jsonBuffer.dirty, false);
  assert.equal(canSaveOrRun(discarded), true);
});

test("F2 regression: client validation mirrors server typed profiles, replica defaults, reachability, queue/worker, and routing", () => {
  // All 11 default component property presets validate strictly
  for (const [comp, props] of Object.entries(DEFAULT_COMPONENT_PROPERTIES)) {
    const check = validateProfileProperties(comp, props);
    assert.equal(check.ok, true, `Default properties for ${comp} should be valid: ${check.message ?? ""}`);
  }

  // Empty app properties are rejected at command boundary AND by scenario validation (including unused profiles)
  const initial = createInitialEditorState(clone(starter));
  const emptyEdit = applyRegionLabCommand(initial, {
    type: "UPDATE_PROFILE_PROPERTIES",
    nodeId: "us_app",
    properties: {},
    forkPolicy: "this_node",
  });
  assert.equal(emptyEdit.outcome.ok, false);
  assert.equal(emptyEdit.outcome.code, "UNSUPPORTED_CAPABILITY");

  const zeroDemandEdit = applyRegionLabCommand(initial, {
    type: "UPDATE_PROFILE_PROPERTIES",
    nodeId: "us_app",
    properties: {
      serviceTime: { kind: "constant", valueMs: 0 },
      serviceSlotsPerReplica: 4,
      waitingCapacity: 100,
    },
    forkPolicy: "this_node",
  });
  assert.equal(zeroDemandEdit.outcome.ok, false);
  assert.equal(zeroDemandEdit.outcome.code, "UNSUPPORTED_CAPABILITY");

  const unusedBadProfile = clone(starter);
  unusedBadProfile.profiles.push({
    id: "unused_broken_cache",
    version: 1,
    label: "Unused broken cache",
    origin: "custom",
    provenance: "Test",
    component: "cache",
    properties: {},
  });
  const unusedRes = validateRegionLabScenario(unusedBadProfile);
  assert.equal(unusedRes.ok, false);
  assert.ok(unusedRes.errors.some((e) => e.code === "UNSUPPORTED_CAPABILITY"));

  // Connected replica with default profile validates cleanly
  let repState = applyRegionLabCommand(initial, {
    type: "ADD_NODE",
    nodeType: "replica",
    region: "us-east",
    x: 500,
    y: 120,
  }).state;
  const repId = repState.viewState.selection.id;
  assert.equal(canSaveOrRun(repState), true);
  repState = applyRegionLabCommand(repState, {
    type: "CONNECT_EDGE",
    from: "us_app",
    to: repId,
    operationIds: ["browse"],
  }).state;
  assert.equal(validateRegionLabScenario(repState.document).ok, true);
  assert.equal(canSaveOrRun(repState), true);

  // Disconnected cache stays editable but blocks Save/Run until connected
  let cacheState = applyRegionLabCommand(initial, {
    type: "ADD_NODE",
    nodeType: "cache",
    region: "us-east",
    x: 400,
    y: 80,
  }).state;
  const cacheId = cacheState.viewState.selection.id;
  assert.equal(canSaveOrRun(cacheState), false);
  assert.ok(cacheState.diagnostics.some((d) => d.code === "UNREACHABLE_COMPONENT"));
  cacheState = applyRegionLabCommand(cacheState, {
    type: "CONNECT_EDGE",
    from: "us_app",
    to: cacheId,
  }).state;
  assert.equal(canSaveOrRun(cacheState), true);

  // Queue & worker constraints: queue needs worker consumer covering queued ops; sync->queue & non-queue->worker rejected
  let qState = applyRegionLabCommand(initial, {
    type: "ADD_NODE",
    nodeType: "queue",
    region: "us-east",
    x: 400,
    y: 120,
  }).state;
  const queueId = qState.viewState.selection.id;
  assert.equal(canSaveOrRun(qState), false);
  assert.ok(qState.diagnostics.some((d) => d.code === "QUEUE_CONSUMER_COUNT_INVALID"));
  const badSyncToQueue = applyRegionLabCommand(qState, {
    type: "CONNECT_EDGE",
    from: "us_app",
    to: queueId,
    mode: "sync",
  });
  assert.equal(badSyncToQueue.outcome.ok, false);
  assert.equal(badSyncToQueue.outcome.code, "QUEUE_INCOMING_MUST_BE_ASYNC");

  qState = applyRegionLabCommand(qState, {
    type: "ADD_NODE",
    nodeType: "worker",
    region: "us-east",
    x: 560,
    y: 120,
  }).state;
  const workerId = qState.viewState.selection.id;
  const badAppToWorker = applyRegionLabCommand(qState, {
    type: "CONNECT_EDGE",
    from: "us_app",
    to: workerId,
  });
  assert.equal(badAppToWorker.outcome.ok, false);
  assert.equal(badAppToWorker.outcome.code, "WORKER_INCOMING_MUST_BE_QUEUE");

  qState = applyRegionLabCommand(qState, {
    type: "CONNECT_EDGE",
    from: "us_app",
    to: queueId,
    mode: "async",
    operationIds: ["checkout"],
  }).state;
  qState = applyRegionLabCommand(qState, {
    type: "CONNECT_EDGE",
    from: queueId,
    to: workerId,
    mode: "sync",
    operationIds: ["browse"],
  }).state;
  assert.ok(qState.diagnostics.some((d) => d.code === "QUEUE_CONSUMER_OPERATION_MISSING"));
  assert.equal(canSaveOrRun(qState), false);

  const consumerEdgeId = qState.document.graph.edges.find((e) => e.from === queueId).id;
  qState = applyRegionLabCommand(qState, {
    type: "UPDATE_EDGE",
    id: consumerEdgeId,
    patch: { operationIds: ["browse", "checkout"] },
  }).state;
  assert.equal(validateRegionLabScenario(qState.document).ok, true);
  assert.equal(canSaveOrRun(qState), true);

  // Incomplete routing and missing synchronous data path rejected
  const missingRoutes = clone(starter);
  missingRoutes.routing = missingRoutes.routing.slice(0, 1);
  const routeRes = validateRegionLabScenario(missingRoutes);
  assert.equal(routeRes.ok, false);
  assert.ok(routeRes.errors.some((e) => e.code === "MISSING_ROUTE"));

  const noDataPath = clone(starter);
  noDataPath.graph.edges = noDataPath.graph.edges.filter((e) => e.from !== "eu_app");
  const dataPathRes = validateRegionLabScenario(noDataPath);
  assert.equal(dataPathRes.ok, false);
  assert.ok(dataPathRes.errors.some((e) => e.code === "MISSING_SYNC_DATA_PATH"));
});

test("F3 regression: inspector and canvas resolve profiles by full (profileId, profileVersion) in any array order", () => {
  for (const reverseOrder of [false, true]) {
    const doc = clone(starter);
    const v1 = doc.profiles.find((p) => p.component === "app");
    v1.origin = "reference";
    v1.properties.serviceTime = { kind: "constant", valueMs: 10 };
    const v2 = {
      ...clone(v1),
      version: 2,
      origin: "custom",
      label: "App v2 custom",
      properties: { ...clone(v1.properties), serviceTime: { kind: "constant", valueMs: 99 } },
    };
    doc.profiles = reverseOrder
      ? [v2, v1, ...doc.profiles.filter((p) => p.component !== "app")]
      : [v1, v2, ...doc.profiles.filter((p) => p.component !== "app")];
    doc.graph.nodes.find((n) => n.id === "us_app").profileVersion = 2;
    doc.graph.nodes.find((n) => n.id === "eu_app").profileVersion = 1;

    assert.equal(validateRegionLabScenario(doc).ok, true);
    const state = createInitialEditorState(doc);
    state.viewState.selection = { kind: "node", id: "us_app" };

    const inspectorHtml = renderToStaticMarkup(
      React.createElement(RegionPropertiesPanel, {
        state,
        dispatch: () => {},
        pendingDeleteNodeId: null,
        onPendingDeleteNodeIdChange: () => {},
      }),
    );
    assert.ok(inspectorHtml.includes("app_reference@2"), "Inspector must display profileId@2");
    assert.ok(inspectorHtml.includes('value="99"'), "Inspector must display v2 serviceTime 99 ms");
    assert.equal(inspectorHtml.includes('value="10"'), false, "Inspector must not display v1 serviceTime 10 ms");
    assert.equal(inspectorHtml.includes("Shared by"), false, "v1 node must not be counted in v2 sharing group");

    const canvasHtml = renderToStaticMarkup(
      React.createElement(RegionalCanvas, {
        state,
        dispatch: () => {},
        onRequestDeleteNode: () => {},
      }),
    );
    assert.ok(canvasHtml.includes("custom"), "Canvas must render v2 custom badge");
    assert.ok(canvasHtml.includes("reference"), "Canvas must render v1 reference badge");

    // Editing us_app (v2) updates ONLY v2 and leaves eu_app (v1) untouched at 10 ms
    const edited = applyRegionLabCommand(state, {
      type: "UPDATE_PROFILE_PROPERTIES",
      nodeId: "us_app",
      properties: { ...clone(v2.properties), serviceTime: { kind: "constant", valueMs: 77 } },
      forkPolicy: "all_sharing",
    });
    assert.equal(edited.outcome.ok, true);
    const afterV1 = edited.state.document.profiles.find((p) => p.id === "app_reference" && p.version === 1);
    const afterV2 = edited.state.document.profiles.find((p) => p.id === "app_reference" && p.version === 2);
    assert.equal(afterV1.properties.serviceTime.valueMs, 10);
    assert.equal(afterV2.properties.serviceTime.valueMs, 77);
  }
});

test("F4 regression: UNDO and REDO preserve dirty, malformed, and failed-apply Advanced JSON buffers and keep Save/Run blocked", () => {
  let state = createInitialEditorState(clone(starter));
  state = applyRegionLabCommand(state, {
    type: "UPDATE_NODE_META",
    id: "us_app",
    patch: { label: "Changed label" },
  }).state;

  // 1) Valid but unapplied dirty JSON survives UNDO and REDO
  const pendingValid = JSON.stringify(
    { ...clone(state.document), targets: { ...state.document.targets, p95Ms: 123 } },
    null,
    2,
  );
  state = applyRegionLabCommand(state, { type: "SET_JSON_BUFFER_TEXT", text: pendingValid }).state;
  assert.equal(state.jsonBuffer.dirty, true);
  assert.equal(canSaveOrRun(state), false);

  const afterUndo = applyRegionLabCommand(state, { type: "UNDO" }).state;
  assert.equal(afterUndo.document.graph.nodes.find((n) => n.id === "us_app").label, starter.graph.nodes.find((n) => n.id === "us_app").label);
  assert.equal(afterUndo.jsonBuffer.text, pendingValid);
  assert.equal(afterUndo.jsonBuffer.dirty, true);
  assert.equal(canSaveOrRun(afterUndo), false);

  const afterRedo = applyRegionLabCommand(afterUndo, { type: "REDO" }).state;
  assert.equal(afterRedo.document.graph.nodes.find((n) => n.id === "us_app").label, "Changed label");
  assert.equal(afterRedo.jsonBuffer.text, pendingValid);
  assert.equal(afterRedo.jsonBuffer.dirty, true);
  assert.equal(canSaveOrRun(afterRedo), false);

  // 2) Malformed JSON survives UNDO and REDO
  const broken = applyRegionLabCommand(afterRedo, { type: "SET_JSON_BUFFER_TEXT", text: "{ broken" }).state;
  assert.ok(broken.jsonBuffer.parseError);
  const brokenUndone = applyRegionLabCommand(broken, { type: "UNDO" }).state;
  assert.equal(brokenUndone.jsonBuffer.text, "{ broken");
  assert.ok(brokenUndone.jsonBuffer.parseError);
  assert.equal(canSaveOrRun(brokenUndone), false);

  // 3) Failed APPLY_JSON_BUFFER (validationErrors) survives UNDO and REDO until explicit discard/apply
  const badWarmup = clone(starter);
  badWarmup.workload.warmupSeconds = 500;
  const badText = JSON.stringify(badWarmup, null, 2);
  let badState = applyRegionLabCommand(afterRedo, { type: "SET_JSON_BUFFER_TEXT", text: badText }).state;
  badState = applyRegionLabCommand(badState, { type: "APPLY_JSON_BUFFER" }).state;
  assert.ok(badState.jsonBuffer.validationErrors.length > 0);
  const badUndone = applyRegionLabCommand(badState, { type: "UNDO" }).state;
  assert.equal(badUndone.jsonBuffer.text, badText);
  assert.ok(badUndone.jsonBuffer.validationErrors.length > 0);
  assert.equal(canSaveOrRun(badUndone), false);

  // Explicit discard restores Save/Run gate
  const cleared = applyRegionLabCommand(badUndone, { type: "DISCARD_JSON_BUFFER" }).state;
  assert.equal(cleared.jsonBuffer.dirty, false);
  assert.equal(canSaveOrRun(cleared), true);
});

test("F1 regression: delayed PATCH save preserves concurrent doc, JSON, and name edits and isolates experiment/account switches", async () => {
  const path = require("node:path");
  const { JSDOM } = require("jsdom");
  const { act } = React;
  const h = React.createElement;
  const webSrc = path.resolve(__dirname, "../src");

  const dom = new JSDOM("<html><body><div id='root'></div></body></html>", {
    url: "http://localhost:3000/region-lab/experiments/exp1",
  });
  const savedGlobals = {};
  for (const key of [
    "window",
    "document",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "Element",
    "Node",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
  ]) {
    savedGlobals[key] = Object.getOwnPropertyDescriptor(global, key);
    Object.defineProperty(global, key, { configurable: true, value: dom.window[key] });
  }
  const prevAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = require("react-dom/client");

  const origCss = require.extensions[".css"];
  require.extensions[".css"] = () => {};

  const mockedPaths = [
    require.resolve("next/navigation"),
    require.resolve("next/link"),
    require.resolve("@tanstack/react-query"),
    require.resolve(path.join(webSrc, "components/auth/auth-provider.tsx")),
    require.resolve(path.join(webSrc, "components/shell/theme-select.tsx")),
    require.resolve(path.join(webSrc, "components/shell/top-bar.tsx")),
    require.resolve(path.join(webSrc, "components/region-lab/regional-canvas.tsx")),
    require.resolve(path.join(webSrc, "components/region-lab/properties-panel.tsx")),
    require.resolve(path.join(webSrc, "lib/api/client.ts")),
    require.resolve(path.join(webSrc, "components/region-lab/region-lab.tsx")),
  ];
  const savedCache = new Map(mockedPaths.map((p) => [p, require.cache[p]]));

  let reactRoot;
  try {
    let currentOwner = "owner-a";
    let currentId = "exp1";
    const experiments = {
      "owner-a:exp1": { id: "exp1", revision: 1, name: "Exp One", description: "Desc 1", scenario: clone(starter) },
      "owner-a:exp2": {
        id: "exp2",
        revision: 1,
        name: "Exp Two",
        description: "Desc 2",
        scenario: (() => {
          const s = clone(starter);
          s.graph.nodes.find((n) => n.id === "us_app").label = "Exp Two App";
          return s;
        })(),
      },
      "owner-b:exp1": {
        id: "exp1",
        revision: 1,
        name: "Owner B Exp",
        description: "Private B",
        scenario: (() => {
          const s = clone(starter);
          s.graph.nodes.find((n) => n.id === "us_app").label = "Owner B App";
          return s;
        })(),
      },
    };
    let latestState = null;
    let latestDispatch = null;
    let pendingResolvers = [];
    let lastSubmitted = null;

    require.cache[require.resolve("next/navigation")] = {
      exports: {
        usePathname: () => "/region-lab/experiments/" + currentId,
        useRouter: () => ({ push() {}, replace() {}, back() {}, forward() {} }),
      },
    };
    require.cache[require.resolve("next/link")] = {
      exports: { __esModule: true, default: ({ children, ...props }) => h("a", props, children) },
    };
    require.cache[require.resolve(path.join(webSrc, "components/auth/auth-provider.tsx"))] = {
      exports: { useAuth: () => ({ status: "authed", user: { id: currentOwner } }) },
    };
    require.cache[require.resolve(path.join(webSrc, "components/shell/theme-select.tsx"))] = {
      exports: { ThemeSelect: () => null },
    };
    require.cache[require.resolve(path.join(webSrc, "components/shell/top-bar.tsx"))] = {
      exports: { TopBarUtilities: () => null },
    };
    require.cache[require.resolve(path.join(webSrc, "components/region-lab/regional-canvas.tsx"))] = {
      exports: {
        RegionalCanvas: ({ state, dispatch }) => {
          latestState = state;
          latestDispatch = dispatch;
          return h("div", { "data-testid": "fake-canvas" }, state.document.graph.nodes.find((n) => n.id === "us_app")?.label);
        },
      },
    };
    require.cache[require.resolve(path.join(webSrc, "components/region-lab/properties-panel.tsx"))] = {
      exports: { RegionPropertiesPanel: () => null },
    };
    require.cache[require.resolve(path.join(webSrc, "lib/api/client.ts"))] = {
      exports: {
        api: (_url, options) => {
          lastSubmitted = clone(options.body);
          return new Promise((resolve) => pendingResolvers.push(resolve));
        },
      },
    };
    let Workspace;
    const rerender = () => reactRoot.render(h(Workspace, { view: "experiment", id: currentId }));
    require.cache[require.resolve("@tanstack/react-query")] = {
      exports: {
        useQuery: ({ queryKey }) => ({
          data:
            queryKey[2] === "experiment"
              ? experiments[`${queryKey[1]}:${queryKey[3]}`]
              : queryKey[2] === "runs"
                ? { items: [] }
                : undefined,
          isPending: false,
          error: null,
        }),
        useQueryClient: () => ({
          invalidateQueries: async () => {},
          setQueryData: (key, value) => {
            experiments[`${key[1]}:${key[3]}`] = value;
            rerender();
          },
        }),
      },
    };
    delete require.cache[require.resolve(path.join(webSrc, "components/region-lab/region-lab.tsx"))];
    Workspace = require(path.join(webSrc, "components/region-lab/region-lab.tsx")).RegionLab;

    reactRoot = createRoot(document.getElementById("root"));
    await act(async () => rerender());

    // 1) Concurrent document + JSON + name edits during pending PATCH all survive reply
    await act(async () => {
      latestDispatch({ type: "UPDATE_NODE_META", id: "us_app", patch: { label: "Edit before save" } });
    });
    const saveBtn = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Save revision");
    await act(async () => saveBtn().click());
    assert.equal(pendingResolvers.length, 1);

    const pendingJson = JSON.stringify(
      { ...clone(latestState.document), targets: { ...latestState.document.targets, p95Ms: 222 } },
      null,
      2,
    );
    const workloadTab = () =>
      [...document.querySelectorAll("[role='tab']")].find((b) =>
        b.textContent.includes("Workload & Outage"),
      );
    const nameInput = () =>
      [...document.querySelectorAll("label")]
        .find((l) => l.textContent.trim().startsWith("Name"))
        ?.querySelector("input");
    const nativeInputSetter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
    await act(async () => {
      workloadTab()?.click();
    });
    await act(async () => {
      latestDispatch({ type: "UPDATE_NODE_META", id: "us_app", patch: { label: "Later edit during save" } });
      latestDispatch({ type: "SET_JSON_BUFFER_TEXT", text: pendingJson });
      const inp = nameInput();
      assert.ok(inp, "Name input must be rendered");
      nativeInputSetter.call(inp, "Renamed while saving");
      inp.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      inp.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(nameInput().value, "Renamed while saving");

    const resolveFirst = pendingResolvers.shift();
    await act(async () => {
      resolveFirst({
        ...experiments["owner-a:exp1"],
        revision: 2,
        name: lastSubmitted.name,
        description: lastSubmitted.description,
        scenario: lastSubmitted.scenario,
      });
      await Promise.resolve();
    });

    assert.equal(latestState.document.graph.nodes.find((n) => n.id === "us_app").label, "Later edit during save");
    assert.equal(latestState.jsonBuffer.text, pendingJson);
    assert.equal(latestState.jsonBuffer.dirty, true);
    assert.equal(nameInput().value, "Renamed while saving");
    assert.equal(canSaveOrRun(latestState), false);
    assert.ok(latestState.history.undoStack.length >= 2, "Undo history must not be wiped by delayed save");

    // 2) Switching experiment while PATCH is pending does not pollute the newly opened experiment
    await act(async () => {
      latestDispatch({ type: "DISCARD_JSON_BUFFER" });
    });
    await act(async () => saveBtn().click());
    assert.equal(pendingResolvers.length, 1);

    currentId = "exp2";
    await act(async () => rerender());
    assert.equal(latestState.document.graph.nodes.find((n) => n.id === "us_app").label, "Exp Two App");

    const resolveExp1 = pendingResolvers.shift();
    await act(async () => {
      resolveExp1({
        ...experiments["owner-a:exp1"],
        revision: 3,
        name: lastSubmitted.name,
        description: lastSubmitted.description,
        scenario: lastSubmitted.scenario,
      });
      await Promise.resolve();
    });
    assert.equal(experiments["owner-a:exp1"].revision, 2, "Unmounted exp1 delayed PATCH must not mutate cache after route switch");
    assert.equal(latestState.document.graph.nodes.find((n) => n.id === "us_app").label, "Exp Two App");

    // 3) Switching account on the same experiment ID while PATCH is pending preserves strict user-session isolation
    currentId = "exp1";
    await act(async () => rerender());
    await act(async () => {
      latestDispatch({ type: "UPDATE_NODE_META", id: "us_app", patch: { label: "Owner A Pending" } });
    });
    await act(async () => saveBtn().click());
    assert.equal(pendingResolvers.length, 1);

    currentOwner = "owner-b";
    await act(async () => rerender());
    assert.equal(latestState.document.graph.nodes.find((n) => n.id === "us_app").label, "Owner B App");
    await act(async () => {
      latestDispatch({ type: "UPDATE_NODE_META", id: "us_app", patch: { label: "Owner B Local Edit" } });
    });

    const resolveOwnerA = pendingResolvers.shift();
    await act(async () => {
      resolveOwnerA({
        ...experiments["owner-a:exp1"],
        revision: 4,
        name: lastSubmitted.name,
        description: lastSubmitted.description,
        scenario: lastSubmitted.scenario,
      });
      await Promise.resolve();
    });
    assert.equal(latestState.document.graph.nodes.find((n) => n.id === "us_app").label, "Owner B Local Edit");
    assert.equal(experiments["owner-a:exp1"].revision, 2, "Cross-account delayed PATCH must not mutate query cache");
    const statusText = [...document.querySelectorAll("[role='status']")].map((el) => el.textContent).join(" ");
    assert.equal(statusText.includes("Saved"), false, "Account B must not receive Account A save status");
    // 4) Key-reordered PostgreSQL jsonb save reply clears dirty and enables Run saved revision
    const reverseKeysDeep = (v) => {
      if (Array.isArray(v)) return v.map(reverseKeysDeep);
      if (v && typeof v === "object") {
        return Object.fromEntries(
          Object.keys(v)
            .reverse()
            .map((k) => [k, reverseKeysDeep(v[k])]),
        );
      }
      return v;
    };
    const reorderedScenario = reverseKeysDeep(starter);
    assert.notEqual(JSON.stringify(reorderedScenario), JSON.stringify(starter));
    assert.equal(canonicalJsonStringify(reorderedScenario), canonicalJsonStringify(starter));
    await act(async () => saveBtn().click());
    assert.equal(pendingResolvers.length, 1);
    const resolveReordered = pendingResolvers.shift();
    await act(async () => {
      resolveReordered({
        ...experiments["owner-b:exp1"],
        revision: 2,
        name: lastSubmitted.name,
        description: lastSubmitted.description,
        scenario: reverseKeysDeep(lastSubmitted.scenario),
      });
      await Promise.resolve();
    });
    const runBtn = [...document.querySelectorAll("button")].find((b) => b.textContent === "Run saved revision");
    assert.equal(runBtn.disabled, false, "Run saved revision must enable after jsonb key-reordered save reply");
  } finally {
    if (reactRoot) await act(async () => reactRoot.unmount());
    dom.window.close();
    for (const [p, entry] of savedCache.entries()) {
      if (entry) require.cache[p] = entry;
      else delete require.cache[p];
    }
    require.extensions[".css"] = origCss;
    global.IS_REACT_ACT_ENVIRONMENT = prevAct;
    for (const [key, desc] of Object.entries(savedGlobals)) {
      if (desc) Object.defineProperty(global, key, desc);
      else delete global[key];
    }
  }
});

test("B1 regression: disjoint region frames and atomic coordinate rebasing prevent cross-region hit-test overlap", () => {
  // Exact Codex B1 counterexample: add cache at (500, 24) in us-east, connect us_app -> cache,
  // then MOVE_NODE_REGION to eu-west without coordinates (Inspector path)
  let state = createInitialEditorState(clone(starter));
  state = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "cache",
    region: "us-east",
    x: 500,
    y: 24,
  }).state;
  const cacheId = state.viewState.selection.id;
  state = applyRegionLabCommand(state, {
    type: "CONNECT_EDGE",
    from: "us_app",
    to: cacheId,
  }).state;
  const beforeMove = clone(state.document.graph.nodes.find((n) => n.id === cacheId));

  const moved = applyRegionLabCommand(state, {
    type: "MOVE_NODE_REGION",
    id: cacheId,
    targetRegion: "eu-west",
  });
  assert.equal(moved.outcome.ok, true);
  state = moved.state;
  assert.equal(canSaveOrRun(state), true);

  const lanes = computeRegionLanes(state.document.regions, state.document.graph.nodes);
  for (let i = 1; i < lanes.length; i++) {
    assert.ok(
      lanes[i - 1].y + lanes[i - 1].h < lanes[i].y,
      `Lanes ${lanes[i - 1].region} and ${lanes[i].region} must be strictly disjoint`,
    );
  }

  const movedCache = state.document.graph.nodes.find((n) => n.id === cacheId);
  assert.equal(movedCache.region, "eu-west");
  assert.equal(
    state.document.graph.nodes.find((n) => n.id === "eu_clients").y,
    200,
    "Inspector move must rebase the moved node into eu-west without displacing existing eu-west nodes",
  );
  assert.equal(
    findRegionAtPoint(lanes, movedCache.x + NODE_W / 2, movedCache.y + NODE_H / 2),
    "eu-west",
    "Inspector-moved cache center must hit-test inside eu-west, never us-east",
  );

  // Small subsequent drag (+24, +12) retains eu-west
  const smallDrag = applyRegionLabCommand(state, {
    type: "MOVE_NODE_POSITION",
    id: cacheId,
    x: movedCache.x + 24,
    y: movedCache.y + 12,
  });
  assert.equal(smallDrag.outcome.ok, true);
  const afterDragNode = smallDrag.state.document.graph.nodes.find((n) => n.id === cacheId);
  const lanesAfterDrag = computeRegionLanes(smallDrag.state.document.regions, smallDrag.state.document.graph.nodes);
  assert.equal(
    findRegionAtPoint(lanesAfterDrag, afterDragNode.x + NODE_W / 2, afterDragNode.y + NODE_H / 2),
    "eu-west",
  );

  // Single-step UNDO restores both region and original (x, y) coordinates cleanly
  const undoneDrag = applyRegionLabCommand(smallDrag.state, { type: "UNDO" }).state;
  const undoneMove = applyRegionLabCommand(undoneDrag, { type: "UNDO" }).state;
  const restoredNode = undoneMove.document.graph.nodes.find((n) => n.id === cacheId);
  assert.equal(restoredNode.region, beforeMove.region);
  assert.equal(restoredNode.x, beforeMove.x);
  assert.equal(restoredNode.y, beforeMove.y);

  // Activating ap-south keeps all 3 region lanes disjoint and every node inside its own lane
  const apAdded = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "app",
    region: "ap-south",
    x: 240,
    y: 12,
  }).state;
  const threeLanes = computeRegionLanes(apAdded.document.regions, apAdded.document.graph.nodes);
  for (let i = 1; i < threeLanes.length; i++) {
    assert.ok(threeLanes[i - 1].y + threeLanes[i - 1].h < threeLanes[i].y);
  }
  for (const n of apAdded.document.graph.nodes) {
    assert.equal(
      findRegionAtPoint(threeLanes, n.x + NODE_W / 2, n.y + NODE_H / 2),
      n.region,
      `Node ${n.id} (${n.region}) must hit-test inside its own region lane`,
    );
  }
});

test("B2 regression: Focus selected centers offscreen nodes and edges without mutating document, history, or numerical fingerprint", () => {
  let state = createInitialEditorState(clone(starter));
  // Empty selection -> null (no-op)
  assert.equal(
    computeFocusViewport(state.document, null, { w: 900, h: 500 }, state.viewState.viewport),
    null,
  );

  // Move us_app far offscreen and pan viewport elsewhere
  state = applyRegionLabCommand(state, {
    type: "MOVE_NODE_POSITION",
    id: "us_app",
    x: 4200,
    y: 2800,
  }).state;
  state = applyRegionLabCommand(state, {
    type: "SET_VIEWPORT",
    viewport: { x: -100, y: -100, k: 0.4 },
  }).state;

  const beforeFp = computeNumericalFingerprint(state.document);
  const beforeEditVer = state.editVersion;
  const beforeUndoLen = state.history.undoStack.length;
  const stageSize = { w: 900, h: 500 };

  const focusedVp = computeFocusViewport(
    state.document,
    { kind: "node", id: "us_app" },
    stageSize,
    state.viewState.viewport,
  );
  assert.ok(focusedVp !== null);
  assert.ok(Number.isFinite(focusedVp.x) && Number.isFinite(focusedVp.y));
  assert.ok(focusedVp.k >= 0.3 && focusedVp.k <= 2.0);

  const usApp = state.document.graph.nodes.find((n) => n.id === "us_app");
  const pt = screen({ x: usApp.x + NODE_W / 2, y: usApp.y + NODE_H / 2 }, focusedVp);
  assert.ok(Math.abs(pt.x - stageSize.w / 2) <= 2, `Focused node X (${pt.x}) must be centered`);
  assert.ok(Math.abs(pt.y - stageSize.h / 2) <= 2, `Focused node Y (${pt.y}) must be centered`);

  // Applying SET_VIEWPORT must not mutate document, editVersion, undo history, or numerical fingerprint
  const afterFocus = applyRegionLabCommand(state, { type: "SET_VIEWPORT", viewport: focusedVp }).state;
  assert.equal(afterFocus.editVersion, beforeEditVer);
  assert.equal(afterFocus.history.undoStack.length, beforeUndoLen);
  assert.equal(computeNumericalFingerprint(afterFocus.document), beforeFp);

  // Edge focus also produces a finite bounded viewport centering the edge midpoint
  const edgeId = state.document.graph.edges[0].id;
  const edgeVp = computeFocusViewport(
    state.document,
    { kind: "edge", id: edgeId },
    stageSize,
    state.viewState.viewport,
  );
  assert.ok(edgeVp !== null && Number.isFinite(edgeVp.x) && Number.isFinite(edgeVp.y));
  assert.ok(edgeVp.k >= 0.3 && edgeVp.k <= 2.0);

  // Canvas toolbar renders Focus selected enabled when selected, disabled when empty
  const htmlSelected = renderToStaticMarkup(
    React.createElement(RegionalCanvas, {
      state: { ...afterFocus, viewState: { ...afterFocus.viewState, selection: { kind: "node", id: "us_app" } } },
      dispatch: () => {},
      onRequestDeleteNode: () => {},
    }),
  );
  assert.ok(htmlSelected.includes("Focus selected"));
  assert.equal(htmlSelected.includes('disabled="" title="Focus selected component (F)"'), false);

  const htmlNone = renderToStaticMarkup(
    React.createElement(RegionalCanvas, {
      state: { ...afterFocus, viewState: { ...afterFocus.viewState, selection: null } },
      dispatch: () => {},
      onRequestDeleteNode: () => {},
    }),
  );
  assert.ok(htmlNone.includes('disabled="" title="Focus selected component (F)"'));
});

test("B1 residual regression: initial load, LOAD_SCENARIO, APPLY_JSON_BUFFER, UNDO/REDO, and MOVE_NODE_POSITION enforce coherent disjoint node/region geometry", () => {
  function assertCoherentLayout(doc, label) {
    assert.equal(validateRegionLabScenario(doc).ok, true, `${label}: scenario must remain valid`);
    const lanes = computeRegionLanes(doc.regions, doc.graph.nodes);
    for (let i = 1; i < lanes.length; i++) {
      assert.ok(
        lanes[i - 1].y + lanes[i - 1].h < lanes[i].y,
        `${label}: lanes ${lanes[i - 1].region} and ${lanes[i].region} must be strictly disjoint`,
      );
    }
    for (const n of doc.graph.nodes) {
      const lane = lanes.find((l) => l.region === n.region);
      assert.ok(lane, `${label}: lane must exist for ${n.id} (${n.region})`);
      assert.ok(
        n.x >= lane.x && n.x + NODE_W <= lane.x + lane.w && n.y >= lane.y && n.y + NODE_H <= lane.y + lane.h,
        `${label}: node ${n.id} (${n.x},${n.y}) must lie strictly inside ${n.region} lane (${lane.x},${lane.y},${lane.w},${lane.h})`,
      );
      assert.equal(
        findRegionAtPoint(lanes, n.x + NODE_W / 2, n.y + NODE_H / 2),
        n.region,
        `${label}: node ${n.id} center must hit-test as ${n.region}`,
      );
    }
  }

  // 0) Identity guarantee: clean already-disjoint starter is NOT modified
  const cleanRes = normalizeRegionalLayout(clone(starter));
  assert.equal(cleanRes.repaired, false);
  assert.equal(canonicalJsonStringify(cleanRes.document), canonicalJsonStringify(starter));
  assertCoherentLayout(cleanRes.document, "starter");

  // 1) Exact Codex 2-region counterexample: legal older save / JSON with eu_clients.y = 0, eu_app.y = 0
  const overlap2 = clone(starter);
  for (const n of overlap2.graph.nodes) {
    if (n.region === "eu-west") n.y = 0;
  }
  const fp2 = computeNumericalFingerprint(overlap2);
  assert.equal(validateRegionLabScenario(overlap2).ok, true);

  // 1a) Initial load path (createInitialEditorState)
  const initial = createInitialEditorState(overlap2);
  assertCoherentLayout(initial.document, "createInitialEditorState(2-region overlap)");
  assert.equal(computeNumericalFingerprint(initial.document), fp2, "Layout repair must not change numerical fingerprint");
  assert.equal(canSaveOrRun(initial), true);
  assert.equal(initial.jsonBuffer.dirty, false);
  assert.equal(initial.jsonBuffer.text, JSON.stringify(initial.document, null, 2));
  assert.equal(
    canonicalJsonStringify(initial.document),
    canonicalJsonStringify(normalizeRegionalLayout(overlap2).document),
    "Untouched overlapping save matches normalized baseline for clean dirty semantics",
  );

  // Small subsequent drag (+24, +12) on eu_app after loading overlapping save retains eu-west
  const euAppInit = initial.document.graph.nodes.find((n) => n.id === "eu_app");
  const afterSmallDrag = applyRegionLabCommand(initial, {
    type: "MOVE_NODE_POSITION",
    id: "eu_app",
    x: euAppInit.x + 24,
    y: euAppInit.y + 12,
  }).state;
  assert.equal(afterSmallDrag.document.graph.nodes.find((n) => n.id === "eu_app").region, "eu-west");
  assertCoherentLayout(afterSmallDrag.document, "small drag after overlapping load");

  // 1b) LOAD_SCENARIO path
  const loaded = applyRegionLabCommand(createInitialEditorState(clone(starter)), {
    type: "LOAD_SCENARIO",
    scenario: overlap2,
  }).state;
  assertCoherentLayout(loaded.document, "LOAD_SCENARIO(2-region overlap)");
  assert.equal(computeNumericalFingerprint(loaded.document), fp2);

  // 1c) APPLY_JSON_BUFFER + UNDO + REDO path (2 regions)
  let jsonState = createInitialEditorState(clone(starter));
  jsonState = applyRegionLabCommand(jsonState, {
    type: "SET_JSON_BUFFER_TEXT",
    text: JSON.stringify(overlap2, null, 2),
  }).state;
  const applyRes = applyRegionLabCommand(jsonState, { type: "APPLY_JSON_BUFFER" });
  assert.equal(applyRes.outcome.ok, true);
  jsonState = applyRes.state;
  assertCoherentLayout(jsonState.document, "APPLY_JSON_BUFFER(2-region overlap)");
  assert.equal(computeNumericalFingerprint(jsonState.document), fp2);
  assert.equal(canSaveOrRun(jsonState), true);
  assert.equal(jsonState.jsonBuffer.dirty, false);

  const undone2 = applyRegionLabCommand(jsonState, { type: "UNDO" }).state;
  assertCoherentLayout(undone2.document, "UNDO after 2-region overlap JSON apply");
  assert.equal(undone2.document.graph.nodes.find((n) => n.id === "eu_app").y, 200);
  const redone2 = applyRegionLabCommand(undone2, { type: "REDO" }).state;
  assertCoherentLayout(redone2.document, "REDO after 2-region overlap JSON apply");
  assert.equal(computeNumericalFingerprint(redone2.document), fp2);

  // 2) Three-region overlapping legal coordinates (us-east, eu-west, ap-south all at y = 0)
  let threeBase = createInitialEditorState(clone(starter));
  threeBase = applyRegionLabCommand(threeBase, {
    type: "ADD_NODE",
    nodeType: "app",
    region: "ap-south",
    x: 240,
    y: 400,
  }).state;
  const apAppId = threeBase.viewState.selection.id;
  threeBase = applyRegionLabCommand(threeBase, {
    type: "CONNECT_EDGE",
    from: apAppId,
    to: "primary",
  }).state;
  const apRoute = threeBase.document.routing.find((r) => r.originRegion === "ap-south");
  if (apRoute) {
    threeBase = applyRegionLabCommand(threeBase, {
      type: "UPDATE_SCENARIO_PATCH",
      updater: (d) => {
        for (const r of d.routing) {
          if (r.originRegion === "ap-south") r.primaryEntryNodeId = apAppId;
        }
      },
    }).state;
  }
  const overlap3 = clone(threeBase.document);
  for (const n of overlap3.graph.nodes) n.y = 0;
  const fp3 = computeNumericalFingerprint(overlap3);
  assert.equal(validateRegionLabScenario(overlap3).ok, true);

  const loaded3 = createInitialEditorState(overlap3);
  assertCoherentLayout(loaded3.document, "createInitialEditorState(3-region overlap)");
  assert.equal(computeNumericalFingerprint(loaded3.document), fp3);

  let applied3 = applyRegionLabCommand(threeBase, {
    type: "SET_JSON_BUFFER_TEXT",
    text: JSON.stringify(overlap3, null, 2),
  }).state;
  applied3 = applyRegionLabCommand(applied3, { type: "APPLY_JSON_BUFFER" }).state;
  assertCoherentLayout(applied3.document, "APPLY_JSON_BUFFER(3-region overlap)");
  assert.equal(computeNumericalFingerprint(applied3.document), fp3);

  // History restoration (including hydrated overlapping history entry) stays coherent
  const undone3 = applyRegionLabCommand(applied3, { type: "UNDO" }).state;
  assertCoherentLayout(undone3.document, "UNDO(3-region)");
  const redone3 = applyRegionLabCommand(undone3, { type: "REDO" }).state;
  assertCoherentLayout(redone3.document, "REDO(3-region)");
  const hydratedBadHistory = {
    ...applied3,
    history: { ...applied3.history, undoStack: [clone(overlap3)] },
  };
  const restoredBad = applyRegionLabCommand(hydratedBadHistory, { type: "UNDO" }).state;
  assertCoherentLayout(restoredBad.document, "UNDO(defense-in-depth overlapping snapshot)");

  // 3) Direct MOVE_NODE_POSITION that would push us-east frame downward over eu-west & ap-south
  const stretchDown = applyRegionLabCommand(loaded3, {
    type: "MOVE_NODE_POSITION",
    id: "us_app",
    x: 4200,
    y: 2800,
  }).state;
  assert.equal(stretchDown.document.graph.nodes.find((n) => n.id === "us_app").y, 2800);
  assertCoherentLayout(stretchDown.document, "MOVE_NODE_POSITION large-Y downward stretch");
  assert.equal(computeNumericalFingerprint(stretchDown.document), fp3);
  const undoneStretch = applyRegionLabCommand(stretchDown, { type: "UNDO" }).state;
  assertCoherentLayout(undoneStretch.document, "UNDO after large-Y downward stretch");

  // Direct MOVE_NODE_POSITION trying to push eu_app upward into us-east stays inside eu-west
  const pushUp = applyRegionLabCommand(loaded, {
    type: "MOVE_NODE_POSITION",
    id: "eu_app",
    x: 250,
    y: -200,
  }).state;
  assert.equal(pushUp.document.graph.nodes.find((n) => n.id === "eu_app").region, "eu-west");
  assertCoherentLayout(pushUp.document, "MOVE_NODE_POSITION upward clamp");

  // 4) Extreme boundary coordinates near coordMax still pack cleanly within V1 bounds
  const extreme = clone(starter);
  extreme.graph.nodes.find((n) => n.id === "us_clients").y = -100000;
  extreme.graph.nodes.find((n) => n.id === "us_app").y = 100000;
  extreme.graph.nodes.find((n) => n.id === "eu_clients").y = 0;
  extreme.graph.nodes.find((n) => n.id === "eu_app").y = 0;
  const extremeState = createInitialEditorState(extreme);
  assertCoherentLayout(extremeState.document, "extreme coordMin/coordMax overflow guard");
  assert.equal(computeNumericalFingerprint(extremeState.document), computeNumericalFingerprint(extreme));
});
