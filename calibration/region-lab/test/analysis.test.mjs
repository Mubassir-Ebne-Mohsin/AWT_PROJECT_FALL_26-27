import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  FROZEN_RULES,
  summarizeRecords,
  percentile,
  compareCase,
  comparePhases,
  saturationBracket,
  compareSaturation,
  hashCanonical,
  hashProtocol,
  protocolPartition,
  validateLineage,
  evaluateHeldout,
} from "../lib/analysis.mjs";

// All inputs here are synthetic harness validation, never measurement acceptance.
const options = { warmupMs: 100, durationMs: 1000, deadlineMs: 100 };
const root = (
  id,
  scheduledMs = 100,
  sentMs = scheduledMs,
  completedMs = sentMs + 10,
  status = "success",
) => ({ id, scheduledMs, sentMs, completedMs, status });
function summary(records, timing = options) {
  return summarizeRecords(records, {
    allServiceRootsCaptured: true,
    ...timing,
    expectedRootIds: records.map((r) => r.id),
  });
}
function enough() {
  return summary(
    Array.from({ length: 1000 }, (_, i) => root(i, 100 + i * 0.5)),
  );
}
function predicted(s, patch) {
  return { ...s, ...patch };
}
function lineage() {
  const protocol = {
    familyCases: [
      {
        family: "single",
        fit: { id: "fit", rps: 20, seed: 11 },
        heldout: [{ id: "held", rps: 40 }],
      },
    ],
    repetitions: [101, 202, 303],
    rules: { ...FROZEN_RULES },
  };
  const currentSourceManifest = {
    "lib/analysis.mjs": "a".repeat(64),
    "collector.mjs": "b".repeat(64),
  };
  const protocolHash = hashProtocol(protocol),
    sourceManifestHash = hashCanonical(currentSourceManifest);
  const manifest = {
    protocolHash,
    sourceManifest: { ...currentSourceManifest },
    fittingCaseIds: ["fit"],
    heldoutCaseIds: ["held"],
    frozenFitHash: "c".repeat(64),
  };
  const approval = {
    approved: true,
    protocolHash,
    sourceManifestHash,
    approvedBy: "synthetic test owner",
    approvedAt: "2026-11-28T00:00:00Z",
  };
  return { protocol, currentSourceManifest, manifest, approval };
}
function evaluation() {
  const input = lineage(),
    s = enough();
  return {
    ...input,
    evidenceKind: "synthetic",
    cells: input.protocol.repetitions.map((repetition) => ({
      caseId: "held",
      repetition,
      protocolHash: input.manifest.protocolHash,
      sourceManifestHash: hashCanonical(input.currentSourceManifest),
      frozenFitHash: input.manifest.frozenFitHash,
      validity: { valid: true, reasons: [] },
      measured: s,
      predicted: s,
    })),
  };
}

test("nearest rank and strict sample policy; no interpolation", () => {
  assert.equal(percentile([3, 1, 2, 4], 0.5), 2);
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([1, 2], 0.95, 1000), null);
  assert.throws(() => percentile([NaN], 0.95));
  assert.throws(() => percentile([1], 0));
});

test("intersection throughput excludes warmup arrivals, drain, and exact end boundary", () => {
  const s = summary([
    root("warmup", 99, 100, 109),
    root("inside", 100, 100, 110),
    root("drain", 1099, 1099, 1109),
    root("boundary", 1090, 1090, 1100),
    root("after", 1100, 1100, 1110),
  ]);
  assert.equal(s.offered, 3);
  assert.equal(s.successful, 3);
  assert.equal(s.arrivalCohortRps, 3);
  assert.equal(s.completionWindowRps, 1);
  assert.equal(s.measuredCohortCompletionWindowRps, 1);
  assert.equal(s.allServiceCompletionWindowRps, 2);
  assert.equal(s.p50Ms, 10);
  assert.equal(s.p95Ms, null);
  assert.equal(s.p99Ms, null);
});

