const test = require("node:test"),
  assert = require("node:assert/strict"),
  React = require("react"),
  { renderToStaticMarkup } = require("react-dom/server");
const starter = require("@/lib/region-lab-starter.json"),
  { defaultDns } = require("@/lib/region-lab/dns-contract"),
  {
    validateRegionLabScenario,
    computeNumericalFingerprint,
    M3_EXTENSION_PLACEHOLDERS,
  } = require("@/lib/region-lab/contract"),
  {
    createInitialEditorState,
    applyRegionLabCommand,
  } = require("@/lib/region-lab/editor-model"),
  { DnsControls } = require("@/components/region-lab/dns-controls");
function state() {
  return applyRegionLabCommand(
    createInitialEditorState(structuredClone(starter)),
    { type: "UPGRADE_TO_V2" },
  ).state;
}
test("M3e complete DNS policy is typed, valid when disabled, undoable and removable", () => {
  const s = state(),
    d = defaultDns(s.document.regions);
  const a = applyRegionLabCommand(s, { type: "SET_DNS", config: d });
  assert(a.outcome.ok);
  assert(validateRegionLabScenario(a.state.document).ok);
  const r = applyRegionLabCommand(a.state, { type: "SET_DNS", config: null });
  assert(r.outcome.ok);
  assert.deepEqual(
    applyRegionLabCommand(r.state, { type: "UNDO" }).state.document.extensions
      .dnsFailover,
    d,
  );
  assert.equal(
    applyRegionLabCommand(s, { type: "SET_DNS", config: { ...d, cohorts: [] } })
      .outcome.ok,
    false,
  );
  assert.equal(
    applyRegionLabCommand(createInitialEditorState(structuredClone(starter)), {
      type: "SET_DNS",
      config: d,
    }).outcome.ok,
    false,
  );
});
test("M3e schema rejects malformed inactive-region/share/TTL cohorts without losing invalid-schema coverage", () => {
  const s = state(),
    d = defaultDns(s.document.regions);
  for (const mutate of [
    (d) => (d.dnsAvailable = false),
    (d) => (d.cohorts[0].shareBps = 99),
    (d) => (d.cohorts[0].region = "invalid"),
    (d) => {
      d.cohorts[0].initialCacheState = "cold";
      d.cohorts[0].initialRemainingTtlMs = 1;
    },
    (d) => (d.cohorts[0].id = s.document.graph.nodes[0].id),
  ]) {
    const bad = structuredClone(d);
    mutate(bad);
    assert.equal(
      validateRegionLabScenario({
        ...s.document,
        extensions: { dnsFailover: bad },
      }).ok,
      false,
    );
  }
  assert.equal(M3_EXTENSION_PLACEHOLDERS.length, 0);
});
test("M3e controls show health, TTL, lookup and cohort properties with honest model boundaries", () => {
  const s = state(),
    html = renderToStaticMarkup(
      React.createElement(DnsControls, {
        scenario: s.document,
        onCommand: () => undefined,
      }),
    );
  for (const text of [
    "Health check interval",
    "Consecutive failed checks",
    "Consecutive healthy checks",
    "Authoritative answer TTL",
    "Lookup delay distribution",
    "Share (basis points)",
    "Initial cache",
    "Initial remaining TTL",
    "Resolver minimum TTL",
    "Resolver maximum TTL",
    "Allow application fallback clocks",
    "Apply DNS policy",
    "original request deadline",
  ])
    assert(html.includes(text), text);
});
test("M3e cohort order is canonical; DNS numerical settings change identity", () => {
  const s = state(),
    d = defaultDns(s.document.regions),
    a = applyRegionLabCommand(s, { type: "SET_DNS", config: d }).state.document,
    b = structuredClone(a);
  b.extensions.dnsFailover.cohorts.reverse();
  assert.equal(computeNumericalFingerprint(a), computeNumericalFingerprint(b));
  b.extensions.dnsFailover.answerTtlMs++;
  assert.notEqual(
    computeNumericalFingerprint(a),
    computeNumericalFingerprint(b),
  );
});
