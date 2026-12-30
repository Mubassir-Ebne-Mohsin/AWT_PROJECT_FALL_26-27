import { createHash } from "node:crypto";

// Pure, offline analysis. No file/env/network access; synthetic evidence is never acceptance.
export const FROZEN_RULES = Object.freeze({
  throughputRelative: 0.1,
  p50Relative: 0.15,
  p50AbsoluteMs: 1,
  p95Relative: 0.2,
  p95AbsoluteMs: 2,
  errorAbsoluteRatio: 0.01,
  errorRelative: 0.2,
  saturationRelative: 0.15,
  phaseAbsoluteMs: 50,
  phaseRelative: 0.05,
  p50Samples: 1,
  p95Samples: 1000,
  p99Samples: 10000,
});
const finite = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0;
const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const id = (x) =>
  (typeof x === "string" && x.trim().length > 0) ||
  (Number.isSafeInteger(x) && x >= 0);
const digest = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const requireThat = (condition, message) => {
  if (!condition) throw new TypeError(message);
};
const result = (checks, extra = {}) => ({
  status: checks.some((c) => c.status === "fail")
    ? "fail"
    : checks.some((c) => c.status === "inconclusive")
      ? "inconclusive"
      : "pass",
  checks,
  ...extra,
});
const check = (name, status, reason, extra = {}) => ({
  name,
  status,
  reason,
  ...extra,
});

/** Nearest rank; values must be finite/nonnegative. No interpolation or fabricated tails. */
export function percentile(values, quantile, minimum = 1) {
  requireThat(
    Array.isArray(values) &&
      Object.keys(values).length === values.length &&
      values.every(finite),
    "invalid percentile values",
  );
  requireThat(
    quantile > 0 &&
      quantile <= 1 &&
      Number.isSafeInteger(minimum) &&
      minimum >= 1,
    "invalid percentile policy",
  );
  if (values.length < minimum) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(quantile * sorted.length) - 1];
}

/**
 * summarizeRecords(records, {warmupMs,durationMs,deadlineMs,expectedRootIds?}).
 * expectedRootIds is the COMPLETE supplied schedule (including any warmup roots).
 * Without that independent manifest, completeness is unknown and comparisons are inconclusive.
 * Counts/latencies refer to measured arrivals; all-service completion rate is diagnostic only.
 * A success at/after its schedule-relative deadline is retained and classified as timeout.
 * Lateness p99 is a scheduler-quality statistic with min1, separate from latency tail floors.
 * allServiceRootsCaptured=true enables all-service diagnostic rate; otherwise it is unknown.
 */