test("root accounting retains every failure, unsent timeout and unresolved root", () => {
  const s = summary([
    root("ok"),
    root("late-success", 100, 110, 201),
    root("timeout", 100, 100, null, "timeout"),
    root("unsent-timeout", 100, null, null, "timeout"),
    root("unsent", 100, null, null, "not_sent"),
    root("unresolved", 100, 100, null, "unresolved"),
    root("reject", 100, 100, 110, "rejected"),
    root("network", 100, 100, 110, "error"),
  ]);
  assert.equal(s.offered, 8);
  assert.equal(s.successful, 1);
  assert.equal(s.failed, 6);
  assert.equal(s.unresolved, 1);
  assert.equal(s.attempts, 6);
  assert.equal(s.timeoutCount, 3);
  assert.equal(s.notSentCount, 1);
  assert.equal(s.errorRatio, 6 / 8);
  assert.equal(s.p50Ms, 10);
  assert.equal(compareCase(s, s).status, "inconclusive");
});

test("deadline and latency use schedule, including scheduler lateness", () => {
  const s = summary([
    root("ok", 100, 190, 199),
    root("equality", 100, 190, 200),
    root("late", 100, 200, 201),
  ]);
  assert.equal(s.successful, 1); // equality is timeout, as in collector/engine
  assert.equal(s.timeoutCount, 2);
  assert.equal(s.p50Ms, 99);
  assert.equal(s.maxLatenessMs, 100);
  assert.equal(s.latenessP99Ms, 100);
});

test("p95/p99 sample floors are exact, lateness is independent of success", () => {
  const many = Array.from({ length: 10000 }, (_, i) => root(i, 100, 102, 110));
  assert.equal(summary(many.slice(0, 999)).p95Ms, null);
  assert.equal(summary(many.slice(0, 1000)).p95Ms, 10);
  assert.equal(summary(many.slice(0, 9999)).p99Ms, null);
  const s = summary(many);
  assert.equal(s.p99Ms, 10);
  assert.equal(s.latenessP99Ms, 2);
});

test("empty cohorts retain null errors and percentiles and cannot pass", () => {
  const s = summary([]);
  assert.equal(s.p50Ms, null);
  assert.equal(s.p95Ms, null);
  assert.equal(s.p99Ms, null);
  assert.equal(s.errorRatio, null);
  assert.equal(s.completionWindowRps, 0);
  assert.equal(compareCase(s, s).status, "inconclusive");
});

test("duplicate, missing and unexpected roots are rejected against explicit manifest", () => {
  assert.throws(() => summary([root(1), root(1)]), /duplicate/);
  assert.throws(
    () => summarizeRecords([root(1)], { ...options, expectedRootIds: [1, 2] }),
    /manifest mismatch/,
  );
  assert.throws(
    () =>
      summarizeRecords([root(1), root(2)], {
        ...options,
        expectedRootIds: [1],
      }),
    /manifest mismatch/,
  );
  assert.throws(
    () => summarizeRecords([], { ...options, expectedRootIds: [1, 1] }),
    /invalid root manifest/,
  );
  const s = summarizeRecords([root(1)], options);
  assert.equal(s.validation.rootManifestVerified, false);
  assert.equal(compareCase(s, s).status, "inconclusive");
});

test("malformed timestamps/statuses never disappear by filtering outside cohort", () => {
  for (const patch of [
    { scheduledMs: NaN },
    { scheduledMs: -1 },
    { sentMs: Infinity },
    { completedMs: -1 },
    { sentMs: 99 },
    { completedMs: 99 },
    { sentMs: null },
    { completedMs: null },
    { sentMs: undefined },
    { status: "invented" },
    { id: "" },
    { status: "not_sent" },
    { status: "unresolved" },
  ])
    assert.throws(() => summary([{ ...root(1), ...patch }]));
  assert.throws(() => summary([root("outside", 0, -1, 1)]));
  for (const patch of [
    { warmupMs: NaN },
    { durationMs: 0 },
    { deadlineMs: -1 },
    { durationMs: Infinity },
  ])
    assert.throws(() => summary([], { ...options, ...patch }));
});

