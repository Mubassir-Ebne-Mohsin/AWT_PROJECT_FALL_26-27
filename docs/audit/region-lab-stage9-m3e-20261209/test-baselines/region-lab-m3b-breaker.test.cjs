const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const starter = require("@/lib/region-lab-starter.json");
const {
  BREAKER_COUNTABLE_FAILURES,
  computeNumericalFingerprint,
  DEFAULT_CIRCUIT_BREAKER,
  M3_EXTENSION_PLACEHOLDERS,
  M3B_BREAKER_LIMITS,
  validateRegionLabScenario,
} = require("@/lib/region-lab/contract");
const {
  applyRegionLabCommand,
  canSaveOrRun,
  createInitialEditorState,
} = require("@/lib/region-lab/editor-model");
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

test("M3b-01: V1 rejects circuit breakers; V2 supports attach, update, remove, undo/redo, and split per-op scopes", () => {
  const v1 = createInitialEditorState(clone(starter));
  const firstEdge = v1.document.graph.edges[0];
  assert.ok(firstEdge);

  const blocked = applyRegionLabCommand(v1, {
    type: "ADD_CIRCUIT_BREAKER",
    edgeId: firstEdge.id,
  });
  assert.equal(blocked.outcome.ok, false);
  assert.equal(blocked.outcome.code, "V1_EXTENSIONS_FORBIDDEN");

  let state = makeUpgradedV2State();
  const added = applyRegionLabCommand(state, {
    type: "ADD_CIRCUIT_BREAKER",
    edgeId: firstEdge.id,
    operationIds: [firstEdge.operationIds[0]],
    label: "Read breaker",
  });
  assert.equal(added.outcome.ok, true);
  state = added.state;
  assert.equal(canSaveOrRun(state), true);
  assert.equal(state.document.extensions.circuitBreakers.length, 1);
  const cb1 = state.document.extensions.circuitBreakers[0];
  assert.equal(cb1.scope.edgeId, firstEdge.id);
  assert.deepEqual(cb1.scope.operationIds, [firstEdge.operationIds[0]]);
  assert.equal(cb1.windowMs, DEFAULT_CIRCUIT_BREAKER.windowMs);

  // Overlapping op on same edge rejected
  const overlapRes = applyRegionLabCommand(state, {
    type: "ADD_CIRCUIT_BREAKER",
    edgeId: firstEdge.id,
    operationIds: [firstEdge.operationIds[0]],
  });
  assert.equal(overlapRes.outcome.ok, false);
  assert.equal(overlapRes.outcome.code, "BREAKER_OVERLAPPING_SCOPE");

  // Second breaker on remaining uncovered op succeeds (when edge has >= 2 ops)
  if (firstEdge.operationIds.length >= 2) {
    const second = applyRegionLabCommand(state, {
      type: "ADD_CIRCUIT_BREAKER",
      edgeId: firstEdge.id,
    });
    assert.equal(second.outcome.ok, true);
    assert.equal(second.state.document.extensions.circuitBreakers.length, 2);
    assert.deepEqual(
      second.state.document.extensions.circuitBreakers[1].scope.operationIds,
      firstEdge.operationIds.slice(1),
    );
    state = second.state;
  }

  // Update breaker bounds and verify invalid edits are rejected
  const badProbe = applyRegionLabCommand(state, {
    type: "UPDATE_CIRCUIT_BREAKER",
    id: cb1.id,
    patch: { halfOpenMaxProbes: 2, halfOpenSuccessesToClose: 3 },
  });
  assert.equal(badProbe.outcome.ok, false);
  assert.equal(badProbe.outcome.code, "BREAKER_PROBE_BOUNDS");

  const badSelfCount = applyRegionLabCommand(state, {
    type: "UPDATE_CIRCUIT_BREAKER",
    id: cb1.id,
    patch: { countedFailures: ["UNAVAILABLE", "CIRCUIT_OPEN"] },
  });
  assert.equal(badSelfCount.outcome.ok, false);
  assert.equal(badSelfCount.outcome.code, "BREAKER_SELF_COUNT_FORBIDDEN");

  const updated = applyRegionLabCommand(state, {
    type: "UPDATE_CIRCUIT_BREAKER",
    id: cb1.id,
    patch: {
      windowMs: 5000,
      minimumSamples: 10,
      failureRateThreshold: 0.4,
      openDurationMs: 2500,
      halfOpenMaxProbes: 4,
      halfOpenSuccessesToClose: 2,
      countedFailures: ["UNAVAILABLE", "DEADLINE"],
    },
  });
  assert.equal(updated.outcome.ok, true);
  state = updated.state;
  assert.equal(canSaveOrRun(state), true);

  // Remove breaker -> undo restores -> redo removes cleanly
  const removed = applyRegionLabCommand(state, {
    type: "REMOVE_CIRCUIT_BREAKER",
    id: cb1.id,
  });
  assert.equal(removed.outcome.ok, true);
  assert.equal(
    (removed.state.document.extensions?.circuitBreakers ?? []).some((b) => b.id === cb1.id),
    false,
  );
  const undone = applyRegionLabCommand(removed.state, { type: "UNDO" });
  assert.equal(
    undone.state.document.extensions.circuitBreakers.some((b) => b.id === cb1.id),
    true,
  );
  const redone = applyRegionLabCommand(undone.state, { type: "REDO" });
  assert.equal(
    (redone.state.document.extensions?.circuitBreakers ?? []).some((b) => b.id === cb1.id),
    false,
  );
});