export function summarizeRecords(records, options) {
  requireThat(object(options), "missing timing options");
  const { warmupMs, durationMs, deadlineMs, expectedRootIds } = options;
  requireThat(
    finite(warmupMs) &&
      finite(durationMs) &&
      durationMs > 0 &&
      finite(deadlineMs) &&
      deadlineMs > 0 &&
      Number.isFinite(warmupMs + durationMs),
    "invalid timing options",
  );
  requireThat(Array.isArray(records), "records must be an array");
  const seen = new Set();
  const statuses = new Set([
    "success",
    "timeout",
    "rejected",
    "error",
    "not_sent",
    "unresolved",
  ]);
  for (const r of records) {
    requireThat(
      object(r) && id(r.id) && !seen.has(r.id),
      "missing or duplicate root id",
    );
    seen.add(r.id);
    requireThat(
      statuses.has(r.status) && finite(r.scheduledMs),
      "invalid status or scheduled time",
    );
    requireThat(r.sentMs === null || finite(r.sentMs), "invalid sent time");
    requireThat(
      r.completedMs === null || finite(r.completedMs),
      "invalid completed time",
    );
    requireThat(
      r.sentMs === null || r.sentMs >= r.scheduledMs,
      "send precedes schedule",
    );
    requireThat(
      r.completedMs === null ||
        (r.sentMs !== null && r.completedMs >= r.sentMs),
      "completion precedes send",
    );
    requireThat(
      r.status !== "success" || (r.sentMs !== null && r.completedMs !== null),
      "success needs send/completion",
    );
    requireThat(
      r.status !== "not_sent" || (r.sentMs === null && r.completedMs === null),
      "not_sent has transport times",
    );
    requireThat(
      r.status !== "unresolved" || r.completedMs === null,
      "unresolved has completion",
    );
    requireThat(
      !["error", "rejected"].includes(r.status) ||
        (r.sentMs !== null && r.completedMs !== null),
      "terminal error needs send/completion",
    );
  }
  if (expectedRootIds !== undefined) {
    requireThat(
      Array.isArray(expectedRootIds) &&
        expectedRootIds.every(id) &&
        new Set(expectedRootIds).size === expectedRootIds.length,
      "invalid root manifest",
    );
    requireThat(
      expectedRootIds.length === seen.size &&
        expectedRootIds.every((x) => seen.has(x)),
      "root manifest mismatch: missing or unexpected roots",
    );
  }
  const end = warmupMs + durationMs;
  const inside = (t) => t >= warmupMs && t < end;
  const cohort = records.filter((r) => inside(r.scheduledMs));
  const successful = (r) =>
    r.status === "success" && r.completedMs - r.scheduledMs < deadlineMs;
  const successes = cohort.filter(successful);
  const latency = successes.map((r) => r.completedMs - r.scheduledMs);
  const lateness = cohort
    .filter((r) => r.sentMs !== null)
    .map((r) => r.sentMs - r.scheduledMs);
  const unresolved = cohort.filter((r) => r.status === "unresolved").length;
  const failed = cohort.length - successes.length - unresolved;
  const rate = (count) => count / (durationMs / 1000);
  requireThat(
    Number.isFinite(rate(records.length)),
    "timing produces nonfinite rate",
  );
  return {
    offered: cohort.length,
    successful: successes.length,
    failed,
    unresolved,
    attempts: lateness.length,
    arrivalCohortRps: rate(successes.length),
    completionWindowRps: rate(
      successes.filter((r) => inside(r.completedMs)).length,
    ),
    measuredCohortCompletionWindowRps: rate(
      successes.filter((r) => inside(r.completedMs)).length,
    ),
    allServiceCompletionWindowRps:
      options.allServiceRootsCaptured === true
        ? rate(
            records.filter((r) => successful(r) && inside(r.completedMs))
              .length,
          )
        : null,
    p50Ms: percentile(latency, 0.5),
    p95Ms: percentile(latency, 0.95, 1000),
    p99Ms: percentile(latency, 0.99, 10000),
    latencySampleCount: latency.length,
    errorRatio: cohort.length ? failed / cohort.length : null,
    timeoutCount: cohort.filter(
      (r) =>
        r.status === "timeout" || (r.status === "success" && !successful(r)),
    ).length,
    notSentCount: cohort.filter((r) => r.status === "not_sent").length,
    rejectedCount: cohort.filter((r) => r.status === "rejected").length,
    networkErrorCount: cohort.filter((r) => r.status === "error").length,
    latenessP99Ms: percentile(lateness, 0.99),
    maxLatenessMs: lateness.length
      ? lateness.reduce((maximum, value) => Math.max(maximum, value), 0)
      : null,
    timing: { warmupMs, durationMs, deadlineMs },
    validation: {
      valid: true,
      rootManifestVerified: expectedRootIds !== undefined,
      totalRoots: records.length,
    },
  };
}