test("compare uses completion intersection, never drained cohort throughput", () => {
  const s = enough();
  assert.equal(compareCase(s, s).status, "pass");
  const broken = predicted(s, {
    completionWindowRps: 800,
    measuredCohortCompletionWindowRps: 800,
  });
  assert.equal(compareCase(s, broken).status, "fail");
  assert.equal(broken.arrivalCohortRps, s.arrivalCohortRps);
});

test("inclusive unrounded measured-relative throughput thresholds and zero reference", () => {
  const s = enough();
  const at = predicted(s, {
    completionWindowRps: 900,
    measuredCohortCompletionWindowRps: 900,
  });
  assert.equal(compareCase(s, at).status, "pass");
  assert.equal(
    compareCase(
      s,
      predicted(at, {
        completionWindowRps: 899.999999,
        measuredCohortCompletionWindowRps: 899.999999,
      }),
    ).status,
    "fail",
  );
  const zero = predicted(s, {
    completionWindowRps: 0,
    measuredCohortCompletionWindowRps: 0,
  });
  assert.equal(compareCase(zero, zero).status, "pass");
  assert.equal(
    compareCase(
      zero,
      predicted(zero, {
        completionWindowRps: 0.000001,
        measuredCohortCompletionWindowRps: 0.000001,
      }),
    ).status,
    "fail",
  );
});

test("latency floors and relative tolerances, p99 descriptive only", () => {
  const s = enough();
  assert.equal(
    compareCase(s, predicted(s, { p50Ms: 11.5, p95Ms: 12, p99Ms: null }))
      .status,
    "pass",
  );
  assert.equal(
    compareCase(s, predicted(s, { p50Ms: 11.500001 })).status,
    "fail",
  );
  assert.equal(
    compareCase(s, predicted(s, { p95Ms: 12.000001 })).status,
    "fail",
  );
  const fast = predicted(s, { p50Ms: 0, p95Ms: 0 });
  assert.equal(
    compareCase(fast, predicted(fast, { p50Ms: 1, p95Ms: 2 })).status,
    "pass",
  );
  assert.equal(
    compareCase(fast, predicted(fast, { p50Ms: 1.000001 })).status,
    "fail",
  );
});

test("absolute ratio floor is 0.01 not one percent of measured; relative uses measured", () => {
  const base = enough();
  const s = predicted(base, {
    offered: 1100,
    failed: 100,
    errorRatio: 100 / 1100,
  });
  const p = predicted(base, {
    offered: 1120,
    failed: 120,
    errorRatio: 120 / 1120,
  });
  assert.equal(compareCase(s, p).status, "pass");
  const p2 = predicted(base, {
    offered: 1130,
    failed: 130,
    errorRatio: 130 / 1130,
  });
  assert.equal(compareCase(s, p2).status, "fail");
  const small = predicted(base, {
    offered: 1010,
    failed: 10,
    errorRatio: 10 / 1010,
  });
  assert.equal(compareCase(base, small).status, "pass");
  const tooMany = predicted(base, {
    offered: 1011,
    failed: 11,
    errorRatio: 11 / 1011,
  });
  assert.equal(compareCase(base, tooMany).status, "fail");
});

test("unknown, malformed, forged tails/accounting and altered rules cannot pass", () => {
  const s = enough();
  assert.equal(
    compareCase(s, predicted(s, { p95Ms: null })).status,
    "inconclusive",
  );
  for (const patch of [
    { p95Ms: Infinity },
    { p50Ms: -1 },
    { errorRatio: NaN },
    { successful: 999 },
    { offered: 0 },
    { latencySampleCount: 999 },
    { p99Ms: 10 },
    { measuredCohortCompletionWindowRps: 999 },
  ])
    assert.equal(compareCase(s, predicted(s, patch)).status, "fail");
  assert.equal(compareCase(s, null).status, "fail");
  assert.equal(
    compareCase(s, s, { ...FROZEN_RULES, throughputRelative: 0.11 }).status,
    "fail",
  );
});

