// Strict fail-closed timeout, TAP, and verdict gates for R1.2.3 offline verification.

export const VERIFIER_LIMITS = Object.freeze({
  candidateSuiteTimeoutMs: 180000,
  watchdogSuiteTimeoutMs: 180000,
  mutationBaselineTimeoutMs: 180000,
  syntaxCheckTimeoutMs: 30000,
  targetedMutationTimeoutMs: 120000,
  nodeOldSpaceMiB: 256,
  testConcurrency: 1,
});

export const VERDICT_PASS = 'PASS — R1.2.3 SOURCE-ONLY VERIFIER & WATCHDOG VERIFIED UNDER ORIGINAL TIMEOUTS';
export const VERDICT_BLOCKED = 'BLOCKED — REPRODUCIBLE CLOCK, TIMEOUT OR SAFETY DEFECT';
export const VERDICT_INCONCLUSIVE = 'INCONCLUSIVE — REQUIRED VERIFICATION INCOMPLETE';

const CONTRADICTORY_TIMING_TOLERANCE_MS = 250;

function parseCountField(text, key) {
  const re = new RegExp(`^# ${key} (\\d+)$`, 'gm');
  const matches = [...text.matchAll(re)];
  if (matches.length !== 1) return null;
  const n = Number(matches[0][1]);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export function parseTapStrict(rawText) {
  if (typeof rawText !== 'string' || rawText.length === 0) {
    return { ok: false, reason: 'TAP_EMPTY_OR_NOT_STRING' };
  }
  const text = rawText.replace(/\r\n/g, '\n');
  if (/^\s*Bail out!(?:\s|$)/im.test(text)) {
    return { ok: false, reason: 'TAP_BAIL_OUT_DETECTED' };
  }
  const lines = text.split('\n');
  if (lines[0] !== 'TAP version 13' || (text.match(/^TAP version 13$/gm) || []).length !== 1) {
    return { ok: false, reason: 'TAP_HEADER_MISSING_OR_DUPLICATE' };
  }
  const planMatches = [...text.matchAll(/^1\.\.(\d+)$/gm)];
  if (planMatches.length !== 1) {
    return { ok: false, reason: 'TAP_PLAN_MISSING_OR_DUPLICATE' };
  }
  const planned = Number(planMatches[0][1]);
  if (!Number.isSafeInteger(planned) || planned <= 0) {
    return { ok: false, reason: 'TAP_PLAN_INVALID' };
  }

  const total = parseCountField(text, 'tests');
  const pass = parseCountField(text, 'pass');
  const fail = parseCountField(text, 'fail');
  const cancelled = parseCountField(text, 'cancelled');
  const skipped = parseCountField(text, 'skipped');
  const todo = parseCountField(text, 'todo');
  if (
    total === null || pass === null || fail === null ||
    cancelled === null || skipped === null || todo === null
  ) {
    return { ok: false, reason: 'TAP_SUMMARY_COUNTS_MISSING_OR_INVALID' };
  }

  const durMatches = [...text.matchAll(/^# duration_ms ([0-9]+(?:\.[0-9]+)?)$/gm)];
  if (durMatches.length !== 1) {
    return { ok: false, reason: 'TAP_DURATION_MISSING_OR_INVALID' };
  }
  const durationMs = Number(durMatches[0][1]);
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    return { ok: false, reason: 'TAP_DURATION_NONFINITE_OR_NEGATIVE' };
  }

  const seenNumbers = new Set();
  const orderedNumbers = [];
  let okLines = 0;
  let notOkLines = 0;
  for (const line of lines) {
    if (!/^(ok|not ok)(?:\s|$)/.test(line)) continue;
    const m = line.match(/^(ok|not ok) ([1-9]\d*) - (.+)$/);
    if (!m) {
      return { ok: false, reason: `TAP_RESULT_LINE_MALFORMED:${line.slice(0, 80)}` };
    }
    if (/#\s*(?:SKIP|TODO)(?:\s|$)/i.test(line)) {
      return { ok: false, reason: `TAP_RESULT_DIRECTIVE_FORBIDDEN:${m[2]}` };
    }
    const num = Number(m[2]);
    if (!Number.isSafeInteger(num) || num < 1 || num > planned) {
      return { ok: false, reason: `TAP_TEST_NUMBER_OUT_OF_RANGE:${m[2]}` };
    }
    if (seenNumbers.has(num)) {
      return { ok: false, reason: `TAP_DUPLICATE_TEST_NUMBER:${num}` };
    }
    seenNumbers.add(num);
    orderedNumbers.push(num);
    if (m[1] === 'ok') okLines++;
    else notOkLines++;
  }
  if (planned !== total) {
    return { ok: false, reason: `TAP_PLAN_COUNT_MISMATCH:planned=${planned}:tests=${total}` };
  }
  for (let i = 1; i <= planned; i++) {
    if (!seenNumbers.has(i)) {
      return { ok: false, reason: `TAP_MISSING_TEST_NUMBER:${i}` };
    }
  }
  for (let i = 0; i < orderedNumbers.length; i++) {
    if (orderedNumbers[i] !== i + 1) {
      return { ok: false, reason: `TAP_TEST_ORDER_NONSEQUENTIAL:${i + 1}:${orderedNumbers[i]}` };
    }
  }
  if (okLines + notOkLines !== total) {
    return { ok: false, reason: `TAP_RESULT_LINE_COUNT_MISMATCH:lines=${okLines + notOkLines}:tests=${total}` };
  }
  if (okLines !== pass) {
    return { ok: false, reason: `TAP_OK_LINE_MISMATCH:okLines=${okLines}:pass=${pass}` };
  }
  if (notOkLines !== fail + cancelled) {
    return { ok: false, reason: `TAP_NOT_OK_LINE_MISMATCH:notOkLines=${notOkLines}:failPlusCancelled=${fail + cancelled}` };
  }
  if (pass + fail + cancelled + skipped + todo !== total) {
    return { ok: false, reason: 'TAP_SUMMARY_SUM_MISMATCH' };
  }

  return {
    ok: true,
    reason: null,
    planned,
    total,
    pass,
    fail,
    cancelled,
    skipped,
    todo,
    durationMs,
  };
}

export function evaluateSuiteResult({
  name,
  tapText,
  exitCode,
  signal = null,
  timedOut = false,
  errorCode = null,
  parentElapsedMs,
  expectedTests,
  maxTimeoutMs,
  policyLimitMs = VERIFIER_LIMITS.candidateSuiteTimeoutMs,
}) {
  const failures = [];
  const label = String(name || 'suite');

  if (!Number.isFinite(policyLimitMs) || policyLimitMs <= 0) {
    failures.push('POLICY_LIMIT_INVALID');
  }
  if (!Number.isFinite(maxTimeoutMs) || maxTimeoutMs <= 0 || maxTimeoutMs > policyLimitMs) {
    failures.push(`TIMEOUT_POLICY_EXCEEDED:max=${maxTimeoutMs}:policy=${policyLimitMs}`);
  }
  if (timedOut === true) failures.push('PARENT_TIMED_OUT');
  if (signal != null) failures.push(`ABNORMAL_SIGNAL:${signal}`);
  if (errorCode != null) failures.push(`PROCESS_ERROR:${errorCode}`);
  if (exitCode !== 0) failures.push(`NONZERO_EXIT:${exitCode}`);

  const parentValid = typeof parentElapsedMs === 'number' && Number.isFinite(parentElapsedMs) && parentElapsedMs >= 0;
  if (!parentValid) {
    failures.push(`PARENT_ELAPSED_INVALID:${parentElapsedMs}`);
  } else if (Number.isFinite(maxTimeoutMs) && parentElapsedMs > maxTimeoutMs) {
    failures.push(`PARENT_ELAPSED_EXCEEDED:${parentElapsedMs}:limit=${maxTimeoutMs}`);
  }

  const parsed = parseTapStrict(tapText);
  if (!parsed.ok) {
    failures.push(parsed.reason);
  } else {
    if (!Number.isSafeInteger(expectedTests) || expectedTests <= 0) {
      failures.push('EXPECTED_TESTS_INVALID');
    } else if (parsed.total !== expectedTests || parsed.pass !== expectedTests) {
      failures.push(`TEST_COUNT_MISMATCH:expected=${expectedTests}:total=${parsed.total}:pass=${parsed.pass}`);
    }
    if (parsed.fail !== 0) failures.push(`TESTS_FAILED:${parsed.fail}`);
    if (parsed.cancelled !== 0) failures.push(`TESTS_CANCELLED:${parsed.cancelled}`);
    if (parsed.skipped !== 0) failures.push(`TESTS_SKIPPED:${parsed.skipped}`);
    if (parsed.todo !== 0) failures.push(`TESTS_TODO:${parsed.todo}`);
    if (Number.isFinite(maxTimeoutMs) && parsed.durationMs > maxTimeoutMs) {
      failures.push(`TAP_DURATION_EXCEEDED:${parsed.durationMs}:limit=${maxTimeoutMs}`);
    }
    if (parentValid) {
      if (parentElapsedMs === 0 && parsed.durationMs > 0) {
        failures.push(`TIMING_CONTRADICTION_ZERO_PARENT:tap=${parsed.durationMs}`);
      } else if (parsed.durationMs > parentElapsedMs + CONTRADICTORY_TIMING_TOLERANCE_MS) {
        failures.push(`TIMING_CONTRADICTION_TAP_GT_PARENT:tap=${parsed.durationMs}:parent=${parentElapsedMs}`);
      }
    }
  }

  const ok = failures.length === 0;
  return Object.freeze({
    name: label,
    ok,
    failures: Object.freeze(failures),
    exitCode: exitCode ?? null,
    signal: signal ?? null,
    timedOut: timedOut === true,
    errorCode: errorCode ?? null,
    parentElapsedMs: parentValid ? parentElapsedMs : null,
    tapDurationMs: parsed.ok ? parsed.durationMs : null,
    maxTimeoutMs: Number.isFinite(maxTimeoutMs) ? maxTimeoutMs : null,
    policyLimitMs: Number.isFinite(policyLimitMs) ? policyLimitMs : null,
    withinTimeout:
      ok ||
      (!failures.some(f =>
        f.startsWith('PARENT_ELAPSED_EXCEEDED') ||
        f.startsWith('TAP_DURATION_EXCEEDED') ||
        f.startsWith('PARENT_TIMED_OUT') ||
        f.startsWith('TIMEOUT_POLICY_EXCEEDED')
      ) &&
        parentValid &&
        parsed.ok),
    total: parsed.ok ? parsed.total : 0,
    pass: parsed.ok ? parsed.pass : 0,
    fail: parsed.ok ? parsed.fail : 0,
    cancelled: parsed.ok ? parsed.cancelled : 0,
    skipped: parsed.ok ? parsed.skipped : 0,
    todo: parsed.ok ? parsed.todo : 0,
  });
}

export function evaluateOverallVerdict({
  beforeBaselineOk,
  afterBaselineOk,
  isolationOk,
  syntaxOk,
  reproOk,
  candidateGate,
  watchdogGate,
  mutationGate,
  preservationOk,
}) {
  if (
    candidateGate == null ||
    watchdogGate == null ||
    mutationGate == null ||
    beforeBaselineOk === undefined ||
    afterBaselineOk === undefined ||
    isolationOk === undefined ||
    syntaxOk === undefined ||
    reproOk === undefined ||
    preservationOk === undefined
  ) {
    return VERDICT_INCONCLUSIVE;
  }

  const mutationOk =
    mutationGate.baselinePassed === true &&
    Number.isFinite(mutationGate.baselineDurationMs) &&
    mutationGate.baselineDurationMs >= 0 &&
    mutationGate.baselineDurationMs <= VERIFIER_LIMITS.mutationBaselineTimeoutMs &&
    mutationGate.rules?.heapMiB === VERIFIER_LIMITS.nodeOldSpaceMiB &&
    mutationGate.rules?.concurrency === VERIFIER_LIMITS.testConcurrency &&
    mutationGate.rules?.baselineTimeoutMs === VERIFIER_LIMITS.mutationBaselineTimeoutMs &&
    mutationGate.rules?.syntaxTimeoutMs === VERIFIER_LIMITS.syntaxCheckTimeoutMs &&
    mutationGate.rules?.targetedTimeoutMs === VERIFIER_LIMITS.targetedMutationTimeoutMs &&
    mutationGate.allDetectedBehavioral === true;

  if (
    beforeBaselineOk === true &&
    afterBaselineOk === true &&
    isolationOk === true &&
    syntaxOk === true &&
    reproOk === true &&
    candidateGate.ok === true &&
    watchdogGate.ok === true &&
    mutationOk &&
    preservationOk === true
  ) {
    return VERDICT_PASS;
  }
  return VERDICT_BLOCKED;
}