function validRules(rules) {
  return (
    object(rules) &&
    Object.keys(rules).every((k) => Object.hasOwn(FROZEN_RULES, k)) &&
    Object.entries(FROZEN_RULES).every(([k, v]) => rules[k] === v)
  );
}
function metric(
  name,
  measured,
  predicted,
  absolute,
  relative,
  reference = measured,
) {
  if (
    measured === null ||
    predicted === null ||
    measured === undefined ||
    predicted === undefined
  )
    return check(name, "inconclusive", "missing or insufficient samples");
  if (!finite(measured) || !finite(predicted) || !finite(reference))
    return check(name, "fail", "malformed/nonfinite metric");
  const difference = Math.abs(predicted - measured);
  const tolerance = Math.max(absolute, relative * reference);
  return check(
    name,
    difference <= tolerance ? "pass" : "fail",
    "absolute difference versus frozen tolerance",
    { measured, predicted, difference, tolerance },
  );
}
function validateSummary(s, name) {
  if (!object(s)) return [check(name, "fail", "missing normalized summary")];
  const counts = [
    "offered",
    "successful",
    "failed",
    "unresolved",
    "attempts",
    "timeoutCount",
    "notSentCount",
    "latencySampleCount",
  ];
  const errors = [];
  if (
    !counts.every((k) => Number.isSafeInteger(s[k]) && s[k] >= 0) ||
    s.successful + s.failed + s.unresolved !== s.offered ||
    s.attempts > s.offered ||
    s.timeoutCount + s.notSentCount > s.failed ||
    s.latencySampleCount !== s.successful ||
    s.successful > s.attempts
  )
    errors.push(check(name, "fail", "invalid root accounting"));
  for (const k of [
    "completionWindowRps",
    "arrivalCohortRps",
    "p50Ms",
    "p95Ms",
    "p99Ms",
    "errorRatio",
  ]) {
    if (s[k] !== null && !finite(s[k]))
      errors.push(check(`${name}.${k}`, "fail", "malformed metric"));
  }
  if (
    s.measuredCohortCompletionWindowRps !== undefined &&
    s.measuredCohortCompletionWindowRps !== s.completionWindowRps
  )
    errors.push(check(name, "fail", "cohort throughput alias mismatch"));
  if (
    s.errorRatio !== (s.offered ? s.failed / s.offered : null) ||
    s.completionWindowRps > s.arrivalCohortRps
  )
    errors.push(check(name, "fail", "inconsistent ratio/rate"));
  if (s.validation?.valid !== true)
    errors.push(check(name, "fail", "summary validation missing"));
  if (s.validation?.rootManifestVerified !== true)
    errors.push(
      check(name, "inconclusive", "independent root manifest missing"),
    );
  if (s.unresolved > 0 || s.offered === 0)
    errors.push(check(name, "inconclusive", "unresolved or empty cohort"));
  for (const [k, minimum] of [
    ["p50Ms", 1],
    ["p95Ms", 1000],
    ["p99Ms", 10000],
  ]) {
    if (s[k] !== null && s.latencySampleCount < minimum)
      errors.push(
        check(
          `${name}.${k}`,
          "fail",
          "fabricated percentile below sample floor",
        ),
      );
  }
  return errors;
}

/** compareCase(measured,predicted,rules=FROZEN_RULES). p99 is descriptive only.
 * Optional phases: [{id,declaredDurationMs,durationMs}], same ids/declarations both sides.
 * Optional saturation: {lowerRps,upperRps}; compareSaturation requires actual brackets.
 */
export function compareCase(measured, predicted, rules = FROZEN_RULES) {
  if (!validRules(rules))
    return result([check("rules", "fail", "rules differ from frozen policy")]);
  const checks = [
    ...validateSummary(measured, "measured"),
    ...validateSummary(predicted, "predicted"),
  ];
  if (!object(measured) || !object(predicted)) return result(checks);
  checks.push(
    metric(
      "completionWindowRps",
      measured.completionWindowRps,
      predicted.completionWindowRps,
      0,
      rules.throughputRelative,
    ),
    metric(
      "p50Ms",
      measured.p50Ms,
      predicted.p50Ms,
      rules.p50AbsoluteMs,
      rules.p50Relative,
    ),
    metric(
      "p95Ms",
      measured.p95Ms,
      predicted.p95Ms,
      rules.p95AbsoluteMs,
      rules.p95Relative,
    ),
    metric(
      "errorRatio",
      measured.errorRatio,
      predicted.errorRatio,
      rules.errorAbsoluteRatio,
      rules.errorRelative,
    ),
  );
  if (measured.phases !== undefined || predicted.phases !== undefined)
    checks.push(
      ...comparePhases(measured.phases, predicted.phases, rules).checks,
    );
  if (measured.saturation !== undefined || predicted.saturation !== undefined)
    checks.push(
      ...compareSaturation(measured.saturation, predicted.saturation, rules)
        .checks,
    );
  return result(checks);
}