test("each phase uses declared duration rather than observed duration", () => {
  const m = [
    { id: "detect", declaredDurationMs: 2000, durationMs: 5000 },
    { id: "switch", declaredDurationMs: 0, durationMs: 0 },
  ];
  assert.equal(
    comparePhases(m, [
      { ...m[0], durationMs: 5100 },
      { ...m[1], durationMs: 50 },
    ]).status,
    "pass",
  );
  assert.equal(
    comparePhases(m, [{ ...m[0], durationMs: 5100.001 }, m[1]]).status,
    "fail",
  );
  assert.equal(comparePhases(m, [m[0]]).status, "inconclusive");
  assert.equal(comparePhases(m, [m[0], m[0]]).status, "fail");
  assert.equal(
    comparePhases(m, [{ ...m[0], declaredDurationMs: 3000 }, m[1]]).status,
    "fail",
  );
});

test("saturation interval extremes distinguish coarse, tight and separated brackets", () => {
  const coarse = { lowerRps: 0.9, upperRps: 1.1 },
    tight = { lowerRps: 0.9, upperRps: 1 };
  assert.equal(compareSaturation(coarse, coarse).status, "inconclusive");
  assert.equal(compareSaturation(tight, tight).status, "pass");
  assert.equal(
    compareSaturation(tight, { lowerRps: 1.3, upperRps: 1.4 }).status,
    "fail",
  );
  assert.equal(compareSaturation(tight, null).status, "inconclusive");
  assert.equal(
    compareSaturation(tight, { lowerRps: 1 }).status,
    "inconclusive",
  );
  assert.equal(
    compareSaturation(tight, { lowerRps: 2, upperRps: 1 }).status,
    "inconclusive",
  );
});

test("first strictly >1% rung; registered adjacency and whole valid ladder mandatory", () => {
  const registered = [70, 80, 90, 100, 110, 120];
  const rungs = registered.map((offeredRps, i) => ({
    offeredRps,
    errorRatio: i < 3 ? 0.01 : 0.02,
    valid: true,
  }));
  assert.deepEqual(saturationBracket(rungs, registered), {
    lowerRps: 90,
    upperRps: 100,
  });
  assert.equal(saturationBracket(rungs), null);
  assert.equal(saturationBracket(rungs.slice(1), registered), null);
  assert.equal(
    saturationBracket(
      [...rungs.slice(0, 5), { ...rungs[5], valid: false }],
      registered,
    ),
    null,
  );
  assert.equal(
    saturationBracket([rungs[1], rungs[0], ...rungs.slice(2)], registered),
    null,
  );
  assert.equal(
    saturationBracket(
      rungs.map((r) => ({ ...r, errorRatio: 0.01 })),
      registered,
    ),
    null,
  );
  assert.equal(
    saturationBracket(
      rungs.map((r) => ({ ...r, errorRatio: 0.02 })),
      registered,
    ),
    null,
  );
});

test("canonical and exact UTF-8 protocol hashes bind plan content without filesystem access", () => {
  assert.equal(hashCanonical({ b: 2, a: 1 }), hashCanonical({ a: 1, b: 2 }));
  assert.notEqual(hashCanonical({ a: 1 }), hashCanonical({ a: 2 }));
  for (const value of [NaN, undefined, { a: undefined }, new Date(), [1, , 2]])
    assert.throws(() => hashCanonical(value));
  const cycle = {};
  cycle.self = cycle;
  assert.throws(() => hashCanonical(cycle));
  const protocol = lineage().protocol,
    raw = JSON.stringify(protocol, null, 2) + "\r\n";
  assert.equal(
    hashProtocol(protocol, raw),
    createHash("sha256").update(raw).digest("hex"),
  );
  assert.throws(() => hashProtocol(protocol, "{}"));
});

test("lineage accepts exact explicit manifests and reports missing approval inconclusive", () => {
  const input = lineage();
  assert.equal(validateLineage(input).status, "pass");
  assert.equal(
    validateLineage({ ...input, approval: null }).status,
    "inconclusive",
  );
  assert.equal(
    validateLineage({
      ...input,
      approval: { ...input.approval, approved: false },
    }).status,
    "inconclusive",
  );
});