test("M3b-02: contract validation enforces every BREAKER_* error code (even when disabled) and keeps M3c-M3e blocked", () => {
  const base = makeUpgradedV2State().document;
  const edge = base.graph.edges[0];
  const makeValidBreaker = (overrides = {}) => ({
    id: "cb_1",
    label: "Breaker 1",
    enabled: true,
    scope: { kind: "edge", edgeId: edge.id, operationIds: [edge.operationIds[0]] },
    windowMs: 10000,
    minimumSamples: 20,
    failureRateThreshold: 0.5,
    countedFailures: [...BREAKER_COUNTABLE_FAILURES],
    openDurationMs: 5000,
    halfOpenMaxProbes: 3,
    halfOpenSuccessesToClose: 2,
    ...overrides,
  });

  // Valid V2 breaker draft passes
  const good = { ...clone(base), extensions: { circuitBreakers: [makeValidBreaker()] } };
  assert.equal(validateRegionLabScenario(good).ok, true);

  // Unknown edge (even when disabled)
  const unknownEdge = clone(good);
  unknownEdge.extensions.circuitBreakers[0].enabled = false;
  unknownEdge.extensions.circuitBreakers[0].scope.edgeId = "no_such_edge";
  const rUnknown = validateRegionLabScenario(unknownEdge);
  assert.equal(rUnknown.ok, false);
  assert.ok(rUnknown.errors.some((e) => e.code === "BREAKER_UNKNOWN_EDGE"));

  // Unknown operation
  const unknownOp = clone(good);
  unknownOp.extensions.circuitBreakers[0].scope.operationIds = ["nonexistent_op"];
  const rOp = validateRegionLabScenario(unknownOp);
  assert.equal(rOp.ok, false);
  assert.ok(rOp.errors.some((e) => e.code === "BREAKER_UNKNOWN_OPERATION"));

  // Duplicate operation
  const dupOp = clone(good);
  dupOp.extensions.circuitBreakers[0].scope.operationIds = [
    edge.operationIds[0],
    edge.operationIds[0],
  ];
  const rDup = validateRegionLabScenario(dupOp);
  assert.equal(rDup.ok, false);
  assert.ok(rDup.errors.some((e) => e.code === "BREAKER_DUPLICATE_OPERATION"));

  // Overlapping scope across breakers (including disabled second breaker)
  const overlap = clone(good);
  overlap.extensions.circuitBreakers.push(
    makeValidBreaker({ id: "cb_2", enabled: false }),
  );
  const rOverlap = validateRegionLabScenario(overlap);
  assert.equal(rOverlap.ok, false);
  assert.ok(rOverlap.errors.some((e) => e.code === "BREAKER_OVERLAPPING_SCOPE"));

  // CIRCUIT_OPEN self-counting forbidden
  const selfCount = clone(good);
  selfCount.extensions.circuitBreakers[0].countedFailures = ["UNAVAILABLE", "CIRCUIT_OPEN"];
  const rSelf = validateRegionLabScenario(selfCount);
  assert.equal(rSelf.ok, false);
  assert.ok(rSelf.errors.some((e) => e.code === "BREAKER_SELF_COUNT_FORBIDDEN"));

  // Probe bounds violation
  const badProbes = clone(good);
  badProbes.extensions.circuitBreakers[0].halfOpenMaxProbes = 2;
  badProbes.extensions.circuitBreakers[0].halfOpenSuccessesToClose = 3;
  const rProbes = validateRegionLabScenario(badProbes);
  assert.equal(rProbes.ok, false);
  assert.ok(rProbes.errors.some((e) => e.code === "BREAKER_PROBE_BOUNDS"));

  // Max 16 count exceeded
  const tooMany = clone(good);
  tooMany.extensions.circuitBreakers = Array.from(
    { length: M3B_BREAKER_LIMITS.maxBreakers + 1 },
    (_, i) => makeValidBreaker({ id: `cb_${i}` }),
  );
  const rMax = validateRegionLabScenario(tooMany);
  assert.equal(rMax.ok, false);
  assert.ok(rMax.errors.some((e) => e.code === "BREAKER_MAX_COUNT_EXCEEDED"));

  // Global ID collision with node ID
  const dupGlobal = clone(good);
  dupGlobal.extensions.circuitBreakers[0].id = base.graph.nodes[0].id;
  const rGlobal = validateRegionLabScenario(dupGlobal);
  assert.equal(rGlobal.ok, false);
  assert.ok(rGlobal.errors.some((e) => e.code === "DUPLICATE_GLOBAL_ID"));

  // Async edge and queue -> worker edge forbidden
  let qState = makeUpgradedV2State();
  qState = applyRegionLabCommand(qState, { type: "ADD_NODE", nodeType: "queue", region: "us-east", x: 380, y: 120 }).state;
  const queueId = qState.viewState.selection.id;
  qState = applyRegionLabCommand(qState, { type: "ADD_NODE", nodeType: "worker", region: "us-east", x: 580, y: 120 }).state;
  const workerId = qState.viewState.selection.id;
  const appId = qState.document.graph.nodes.find((n) => n.type === "app").id;
  qState = applyRegionLabCommand(qState, { type: "CONNECT_EDGE", from: appId, to: queueId, mode: "async" }).state;
  const asyncEdgeId = qState.viewState.selection.id;
  qState = applyRegionLabCommand(qState, { type: "CONNECT_EDGE", from: queueId, to: workerId, mode: "sync" }).state;
  const qwEdgeId = qState.viewState.selection.id;

  const tryAsync = applyRegionLabCommand(qState, { type: "ADD_CIRCUIT_BREAKER", edgeId: asyncEdgeId });
  assert.equal(tryAsync.outcome.ok, false);
  assert.equal(tryAsync.outcome.code, "BREAKER_ASYNC_EDGE_FORBIDDEN");

  const tryQw = applyRegionLabCommand(qState, { type: "ADD_CIRCUIT_BREAKER", edgeId: qwEdgeId });
  assert.equal(tryQw.outcome.ok, false);
  assert.equal(tryQw.outcome.code, "BREAKER_QUEUE_WORKER_FORBIDDEN");

  const asyncDoc = clone(qState.document);
  asyncDoc.extensions = {
    circuitBreakers: [
      makeValidBreaker({
        id: "cb_async",
        scope: { kind: "edge", edgeId: asyncEdgeId, operationIds: [edge.operationIds[0]] },
      }),
    ],
  };
  assert.ok(validateRegionLabScenario(asyncDoc).errors.some((e) => e.code === "BREAKER_ASYNC_EDGE_FORBIDDEN"));

  const qwDoc = clone(qState.document);
  qwDoc.extensions = {
    circuitBreakers: [
      makeValidBreaker({
        id: "cb_qw",
        scope: { kind: "edge", edgeId: qwEdgeId, operationIds: [edge.operationIds[0]] },
      }),
    ],
  };
  assert.ok(validateRegionLabScenario(qwDoc).errors.some((e) => e.code === "BREAKER_QUEUE_WORKER_FORBIDDEN"));

  // M3d-M3e remain explicitly blocked and exactly 2 placeholders exist (owner-approved M3c update)
  assert.deepEqual(
    M3_EXTENSION_PLACEHOLDERS.map((p) => p.id),
    ["dns_failover"],
  );
  for (const [k, v] of [
    ["dnsFailover", { enabled: false }],
  ]) {
    const blocked = validateRegionLabScenario({ ...clone(base), extensions: { [k]: v } });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.errors[0].code, "EXTENSION_NOT_IMPLEMENTED");
  }
});