/** Compare each adjacent declared phase duration independently; never average. */
export function comparePhases(measured, predicted, rules = FROZEN_RULES) {
  if (!validRules(rules))
    return result([check("phases", "fail", "invalid frozen rules")]);
  if (
    !Array.isArray(measured) ||
    !Array.isArray(predicted) ||
    !measured.length ||
    !predicted.length
  )
    return result([check("phases", "inconclusive", "missing phase evidence")]);
  const valid = (xs) =>
    xs.every(
      (x) =>
        object(x) &&
        id(x.id) &&
        finite(x.declaredDurationMs) &&
        finite(x.durationMs),
    ) && new Set(xs.map((x) => x.id)).size === xs.length;
  if (!valid(measured) || !valid(predicted))
    return result([check("phases", "fail", "malformed or duplicate phase")]);
  if (
    measured.length !== predicted.length ||
    measured.some((m) => !predicted.some((p) => p.id === m.id))
  )
    return result([check("phases", "inconclusive", "missing phase")]);
  return result(
    measured.map((m) => {
      const p = predicted.find((x) => x.id === m.id);
      return m.declaredDurationMs !== p.declaredDurationMs
        ? check(`phase:${m.id}`, "fail", "altered declared phase")
        : metric(
            `phase:${m.id}`,
            m.durationMs,
            p.durationMs,
            rules.phaseAbsoluteMs,
            rules.phaseRelative,
            m.declaredDurationMs,
          );
    }),
  );
}

/**
 * saturationBracket(rungs, registeredRps) -> {lowerRps,upperRps}|null.
 * rungs = [{offeredRps,errorRatio,valid:true}]. Full registered ladder required,
 * in identical increasing order. Missing/invalid/nonmonotonic evidence is inconclusive.
 */
export function saturationBracket(rungs, registeredRps) {
  if (
    !Array.isArray(rungs) ||
    !Array.isArray(registeredRps) ||
    rungs.length !== registeredRps.length ||
    rungs.length < 2
  )
    return null;
  for (let i = 0; i < rungs.length; i++) {
    const r = rungs[i];
    if (
      !object(r) ||
      r.valid !== true ||
      !finite(r.offeredRps) ||
      r.offeredRps <= 0 ||
      r.offeredRps !== registeredRps[i] ||
      !finite(r.errorRatio) ||
      r.errorRatio > 1 ||
      (i > 0 && r.offeredRps <= rungs[i - 1].offeredRps)
    )
      return null;
  }
  const first = rungs.findIndex((r) => r.errorRatio > 0.01);
  if (first >= 0 && rungs.slice(first).some((r) => r.errorRatio <= 0.01))
    return null;
  return first > 0
    ? {
        lowerRps: rungs[first - 1].offeredRps,
        upperRps: rungs[first].offeredRps,
      }
    : null;
}

/** Shared nominal ladder; use this SAME array for both measured and model brackets. */
export function registeredSaturationRps(fixture, relativeLoads) {
  requireThat(
    object(fixture) &&
      ["replicas", "slots", "workMs"].every(
        (k) => finite(fixture[k]) && fixture[k] > 0,
      ) &&
      Array.isArray(relativeLoads) &&
      relativeLoads.length >= 2 &&
      relativeLoads.every(
        (r, i) => finite(r) && r > 0 && (i === 0 || r > relativeLoads[i - 1]),
      ),
    "invalid registered saturation reference",
  );
  const reference = (fixture.replicas * fixture.slots * 1000) / fixture.workMs;
  const ladder = relativeLoads.map((r) => reference * r);
  requireThat(
    ladder.every((r) => finite(r) && r > 0),
    "nonfinite saturation reference",
  );
  return ladder;
}

/**
 * phaseDurations(evidence,{criteria,declaredDurationsMs,requirePhysicalEvidence?,maxBeginRoundTripMs?}).
 * evidence={events:[{name,timeMs,clockId,evidence?}],clock:{id,beginSentMs,beginAckMs,fixtureAnchorMs}}.
 * Events use the one fixture clock. Physical evidence kinds (in criterion order) are
 * physical-health,health-probe,dispatch-change,physical-health,health-probe,dispatch-change.
 * Return inconclusive for absent/duplicate/out-of-order events, probes or clock evidence.
 * The collector owns truth of observations; this function never substitutes scripted timers.
 */