test("lineage rejects altered plan, source, partitions, fit and stale approval", () => {
  const mutations = [
    (x) => {
      x.protocol.repetitions.push(404);
    },
    (x) => {
      x.currentSourceManifest["collector.mjs"] = "d".repeat(64);
    },
    (x) => {
      x.manifest.heldoutCaseIds = ["wrong"];
    },
    (x) => {
      x.manifest.fittingCaseIds.push("fit");
    },
    (x) => {
      x.manifest.frozenFitHash = null;
    },
    (x) => {
      x.approval.protocolHash = "e".repeat(64);
    },
    (x) => {
      x.approval.sourceManifestHash = "e".repeat(64);
    },
    (x) => {
      x.approval.approvedAt = "invalid";
    },
    (x) => {
      x.currentSourceManifest = {};
    },
    (x) => {
      x.manifest.sourceManifest = {};
    },
  ];
  for (const mutate of mutations) {
    const input = lineage();
    mutate(input);
    assert.equal(validateLineage(input).status, "fail");
  }
});

test("fitting-heldout duplicate ids, matching rates and seed leakage rejected", () => {
  for (const mutate of [
    (x) => {
      x.familyCases[0].heldout[0].id = "fit";
    },
    (x) => {
      x.familyCases[0].heldout.push({ ...x.familyCases[0].heldout[0] });
    },
    (x) => {
      x.familyCases[0].heldout[0].rps = 20;
    },
    (x) => {
      x.repetitions.push(11);
    },
    (x) => {
      x.repetitions.push(101);
    },
    (x) => {
      x.rules.p95Samples = 1;
    },
  ]) {
    const p = lineage().protocol;
    mutate(p);
    assert.throws(() => protocolPartition(p));
  }
});

test("synthetic repeated cells never produce measurement acceptance", () => {
  const input = evaluation(),
    r = evaluateHeldout(input);
  assert.equal(r.comparisons.length, 3);
  assert.equal(
    r.comparisons.every((c) => c.status === "pass"),
    true,
  );
  assert.equal(r.status, "inconclusive");
  assert.equal(r.acceptance, false);
});

test("one failed repetition cannot hide in a passing mean; all faults retained", () => {
  const input = evaluation();
  input.cells[0].predicted = predicted(input.cells[0].predicted, { p95Ms: 13 });
  input.cells[1].predicted = predicted(input.cells[1].predicted, { p95Ms: 7 });
  const r = evaluateHeldout(input);
  assert.equal(r.status, "fail");
  assert.equal(r.comparisons.filter((c) => c.status === "fail").length, 2);
  assert.equal(r.acceptance, false);
});

test("missing, duplicate, unknown/fitting and misbound repeated cells are never accepted", () => {
  const missing = evaluation();
  missing.cells.pop();
  assert.equal(evaluateHeldout(missing).status, "inconclusive");
  for (const mutate of [
    (x) => {
      x.cells.push(x.cells[0]);
    },
    (x) => {
      x.cells[0].caseId = "fit";
    },
    (x) => {
      x.cells[0].repetition = 999;
    },
    (x) => {
      x.cells[0].protocolHash = "f".repeat(64);
    },
    (x) => {
      x.cells[0].sourceManifestHash = "f".repeat(64);
    },
    (x) => {
      x.cells[0].frozenFitHash = "f".repeat(64);
    },
  ]) {
    const input = evaluation();
    mutate(input);
    assert.equal(evaluateHeldout(input).status, "fail");
  }
});
import { readFile } from "node:fs/promises";
import { phaseDurations, registeredSaturationRps } from "../lib/analysis.mjs";

test("registered saturation reference uses the same absolute nominal ladder", () => {
  assert.deepEqual(
    registeredSaturationRps(
      { replicas: 2, slots: 3, workMs: 10 },
      [0.7, 0.8, 0.9, 1, 1.1, 1.2],
    ),
    [420, 480, 540, 600, 660, 720],
  );
  assert.throws(() =>
    registeredSaturationRps({ replicas: 0, slots: 1, workMs: 10 }, [0.9, 1]),
  );
  const rungs = [70, 80, 90, 100].map((offeredRps, i) => ({
    offeredRps,
    errorRatio: i === 2 ? 0.02 : 0,
    valid: true,
  }));
  assert.equal(saturationBracket(rungs, [70, 80, 90, 100]), null); // return below threshold after crossing
});

