const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const starter = require("../src/lib/region-lab-starter.json");
const {
  computeNumericalFingerprint,
  M3_EXTENSION_PLACEHOLDERS,
  M3C_RETRY_LIMITS,
  validateRegionLabScenario,
} = require("../src/lib/region-lab/contract.ts");
const {
  applyRegionLabCommand,
  createInitialEditorState,
} = require("../src/lib/region-lab/editor-model.ts");
const { RegionalCanvas } = require("../src/components/region-lab/regional-canvas.tsx");

function clone(v) {
  return structuredClone(v);
}

function makeUpgradedV2State() {
  const s0 = createInitialEditorState(clone(starter));
  const up = applyRegionLabCommand(s0, { type: "UPGRADE_TO_V2" });
  assert.equal(up.outcome.ok, true);
  return up.state;
}

function makeBudget(overrides = {}) {
  return {
    id: "rb_global",
    label: "Global retry budget",
    enabled: true,
    scope: { kind: "global" },
    maxRetryRatio: 0.2,
    burstAllowance: 20,
    initialTokens: 20,
    minRetriesPerSecond: 1,
    jitterStrategy: "full",
    ...overrides,
  };
}

test("M3c-01: V1 rejects ADD_RETRY_BUDGET; V2 adds, updates, removes, and undoes/redoes shared retry budgets", () => {
  const v1 = createInitialEditorState(clone(starter));
  const blocked = applyRegionLabCommand(v1, { type: "ADD_RETRY_BUDGET" });
  assert.equal(blocked.outcome.ok, false);
  assert.equal(blocked.outcome.code, "V1_EXTENSIONS_FORBIDDEN");

  let state = makeUpgradedV2State();
  // Auto-picks global first
  let res = applyRegionLabCommand(state, { type: "ADD_RETRY_BUDGET" });
  assert.equal(res.outcome.ok, true);
  state = res.state;
  assert.equal(state.document.extensions.retryBudgets.length, 1);
  assert.deepEqual(state.document.extensions.retryBudgets[0].scope, { kind: "global" });

  // Second call auto-picks first active region
  res = applyRegionLabCommand(state, { type: "ADD_RETRY_BUDGET" });
  assert.equal(res.outcome.ok, true);
  state = res.state;
  assert.equal(state.document.extensions.retryBudgets.length, 2);
  assert.equal(state.document.extensions.retryBudgets[1].scope.kind, "region");

  // Update budget parameters
  const firstId = state.document.extensions.retryBudgets[0].id;
  res = applyRegionLabCommand(state, {
    type: "UPDATE_RETRY_BUDGET",
    id: firstId,
    patch: {
      label: "Custom global cap",
      maxRetryRatio: 0.15,
      burstAllowance: 12,
      initialTokens: 8,
      minRetriesPerSecond: 2.5,
      jitterStrategy: "equal",
      enabled: false,
    },
  });
  assert.equal(res.outcome.ok, true);
  state = res.state;
  const updated = state.document.extensions.retryBudgets[0];
  assert.equal(updated.label, "Custom global cap");
  assert.equal(updated.maxRetryRatio, 0.15);
  assert.equal(updated.burstAllowance, 12);
  assert.equal(updated.initialTokens, 8);
  assert.equal(updated.minRetriesPerSecond, 2.5);
  assert.equal(updated.jitterStrategy, "equal");
  assert.equal(updated.enabled, false);
  assert.equal(validateRegionLabScenario(state.document).ok, true);

  // Reject initialTokens > burstAllowance
  const badInit = applyRegionLabCommand(state, {
    type: "UPDATE_RETRY_BUDGET",
    id: firstId,
    patch: { initialTokens: 13 },
  });
  assert.equal(badInit.outcome.ok, false);
  assert.equal(badInit.outcome.code, "RETRY_INITIAL_EXCEEDS_BURST");

  // Remove both budgets prunes empty extensions cleanly
  state = applyRegionLabCommand(state, { type: "REMOVE_RETRY_BUDGET", id: firstId }).state;
  const secondId = state.document.extensions.retryBudgets[0].id;
  state = applyRegionLabCommand(state, { type: "REMOVE_RETRY_BUDGET", id: secondId }).state;
  assert.equal(state.document.extensions, undefined);

  // Undo restores second budget; redo removes it again
  state = applyRegionLabCommand(state, { type: "UNDO" }).state;
  assert.equal(state.document.extensions.retryBudgets.length, 1);
  state = applyRegionLabCommand(state, { type: "REDO" }).state;
  assert.equal(state.document.extensions, undefined);
});