test("M3b-03: disconnecting edge or deleting node atomically cascades attached circuit breakers and undoes in one step", () => {
  let state = makeUpgradedV2State();
  state = applyRegionLabCommand(state, {
    type: "ADD_NODE",
    nodeType: "cache",
    region: "us-east",
    x: 420,
    y: 40,
    label: "US Cache",
  }).state;
  const cacheId = state.viewState.selection.id;
  const appId = state.document.graph.nodes.find((n) => n.type === "app").id;
  state = applyRegionLabCommand(state, { type: "CONNECT_EDGE", from: appId, to: cacheId }).state;
  const edgeId = state.viewState.selection.id;
  state = applyRegionLabCommand(state, { type: "ADD_CIRCUIT_BREAKER", edgeId }).state;
  assert.equal(state.document.extensions.circuitBreakers.length, 1);

  // Disconnect edge removes breaker atomically
  const disconnected = applyRegionLabCommand(state, { type: "DISCONNECT_EDGE", id: edgeId });
  assert.equal(disconnected.outcome.ok, true);
  assert.equal(disconnected.state.document.extensions, undefined);

  // Single UNDO restores both edge and breaker!
  const restored = applyRegionLabCommand(disconnected.state, { type: "UNDO" }).state;
  assert.equal(restored.document.graph.edges.some((e) => e.id === edgeId), true);
  assert.equal(restored.document.extensions.circuitBreakers.length, 1);

  // Delete node also removes attached edge & breaker atomically
  const deleted = applyRegionLabCommand(restored, {
    type: "DELETE_NODE",
    id: cacheId,
    repairMode: "atomic_cascade",
  });
  assert.equal(deleted.outcome.ok, true);
  assert.equal(deleted.state.document.extensions, undefined);
});