const criteria = [
  "primary failure",
  "observed failure",
  "switch complete",
  "recovery",
  "observed recovery",
  "failback complete",
];
function phaseEvidence() {
  const times = [20000, 20500, 20750, 23000, 23500, 23750];
  const kinds = [
    "physical-health",
    "health-probe",
    "dispatch-change",
    "physical-health",
    "health-probe",
    "dispatch-change",
  ];
  return {
    clock: {
      id: "fixture-clock",
      beginSentMs: 0,
      beginAckMs: 1,
      fixtureAnchorMs: 100,
    },
    events: criteria.map((name, i) => ({
      name,
      timeMs: times[i],
      clockId: "fixture-clock",
      evidence: kinds[i],
    })),
  };
}
const phaseOptions = {
  criteria,
  declaredDurationsMs: [500, 250, 2250, 500, 250],
  requirePhysicalEvidence: true,
};

test("physical phase evidence requires same clock, actual probes and dispatched-entry changes", () => {
  const valid = phaseDurations(phaseEvidence(), phaseOptions);
  assert.equal(valid.status, "pass");
  assert.deepEqual(
    valid.phases.map((p) => p.durationMs),
    [500, 250, 2250, 500, 250],
  );
  for (const mutate of [
    (x) => {
      x.events.pop();
    },
    (x) => {
      x.events[1] = x.events[0];
    },
    (x) => {
      x.events[1].timeMs = 19000;
    },
    (x) => {
      x.events[1].evidence = "scripted-timer";
    },
    (x) => {
      x.events[2].evidence = "scripted-timer";
    },
    (x) => {
      x.events[1].clockId = "wall-clock";
    },
    (x) => {
      x.clock.beginAckMs = 11;
    },
    (x) => {
      x.events[1].timeMs = Infinity;
    },
  ]) {
    const e = phaseEvidence();
    mutate(e);
    assert.equal(phaseDurations(e, phaseOptions).status, "inconclusive");
  }
});

function rebind(input) {
  input.manifest.protocolHash = hashProtocol(input.protocol);
  input.approval.protocolHash = input.manifest.protocolHash;
  for (const cell of input.cells)
    cell.protocolHash = input.manifest.protocolHash;
}

test("required saturation gates derive brackets from every registered rung, not supplied endpoints", () => {
  const input = evaluation();
  input.protocol.saturation = {
    families: ["single"],
    relativeLoads: [0.7, 0.8, 0.9, 1, 1.1, 1.2],
  };
  input.protocol.familyCases[0].fixture = { replicas: 1, slots: 1, workMs: 10 };
  rebind(input);
  const registered = registeredSaturationRps(
    input.protocol.familyCases[0].fixture,
    input.protocol.saturation.relativeLoads,
  );
  const rungs = registered.map((offeredRps, i) => ({
    offeredRps,
    errorRatio: i < 3 ? 0 : 0.02,
    valid: true,
  }));
  for (const c of input.cells) {
    c.measured = { ...c.measured, saturationRungs: rungs };
    c.predicted = { ...c.predicted, saturationRungs: rungs };
  }
  let r = evaluateHeldout(input);
  assert.equal(
    r.checks
      .filter((c) => c.name.endsWith(":saturation"))
      .every((c) => c.status === "pass"),
    true,
  );
  input.cells[0].predicted = {
    ...input.cells[0].predicted,
    saturationRungs: rungs.slice(1),
    saturation: { lowerRps: 90, upperRps: 100 },
  };
  r = evaluateHeldout(input);
  assert.equal(
    r.checks.some(
      (c) => c.name.endsWith(":saturation") && c.status === "inconclusive",
    ),
    true,
  );
  assert.equal(r.acceptance, false);
});