export function phaseDurations(evidence, options) {
  const unavailable = (reason) =>
    result([check("phaseEvidence", "inconclusive", reason)], { phases: [] });
  if (
    !object(options) ||
    !Array.isArray(options.criteria) ||
    options.criteria.length < 2 ||
    !Array.isArray(options.declaredDurationsMs) ||
    options.declaredDurationsMs.length !== options.criteria.length - 1 ||
    !options.declaredDurationsMs.every(finite)
  )
    return unavailable("missing declared phase durations");
  const events = evidence?.events,
    clock = evidence?.clock;
  if (
    !Array.isArray(events) ||
    events.length !== options.criteria.length ||
    !object(clock) ||
    !id(clock.id) ||
    !["beginSentMs", "beginAckMs", "fixtureAnchorMs"].every((k) =>
      finite(clock[k]),
    ) ||
    clock.beginAckMs < clock.beginSentMs ||
    clock.beginAckMs - clock.beginSentMs > (options.maxBeginRoundTripMs ?? 10)
  )
    return unavailable("missing/invalid phase clock or events");
  const kinds = [
    "physical-health",
    "health-probe",
    "dispatch-change",
    "physical-health",
    "health-probe",
    "dispatch-change",
  ];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (
      !object(e) ||
      e.name !== options.criteria[i] ||
      e.clockId !== clock.id ||
      !finite(e.timeMs) ||
      e.timeMs < clock.fixtureAnchorMs ||
      (i > 0 && e.timeMs < events[i - 1].timeMs) ||
      (options.requirePhysicalEvidence && e.evidence !== kinds[i])
    )
      return unavailable(
        "missing/duplicate/out-of-order event or physical observation",
      );
  }
  const phases = events
    .slice(1)
    .map((e, i) => ({
      id: `${events[i].name} -> ${e.name}`,
      declaredDurationMs: options.declaredDurationsMs[i],
      durationMs: e.timeMs - events[i].timeMs,
    }));
  return result(
    [check("phaseEvidence", "pass", "same-clock adjacent events validated")],
    { phases },
  );
}

/** Worst/best relative separation of compatible positive intervals; no point capacity inferred. */
export function compareSaturation(measured, predicted, rules = FROZEN_RULES) {
  if (!validRules(rules))
    return result([check("saturation", "fail", "invalid frozen rules")]);
  const valid = (b) =>
    object(b) &&
    finite(b.lowerRps) &&
    b.lowerRps > 0 &&
    finite(b.upperRps) &&
    b.upperRps > b.lowerRps;
  if (!valid(measured) || !valid(predicted))
    return result([
      check("saturation", "inconclusive", "missing/invalid saturation bounds"),
    ]);
  const dmax = Math.max(
    Math.abs(predicted.lowerRps / measured.upperRps - 1),
    Math.abs(predicted.upperRps / measured.lowerRps - 1),
  );
  const dmin = Math.max(
    0,
    predicted.lowerRps / measured.upperRps - 1,
    1 - predicted.upperRps / measured.lowerRps,
  );
  const status =
    dmax <= rules.saturationRelative
      ? "pass"
      : dmin > rules.saturationRelative
        ? "fail"
        : "inconclusive";
  return result([
    check(
      "saturation",
      status,
      "interval separation versus frozen relative tolerance",
      { dmin, dmax, tolerance: rules.saturationRelative },
    ),
  ]);
}