test("M3b-04: visual breaker label edit preserves numerical fingerprint; SSR renders edge CB badge & inspector controls", () => {
  let state = makeUpgradedV2State();
  const edge = state.document.graph.edges[0];
  state = applyRegionLabCommand(state, {
    type: "ADD_CIRCUIT_BREAKER",
    edgeId: edge.id,
    label: "Original Breaker",
  }).state;
  const cbId = state.document.extensions.circuitBreakers[0].id;
  const fp1 = computeNumericalFingerprint(state.document);

  // Visual label change keeps numerical fingerprint identical
  const relabeled = applyRegionLabCommand(state, {
    type: "UPDATE_CIRCUIT_BREAKER",
    id: cbId,
    patch: { label: "Renamed Visual Label" },
  }).state;
  assert.equal(computeNumericalFingerprint(relabeled.document), fp1);

  // Numerical threshold change alters numerical fingerprint
  const changed = applyRegionLabCommand(relabeled, {
    type: "UPDATE_CIRCUIT_BREAKER",
    id: cbId,
    patch: { failureRateThreshold: 0.75 },
  }).state;
  assert.notEqual(computeNumericalFingerprint(changed.document), fp1);

  // Select edge and SSR render canvas + properties panel
  const selected = applyRegionLabCommand(changed, {
    type: "SET_SELECTION",
    selection: { kind: "edge", id: edge.id },
  }).state;

  const canvasHtml = renderToStaticMarkup(
    React.createElement(RegionalCanvas, {
      state: selected,
      dispatch: () => {},
      onRequestDeleteNode: () => {},
    }),
  );
  assert.match(canvasHtml, /CB×1/);
  assert.equal((canvasHtml.match(/Unavailable until M3/g) ?? []).length, 2); // 2 placeholders (M3d-M3e; owner-approved M3c update)

  const panelHtml = renderToStaticMarkup(
    React.createElement(RegionPropertiesPanel, {
      state: selected,
      dispatch: () => {},
      pendingDeleteNodeId: null,
      onPendingDeleteNodeIdChange: () => {},
    }),
  );
  assert.match(panelHtml, /Circuit breakers \(M3b\)/);
  assert.match(panelHtml, /Counted failures \(CIRCUIT_OPEN excluded\)/);
  assert.match(panelHtml, /Remove breaker/);
});