test("required phase gate cannot pass copied timer labels without physical event evidence", () => {
  const input = evaluation();
  input.protocol.familyCases[0].family = "failover";
  input.protocol.familyCases[0].fixture = {
    detectionMs: 500,
    switchMs: 250,
    outageDurationMs: 3000,
    failbackMs: 250,
  };
  input.protocol.outage = { family: "failover", criteria };
  rebind(input);
  for (const c of input.cells) {
    c.measured = { ...c.measured, phaseEvidence: phaseEvidence() };
    c.predicted = { ...c.predicted, phaseEvidence: phaseEvidence() };
  }
  assert.equal(
    evaluateHeldout(input)
      .checks.filter((c) => c.name.endsWith(":phases"))
      .every((c) => c.status === "pass"),
    true,
  );
  input.cells[0].measured.phaseEvidence.events[1].evidence = "scripted-timer";
  const r = evaluateHeldout(input);
  assert.equal(r.status, "inconclusive");
  assert.equal(
    r.checks.some(
      (c) =>
        c.name.endsWith(":measuredPhaseEvidence") &&
        c.status === "inconclusive",
    ),
    true,
  );
});

test("frozen timing mismatch is rejected without running measurements", () => {
  const input = evaluation();
  input.protocol.timing = { ...options };
  rebind(input);
  input.cells[0].predicted = {
    ...input.cells[0].predicted,
    timing: { ...options, durationMs: 2000 },
  };
  assert.equal(evaluateHeldout(input).status, "fail");
});

test("in-memory deliberate faults are detected; no source mutation or other-file writes", async () => {
  const source = await readFile(
    new URL("../lib/analysis.mjs", import.meta.url),
    "utf8",
  );
  const mutants = [
    [
      /completionWindowRps:\s*rate\(\s*successes\.filter\(\(r\) => inside\(r\.completedMs\)\)\.length,?\s*\)/,
      "completionWindowRps: rate(successes.length)",
      (m) =>
        m.summarizeRecords([root("drain", 1099, 1099, 1109)], {
          ...options,
          expectedRootIds: ["drain"],
        }).completionWindowRps !== 0,
    ],
    [
      "r.completedMs - r.scheduledMs < deadlineMs",
      "r.completedMs - r.sentMs < deadlineMs",
      (m) =>
        m.summarizeRecords([root("late", 100, 200, 201)], {
          ...options,
          expectedRootIds: ["late"],
        }).successful !== 0,
    ],
  ];
  for (const [before, after, detected] of mutants) {
    assert.ok(
      before instanceof RegExp ? before.test(source) : source.includes(before),
    );
    const module = await import(
      `data:text/javascript;base64,${Buffer.from(source.replace(before, after)).toString("base64")}`
    );
    assert.equal(detected(module), true);
  }
});

test("additional healthy fallback fitting cases are required and disjoint in frozen manifest", () => {
  const input = lineage();
  input.protocol.additionalFittingCases = [
    {
      id: "fallback-fit",
      family: "single",
      rps: 20,
      seed: 12,
      forceEntry: "fallback",
      outageDurationMs: 0,
    },
  ];
  input.manifest.protocolHash = hashProtocol(input.protocol);
  input.approval.protocolHash = input.manifest.protocolHash;
  assert.deepEqual(protocolPartition(input.protocol).fittingCaseIds, [
    "fit",
    "fallback-fit",
  ]);
  assert.equal(validateLineage(input).status, "fail"); // omitting fallback from frozen manifest
  input.manifest.fittingCaseIds.push("fallback-fit");
  assert.equal(validateLineage(input).status, "pass");
  input.protocol.additionalFittingCases[0].id = "held";
  assert.throws(() => protocolPartition(input.protocol), /overlapping/);
  input.protocol.additionalFittingCases[0].id = "fallback-fit";
  input.protocol.additionalFittingCases[0].seed = 101;
  assert.throws(() => protocolPartition(input.protocol), /overlap/);
});

test("scheduler lateness p99 has min1 independently of successful latency p99", () => {
  const s = summary([root("one", 100, 107, 110)]);
  assert.equal(s.latenessP99Ms, 7);
  assert.equal(s.p99Ms, null);
  assert.equal(s.p95Ms, null);
  const unsent = summary([root("unsent", 100, null, null, "not_sent")]);
  assert.equal(unsent.latenessP99Ms, null);
  assert.equal(
    summarizeRecords([root("one")], options).allServiceCompletionWindowRps,
    null,
  );
  assert.throws(() => percentile([1, , 2], 0.99));
});