test("M3c-02: strict validation catches all RETRY_* errors (even when enabled: false), DUPLICATE_GLOBAL_ID, and preserves M3d-M3e blocks", () => {
  const base = makeUpgradedV2State().document;
  const opId = base.workload.operations[0].id;

  // Duplicate scope (even disabled)
  const dupScope = {
    ...clone(base),
    extensions: {
      retryBudgets: [
        makeBudget({ id: "rb_1", enabled: false, scope: { kind: "global" } }),
        makeBudget({ id: "rb_2", enabled: false, scope: { kind: "global" } }),
      ],
    },
  };
  const dupRes = validateRegionLabScenario(dupScope);
  assert.equal(dupRes.ok, false);
  assert.ok(dupRes.errors.some((e) => e.code === "RETRY_DUPLICATE_SCOPE"));

  // Inactive region (even disabled)
  const badRegion = {
    ...clone(base),
    extensions: {
      retryBudgets: [
        makeBudget({ id: "rb_ap", enabled: false, scope: { kind: "region", region: "ap-south" } }),
      ],
    },
  };
  assert.ok(validateRegionLabScenario(badRegion).errors.some((e) => e.code === "RETRY_INACTIVE_REGION"));

  // Unknown operation (even disabled)
  const badOp = {
    ...clone(base),
    extensions: {
      retryBudgets: [
        makeBudget({ id: "rb_badop", enabled: false, scope: { kind: "operation", operationId: "ghost_op" } }),
      ],
    },
  };
  assert.ok(validateRegionLabScenario(badOp).errors.some((e) => e.code === "RETRY_UNKNOWN_OPERATION"));

  // Initial tokens exceed burst (even disabled)
  const badInit = {
    ...clone(base),
    extensions: {
      retryBudgets: [
        makeBudget({ id: "rb_init", enabled: false, burstAllowance: 5, initialTokens: 6 }),
      ],
    },
  };
  assert.ok(validateRegionLabScenario(badInit).errors.some((e) => e.code === "RETRY_INITIAL_EXCEEDS_BURST"));

  // Max count exceeded (> 8)
  const tooMany = {
    ...clone(base),
    extensions: {
      retryBudgets: Array.from({ length: M3C_RETRY_LIMITS.maxBudgets + 1 }, (_, i) =>
        makeBudget({ id: `rb_${i}`, scope: { kind: "operation", operationId: opId } }),
      ),
    },
  };
  assert.ok(validateRegionLabScenario(tooMany).errors.some((e) => e.code === "RETRY_MAX_COUNT_EXCEEDED"));

  // Duplicate global ID with node
  const dupId = {
    ...clone(base),
    extensions: {
      retryBudgets: [makeBudget({ id: base.graph.nodes[0].id })],
    },
  };
  assert.ok(validateRegionLabScenario(dupId).errors.some((e) => e.code === "DUPLICATE_GLOBAL_ID"));

  // M3d & M3e remain explicitly blocked and exactly 2 disabled placeholders remain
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

test("M3c-03: visual retry-budget label edits preserve numerical fingerprint while parameter edits change it", () => {
  let state = makeUpgradedV2State();
  state = applyRegionLabCommand(state, { type: "ADD_RETRY_BUDGET", scope: { kind: "global" } }).state;
  const id = state.document.extensions.retryBudgets[0].id;
  const fp1 = computeNumericalFingerprint(state.document);

  const renamed = applyRegionLabCommand(state, {
    type: "UPDATE_RETRY_BUDGET",
    id,
    patch: { label: "Renamed visual label only" },
  }).state;
  assert.equal(computeNumericalFingerprint(renamed.document), fp1);

  const changedRatio = applyRegionLabCommand(renamed, {
    type: "UPDATE_RETRY_BUDGET",
    id,
    patch: { maxRetryRatio: 0.35 },
  }).state;
  assert.notEqual(computeNumericalFingerprint(changedRatio.document), fp1);
});

test("M3c-04: SSR RegionalCanvas renders M3a-M3c palette summary and exactly 2 disabled M3d-M3e placeholders", () => {
  let state = makeUpgradedV2State();
  state = applyRegionLabCommand(state, { type: "ADD_RETRY_BUDGET", scope: { kind: "global" } }).state;

  const canvasHtml = renderToStaticMarkup(
    React.createElement(RegionalCanvas, {
      state,
      dispatch: () => {},
      onRequestDeleteNode: () => {},
    }),
  );
  assert.match(canvasHtml, /M3a–M3c/);
  assert.match(canvasHtml, /Retry budgets \(1\/8\)/);
  assert.equal((canvasHtml.match(/Unavailable until M3/g) ?? []).length, 2); // 2 titles + 2 <small> labels for M3d-M3e
});