// Stable JSON hashing rejects undefined, sparse arrays, nonfinite numbers and non-JSON objects.
export function hashCanonical(value) {
  const visiting = new Set();
  const canonical = (x) => {
    if (x === null || typeof x === "string" || typeof x === "boolean")
      return JSON.stringify(x);
    if (typeof x === "number") {
      requireThat(Number.isFinite(x), "nonfinite hash input");
      return JSON.stringify(x);
    }
    requireThat(
      Array.isArray(x) ||
        (object(x) && Object.getPrototypeOf(x) === Object.prototype),
      "non-JSON hash input",
    );
    requireThat(!visiting.has(x), "cyclic hash input");
    visiting.add(x);
    let encoded;
    if (Array.isArray(x)) {
      requireThat(Object.keys(x).length === x.length, "sparse/non-JSON array");
      encoded = `[${Array.from(x, canonical).join(",")}]`;
    } else
      encoded = `{${Object.keys(x)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${canonical(x[k])}`)
        .join(",")}}`;
    visiting.delete(x);
    return encoded;
  };
  return createHash("sha256").update(canonical(value)).digest("hex");
}

/** hashProtocol(protocol, protocolText?) hashes exact UTF-8 text when supplied; otherwise canonical JSON. */
export function hashProtocol(protocol, protocolText) {
  if (protocolText === undefined) return hashCanonical(protocol);
  requireThat(
    typeof protocolText === "string" &&
      hashCanonical(JSON.parse(protocolText)) === hashCanonical(protocol),
    "protocol text/object mismatch",
  );
  return createHash("sha256").update(protocolText, "utf8").digest("hex");
}

/** Derive exact fitting/heldout partition from protocol.proposed.json's familyCases. Throws on malformed plan. */
export function protocolPartition(protocol) {
  requireThat(
    object(protocol) &&
      Array.isArray(protocol.familyCases) &&
      protocol.familyCases.length > 0 &&
      Array.isArray(protocol.repetitions) &&
      protocol.repetitions.length > 0 &&
      protocol.repetitions.every((x) => Number.isSafeInteger(x) && x >= 0) &&
      new Set(protocol.repetitions).size === protocol.repetitions.length &&
      validRules(protocol.rules),
    "malformed protocol/rules/repetitions",
  );
  const fittingCaseIds = [],
    heldoutCaseIds = [],
    families = new Set();
  for (const f of protocol.familyCases) {
    requireThat(
      object(f) &&
        id(f.family) &&
        !families.has(f.family) &&
        object(f.fit) &&
        id(f.fit.id) &&
        finite(f.fit.rps) &&
        f.fit.rps > 0 &&
        Number.isSafeInteger(f.fit.seed) &&
        Array.isArray(f.heldout) &&
        f.heldout.length > 0,
      "malformed family partition",
    );
    families.add(f.family);
    fittingCaseIds.push(f.fit.id);
    for (const h of f.heldout) {
      requireThat(
        object(h) &&
          id(h.id) &&
          finite(h.rps) &&
          h.rps > 0 &&
          h.rps !== f.fit.rps &&
          !protocol.repetitions.includes(f.fit.seed),
        "fitting/heldout rate or seed overlap",
      );
      heldoutCaseIds.push(h.id);
    }
  }
  if (protocol.additionalFittingCases !== undefined) {
    requireThat(
      Array.isArray(protocol.additionalFittingCases),
      "malformed additional fitting cases",
    );
    for (const extra of protocol.additionalFittingCases) {
      const family = protocol.familyCases.find(
        (f) => f.family === extra?.family,
      );
      requireThat(
        object(extra) &&
          family &&
          id(extra.id) &&
          finite(extra.rps) &&
          extra.rps > 0 &&
          Number.isSafeInteger(extra.seed) &&
          extra.seed >= 0 &&
          !protocol.repetitions.includes(extra.seed) &&
          family.heldout.every((h) => h.rps !== extra.rps),
        "invalid additional fitting case or heldout rate/seed overlap",
      );
      fittingCaseIds.push(extra.id);
    }
  }
  requireThat(
    new Set([...fittingCaseIds, ...heldoutCaseIds]).size ===
      fittingCaseIds.length + heldoutCaseIds.length,
    "duplicate/overlapping partition case ids",
  );
  return {
    fittingCaseIds,
    heldoutCaseIds,
    repetitions: [...protocol.repetitions],
  };
}

/**
 * validateLineage({protocol,approval,manifest,currentSourceManifest}). All supplied explicitly.
 * Source manifests are nonempty {relativePath: sha256} maps; no source files are read here.
 * manifest = {protocolHash,sourceManifest,fittingCaseIds,heldoutCaseIds,frozenFitHash}.
 * approval = {approved:true,protocolHash,sourceManifestHash,approvedBy,approvedAt}.
 * Parent MUST supply the actual trusted owner approval and independently computed current hashes;
 * this API verifies binding/consistency, not identity/signature authenticity.
 * Supply protocolText for the exact owner-approved UTF-8 file SHA256; otherwise canonical JSON.
 * Source/fit manifests use hashCanonical. Never manufacture an approval from a proposal.
 */
export function validateLineage(input) {
  const checks = [];
  try {
    requireThat(object(input), "missing lineage");
    const { protocol, approval, manifest, currentSourceManifest } = input;
    const partition = protocolPartition(protocol);
    const protocolHash = hashProtocol(protocol, input.protocolText);
    const sources = (x) =>
      object(x) &&
      Object.keys(x).length > 0 &&
      Object.entries(x).every(
        ([k, v]) =>
          k.length > 0 &&
          !k.includes("..") &&
          !/^(?:[a-z]:|[\\/])/i.test(k) &&
          digest(v),
      );
    requireThat(
      object(manifest) &&
        sources(manifest.sourceManifest) &&
        sources(currentSourceManifest),
      "missing/malformed source manifest",
    );
    const sourceManifestHash = hashCanonical(currentSourceManifest);
    requireThat(
      manifest.protocolHash === protocolHash,
      "altered protocol/plan",
    );
    requireThat(
      hashCanonical(manifest.sourceManifest) === sourceManifestHash,
      "altered source/code",
    );
    for (const k of ["fittingCaseIds", "heldoutCaseIds"]) {
      const xs = manifest[k];
      requireThat(
        Array.isArray(xs) &&
          new Set(xs).size === xs.length &&
          xs.length === partition[k].length &&
          partition[k].every((x) => xs.includes(x)),
        `invalid ${k} partition manifest`,
      );
    }
    requireThat(
      digest(manifest.frozenFitHash),
      "missing frozen fitting artifact hash",
    );
    checks.push(
      check(
        "lineage",
        "pass",
        "plan, source, fit and partition manifests bound",
      ),
    );
    if (approval == null || approval.approved !== true)
      checks.push(check("approval", "inconclusive", "owner approval pending"));
    else {
      requireThat(
        approval.protocolHash === protocolHash &&
          approval.sourceManifestHash === sourceManifestHash &&
          typeof approval.approvedBy === "string" &&
          approval.approvedBy.trim().length > 0 &&
          typeof approval.approvedAt === "string" &&
          Number.isFinite(Date.parse(approval.approvedAt)),
        "invalid/stale owner approval",
      );
      checks.push(
        check(
          "approval",
          "pass",
          "explicit approval binds exact plan and source hashes",
        ),
      );
    }
    return result(checks, { partition, protocolHash, sourceManifestHash });
  } catch (error) {
    return result([...checks, check("lineage", "fail", error.message)]);
  }
}

/**
 * evaluateHeldout({...lineageInput,cells,evidenceKind}). cells contain
 * {caseId,repetition,protocolHash,sourceManifestHash,frozenFitHash,validity,measured,predicted}.
 * validity={valid:true,reasons:[]} must come from the mandatory raw operational gate.
 * Invalid/missing/malformed validity retains identity/lineage checks but skips all numerical,
 * phase and saturation scoring, returning an inconclusive comparison with scored:false.
 * A different valid failed cell still dominates the aggregate.
 * evidenceKind must be 'measurement'; 'synthetic' is always inconclusive.
 * Every registered heldout case x repetition must pass, including phase/saturation gates
 * when those families are declared (phaseEvidence and saturationRungs on summaries). No averaging, replacement attempts or best-of selection.
 */
export function evaluateHeldout(input) {
  const lineage = validateLineage(input);
  if (!lineage.partition) return lineage;
  const checks = [...lineage.checks],
    cells = input.cells;
  if (!Array.isArray(cells))
    return result([
      ...checks,
      check("cells", "inconclusive", "missing heldout cells"),
    ]);
  const expected = new Set(
    lineage.partition.heldoutCaseIds.flatMap((caseId) =>
      lineage.partition.repetitions.map((rep) => JSON.stringify([caseId, rep])),
    ),
  );
  const seen = new Set(),
    comparisons = [];
  for (const cell of cells) {
    if (!object(cell)) {
      checks.push(check("cells", "fail", "malformed cell"));
      continue;
    }
    const key = JSON.stringify([cell.caseId, cell.repetition]);
    if (!expected.has(key) || seen.has(key)) {
      checks.push(check("cells", "fail", "unexpected/duplicate heldout cell"));
      continue;
    }
    seen.add(key);
    if (
      cell.protocolHash !== lineage.protocolHash ||
      cell.sourceManifestHash !== lineage.sourceManifestHash ||
      cell.frozenFitHash !== input.manifest.frozenFitHash
    )
      checks.push(check(key, "fail", "cell lineage mismatch"));
    const validity = cell.validity;
    const reasonsWellFormed =
      validity?.reasons === undefined ||
      (Array.isArray(validity.reasons) &&
        validity.reasons.every((reason) => typeof reason === "string"));
    if (
      !object(validity) ||
      validity.valid !== true ||
      !reasonsWellFormed ||
      (validity.reasons?.length ?? 0) > 0
    ) {
      const validityCheck = check(
        `${key}:validity`,
        "inconclusive",
        "operational validity missing, invalid or malformed",
        {
          reasons:
            reasonsWellFormed && Array.isArray(validity?.reasons)
              ? [...validity.reasons]
              : [],
        },
      );
      checks.push(validityCheck);
      comparisons.push({
        caseId: cell.caseId,
        repetition: cell.repetition,
        scored: false,
        ...result([validityCheck]),
      });
      continue;
    }
    const comparison = compareCase(
      cell.measured,
      cell.predicted,
      input.protocol.rules,
    );
    if (
      input.protocol.timing &&
      [cell.measured, cell.predicted].some(
        (s) =>
          !object(s?.timing) ||
          ["warmupMs", "durationMs", "deadlineMs"].some(
            (k) => s.timing[k] !== input.protocol.timing[k],
          ),
      )
    )
      checks.push(
        check(key, "fail", "cell timing differs from frozen protocol"),
      );
    const family = input.protocol.familyCases.find((f) =>
      f.heldout.some((h) => h.id === cell.caseId),
    );
    if (family.family === input.protocol.outage?.family) {
      const fixture = family.fixture;
      const declaredDurationsMs = fixture
        ? [
            fixture.detectionMs,
            fixture.switchMs,
            fixture.outageDurationMs - fixture.detectionMs - fixture.switchMs,
            fixture.detectionMs,
            fixture.failbackMs,
          ]
        : [];
      const phaseOptions = {
        criteria: input.protocol.outage.criteria,
        declaredDurationsMs,
        maxBeginRoundTripMs:
          input.protocol.validity?.maxFixtureBeginRoundTripMs ?? 10,
      };
      const m = phaseDurations(cell.measured?.phaseEvidence, {
        ...phaseOptions,
        requirePhysicalEvidence: true,
      });
      const p = phaseDurations(cell.predicted?.phaseEvidence, phaseOptions);
      checks.push(
        check(
          `${key}:measuredPhaseEvidence`,
          m.status,
          "required physical phase observations",
        ),
        check(
          `${key}:predictedPhaseEvidence`,
          p.status,
          "required model phase events",
        ),
        check(
          `${key}:phases`,
          comparePhases(m.phases, p.phases, input.protocol.rules).status,
          "required outage phases",
        ),
      );
    }
    if (input.protocol.saturation?.families?.includes(family.family)) {
      try {
        const v3 = ["region-lab-controlled-fixtures-v3-latency-paired", "region-lab-controlled-fixtures-v4-bounded-transport"].includes(input.protocol.id);
        const registered = v3 ? input.saturationReferences?.[family.family] : registeredSaturationRps(
          family.fixture,
          input.protocol.saturation.relativeLoads,
        );
        requireThat(!v3 || (Array.isArray(registered) && registered.length === input.protocol.saturation.relativeLoads.length && registered.every((r,i) => finite(r) && r > 0 && (i === 0 || r > registered[i-1]))), "missing/invalid fresh-fit saturation reference");
        const m = saturationBracket(cell.measured?.saturationRungs, registered);
        const p = saturationBracket(
          cell.predicted?.saturationRungs,
          registered,
        );
        checks.push(
          check(
            `${key}:saturation`,
            compareSaturation(m, p, input.protocol.rules).status,
            "required shared-reference registered saturation ladder",
          ),
        );
      } catch (error) {
        checks.push(check(`${key}:saturation`, "fail", error.message));
      }
    }
    comparisons.push({
      caseId: cell.caseId,
      repetition: cell.repetition,
      scored: true,
      ...comparison,
    });
    checks.push(check(key, comparison.status, "individual heldout comparison"));
  }
  for (const key of expected)
    if (!seen.has(key))
      checks.push(check(key, "inconclusive", "missing required heldout cell"));
  if (input.evidenceKind !== "measurement")
    checks.push(
      check(
        "evidence",
        "inconclusive",
        "synthetic/unknown evidence is harness validation only",
      ),
    );
  return result(checks, {
    comparisons,
    acceptance: checks.length > 0 && checks.every((c) => c.status === "pass"),
  });
}