test("invalid raw attempts are inconclusive and skip numeric, timing, phase and saturation scoring", () => {
  const input = evaluation();
  input.protocol.timing = { ...options };
  input.protocol.saturation = { families: ["single"], relativeLoads: [0.9, 1] };
  input.protocol.outage = { family: "single", criteria };
  rebind(input);
  const cell = input.cells[0];
  cell.validity = {
    valid: false,
    reasons: ["preflight memory gate", "collector send lateness"],
  };
  // The invalid attempt must not even inspect its unusable summaries.
  Object.defineProperty(cell, "measured", {
    get() {
      throw new Error("invalid raw was scored");
    },
  });
  Object.defineProperty(cell, "predicted", {
    get() {
      throw new Error("invalid raw was scored");
    },
  });
  // Keep the other cells invalid too, so unavailable phase/ladder metadata cannot cause a fail.
  for (const other of input.cells.slice(1))
    other.validity = { valid: false, reasons: ["invalid fixture trace"] };
  const r = evaluateHeldout(input);
  assert.equal(r.status, "inconclusive");
  assert.equal(r.acceptance, false);
  assert.equal(r.comparisons.length, 3);
  assert.equal(
    r.comparisons.every(
      (c) => c.scored === false && c.status === "inconclusive",
    ),
    true,
  );
  assert.deepEqual(r.comparisons[0].checks[0].reasons, [
    "preflight memory gate",
    "collector send lateness",
  ]);
});

test("missing/malformed validity never defaults to passing or scores numerical deviations", () => {
  for (const validity of [
    undefined,
    null,
    {},
    { valid: "true" },
    { valid: false, reasons: [] },
    { valid: true, reasons: "bad shape" },
    { valid: true, reasons: [42] },
    { valid: true, reasons: ["conflicting invalid reason"] },
  ]) {
    const input = evaluation();
    input.cells[0].validity = validity;
    input.cells[0].predicted = null;
    const r = evaluateHeldout(input);
    assert.equal(r.status, "inconclusive");
    assert.equal(r.comparisons[0].status, "inconclusive");
    assert.equal(r.comparisons[0].scored, false);
    assert.equal(
      r.comparisons
        .slice(1)
        .every((c) => c.scored === true && c.status === "pass"),
      true,
    );
    assert.equal(r.acceptance, false);
  }
});

test("invalid raw deviations are skipped while another valid failed cell dominates aggregate", () => {
  const input = evaluation();
  input.cells[0].validity = { valid: false, reasons: ["raw collector gate"] };
  input.cells[0].predicted = predicted(input.cells[0].predicted, {
    p95Ms: 1000,
  });
  input.cells[1].predicted = predicted(input.cells[1].predicted, { p95Ms: 13 });
  const r = evaluateHeldout(input);
  assert.equal(r.status, "fail");
  assert.deepEqual(
    r.comparisons.map((c) => c.status),
    ["inconclusive", "fail", "pass"],
  );
  assert.deepEqual(
    r.comparisons.map((c) => c.scored),
    [false, true, true],
  );
  assert.equal(r.acceptance, false);
});

test("invalid raw guard preserves lineage and identity checks and cannot hide duplicate attempts", () => {
  for (const mutate of [
    (x) => {
      x.cells[0].protocolHash = "f".repeat(64);
    },
    (x) => {
      x.cells[0].sourceManifestHash = "f".repeat(64);
    },
    (x) => {
      x.cells[0].frozenFitHash = "f".repeat(64);
    },
    (x) => {
      x.cells[0].caseId = "fit";
    },
    (x) => {
      x.cells[0].repetition = 999;
    },
    (x) => {
      x.cells.push({ ...x.cells[0], validity: { valid: true, reasons: [] } });
    },
  ]) {
    const input = evaluation();
    input.cells[0].validity = { valid: false, reasons: ["preflight"] };
    input.cells[0].predicted = null;
    mutate(input);
    assert.equal(evaluateHeldout(input).status, "fail");
  }
});
