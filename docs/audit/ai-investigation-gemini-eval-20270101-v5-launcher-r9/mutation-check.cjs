'use strict';
// Structured behavioral mutation suite for V5 Launcher R9.
// Closes R8 Finding 5:
//   1. Requires exact runner assertion exit code (`exitCode === 1` for mutations, `exitCode === 0`
//      for baseline, `signal == null`), rejecting crash exits like 134 (SIGABRT/heap OOM).
//   2. Requires a complete `suite:complete` summary event emitted by the runner stream whose counts
//      match the exact observed unique test set.
//   3. Rejects ANY abnormal or infrastructure diagnostic on stderr (allowing ONLY Node's benign
//      SQLite ExperimentalWarning lines).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const r9Dir = __dirname;
const r1Abs = path.resolve(r9Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r1').replace(/\\/g, '/');
const r8Abs = path.resolve(r9Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r8').replace(/\\/g, '/');
const rootAbs = path.resolve(r9Dir, '../../..').replace(/\\/g, '/');

const EXPECTED_TEST_NAMES = [
  'R9 verify-only preserves V5 packet and R1-R8 untouched with r9ReviewApproved false',
  'R9 blocks re-binding an existing run after rollback and blocks replay after HTTP 503 via pre-probe shared receipt',
  'R9 rejects rolled-back consumed log in custody verification and review via history cross-check and composite head',
  'R9 blocks active reconciliation via exclusive dispatch lock and revalidates custody + lease TTL at fetch boundary',
  'R9 handles clock regression during halt cleanly and recovers verified post-commit checkpoint write failures halt-only',
  'R9 mutation-check scorer requires exitCode 1, complete suite summary, and zero abnormal or infra stderr diagnostics',
  'R9 rejects duplicate CLI flags before validation, validates all Redis URLs, and rejects malformed Lua daily counters',
  'R9 halts on cleanup errors including null-prototype rejections, releases lease independently, and awaits post-acquire setup',
  'R9 durably records DISPATCH_ENTER before model probe and blocks resuming interrupted dispatches until reconciliation',
  'R9 rechecks UTC day, remaining transport window, lifecycle deadline, and abort signal at final fetch boundary with zero generations',
  'R9 coordinates shared Redis quota with Assistant (busy, exhausted, contention, outage) and skips model probe when halted',
  'R9 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true',
  'R9 RESP2 wire codec, custody workflow (--init-run -> --bind-redis-run -> --verify-checkpoint), and dual-file rollback detection',
  'R9 CLI rejects unverified quota config, unapproved R9, wrong anchor, and CLI secrets',
  'R9 blocks dispatch on 2027-01-01 UTC and rejects billing-linked, non-free-tier, unconsented, reset, or stale attestations',
  'R9 happy path completes G1 -> AWAITING_REVIEW -> human review -> READY and confirms Assistant ChatQuota lock coordination',
];

const EXPECTED_BASELINE_TESTS = EXPECTED_TEST_NAMES.length;

const INFRA_ERROR_CODES = new Set([
  'MODULE_NOT_FOUND',
  'ERR_MODULE_NOT_FOUND',
  'ERR_REQUIRE_ESM',
  'ENOENT',
  'EIO',
  'ENOSPC',
  'EACCES',
  'EPERM',
]);

const INFRA_ERROR_NAMES = new Set([
  'SyntaxError',
  'ReferenceError',
]);

const mutations = [
  {
    id: 'M1_allow_rebind_after_history',
    file: 'live-adapter.cjs',
    find: "check(\n    state.phase === 'INIT_UNBOUND' && state.checkpointSeq === 0 && state.events === 0,\n    'REDIS_BIND_REQUIRES_INITIAL_RUN_STATE',\n  );",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[1],
  },
  {
    id: 'M2_drop_pre_probe_mark_dispatched',
    file: 'live-adapter.cjs',
    find: "      await quotaProvider.markDispatched({\n        runId: prior.runId,\n        initHead: prior.initHead,\n        caseId,\n        dispatchHead: dispatchEnterHead,\n      });\n\n      await verifyModelAvailability({\n        apiKey,\n        fetchImpl,\n        timeoutMs: q.transportDeadlineMs,\n      });",
    replace: "      await verifyModelAvailability({\n        apiKey,\n        fetchImpl,\n        timeoutMs: q.transportDeadlineMs,\n      });\n\n      await quotaProvider.markDispatched({\n        runId: prior.runId,\n        initHead: prior.initHead,\n        caseId,\n        dispatchHead: dispatchEnterHead,\n      });",
    expectedFailedTest: EXPECTED_TEST_NAMES[1],
  },
  {
    id: 'M3_drop_consumed_log_history_cross_check',
    file: 'external-checkpoint.cjs',
    find: "check(consumedRec && consumedRec.dispatchHead === cpRec.chainSha256, 'CONSUMED_LOG_ROLLBACK_OR_MISMATCH');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[2],
  },
  {
    id: 'M4_drop_consumed_head_from_composite_custody',
    file: 'external-checkpoint.cjs',
    find: "return hash(['V5_R9_CUSTODY_HEAD', checkpointChainHead, consumedLogHead]);",
    replace: "return checkpointChainHead;",
    expectedFailedTest: EXPECTED_TEST_NAMES[2],
  },
  {
    id: 'M5_allow_reconcile_while_dispatch_lock_active',
    file: 'live-adapter.cjs',
    find: "check(!isDispatchLockActive(ledgerPath), 'ACTIVE_DISPATCH_IN_PROGRESS_CANNOT_RECONCILE');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[3],
  },
  {
    id: 'M6_drop_fetch_boundary_lease_revalidation',
    file: 'live-adapter.cjs',
    find: 'await verifyLeaseAsync();',
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[3],
  },
  {
    id: 'M7_drop_fetch_boundary_custody_revalidation',
    file: 'live-adapter.cjs',
    find: 'revalidateSyncBeforeFetch();',
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[3],
  },
  {
    id: 'M8_drop_monotonic_halt_clock_clamping',
    file: 'live-adapter.cjs',
    find: "if (!Number.isSafeInteger(raw) || raw < minTimeMs) {\n    return { timeMs: minTimeMs, clockFault: true };\n  }",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[4],
  },
  {
    id: 'M9_drop_recovery_journal_write_before_commit',
    file: 'external-checkpoint.cjs',
    find: "format: 'v5-r9-recovery-journal-v1',",
    replace: "format: 'mutated-journal',",
    expectedFailedTest: EXPECTED_TEST_NAMES[4],
  },
  {
    id: 'M10_accept_non_1_crash_exit_code_in_scoreMutation',
    file: 'mutation-check.cjs',
    find: [
      'const exactAssertionExit =',
      'Boolean(runReport && runReport.exitCode === 1 && runReport.signal == null);',
    ].join(' '),
    replace: 'const exactAssertionExit = Boolean(runReport && Number.isInteger(runReport.exitCode) && runReport.exitCode > 0 && runReport.signal == null);',
    expectedFailedTest: EXPECTED_TEST_NAMES[5],
  },
  {
    id: 'M11_ignore_abnormal_stderr_in_scoreMutation',
    file: 'mutation-check.cjs',
    find: [
      'const abnormalStderr =',
      'hasAbnormalStderr(rawStderr);',
    ].join(' '),
    replace: 'const abnormalStderr = false;',
    expectedFailedTest: EXPECTED_TEST_NAMES[5],
  },
  {
    id: 'M12_ignore_missing_suite_summary_in_scoreMutation',
    file: 'mutation-check.cjs',
    find: [
      'const summaryValid =',
      'validateSuiteSummary(runReport, expectedTestNames.length, passed, failures.length, skipped, todo, cancelled);',
    ].join(' '),
    replace: 'const summaryValid = true;',
    expectedFailedTest: EXPECTED_TEST_NAMES[5],
  },
  {
    id: 'M13_allow_duplicate_cli_flags',
    file: 'run-live-eval-r9.cjs',
    find: "check(!Object.prototype.hasOwnProperty.call(flags, name), 'DUPLICATE_CLI_FLAG');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[6],
  },
  {
    id: 'M14_skip_validating_env_redis_url_when_cli_url_present',
    file: 'shared-capacity-redis.cjs',
    find: "if (env && env.REDIS_URL !== undefined && env.REDIS_URL !== null && String(env.REDIS_URL).trim() !== '') {\n    suppliedUrls.push(String(env.REDIS_URL).trim());\n  }",
    replace: "if (suppliedUrls.length === 0 && env && env.REDIS_URL) { suppliedUrls.push(String(env.REDIS_URL).trim()); }",
    expectedFailedTest: EXPECTED_TEST_NAMES[6],
  },
  {
    id: 'M15_drop_malformed_lua_counter_rejection',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'malformed_counter') throw new Error('REDIS_DAILY_COUNTER_MALFORMED');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[6],
  },
  {
    id: 'M16_swallow_redis_release_error',
    file: 'shared-capacity-redis.cjs',
    find: "throw new Error('SHARED_REDIS_RELEASE_FAILED');",
    replace: 'return { released: true, lockKey: EVAL_LOCK_KEY };',
    expectedFailedTest: EXPECTED_TEST_NAMES[7],
  },
  {
    id: 'M17_do_not_await_post_acquire_setup',
    file: 'live-adapter.cjs',
    find: 'await Promise.resolve(_onPostAcquireSetup());',
    replace: '{ const p = Promise.resolve(_onPostAcquireSetup()); p.catch(() => {}); }',
    expectedFailedTest: EXPECTED_TEST_NAMES[7],
  },
  {
    id: 'M18_drop_dispatching_phase_block_on_resume',
    file: 'live-adapter.cjs',
    find: "if (prior.phase === 'DISPATCHING') {\n    throw new Error('INTERRUPTED_DISPATCH_REQUIRES_RECONCILIATION');\n  }\n  check(prior.phase === 'RESERVED'",
    replace: "/* mutated */\n  check(prior.phase === 'RESERVED' || prior.phase === 'DISPATCHING'",
    expectedFailedTest: EXPECTED_TEST_NAMES[8],
  },
  {
    id: 'M19_drop_fetch_boundary_utc_day_check',
    file: 'live-adapter.cjs',
    find: "failBoundary(day(t0) === scheduledDate, 'WRONG_UTC_DAY_AT_FETCH_BOUNDARY');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[9],
  },
  {
    id: 'M20_drop_fetch_boundary_transport_window_check',
    file: 'live-adapter.cjs',
    find: "failBoundary(remainingUtcDayMs(t0) > transportDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_FETCH_BOUNDARY');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[9],
  },
  {
    id: 'M21_drop_fetch_boundary_abort_check',
    file: 'live-adapter.cjs',
    find: "failBoundary(!(signal && signal.aborted) && !(init && init.signal && init.signal.aborted), 'ABORTED_BEFORE_FETCH');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[9],
  },
  {
    id: 'M22_drop_actual_AI_INVESTIGATION_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_INVESTIGATION_ENABLED !== 'true', 'APP_INVESTIGATION_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[11],
  },
  {
    id: 'M23_bypass_r9_approval_flag',
    file: 'live-preflight.cjs',
    find: "check(auth.r9ReviewApproved === true, 'R9_OWNER_REVIEW_NOT_APPROVED');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[13],
  },
];

// Strips only Node's known benign SQLite ExperimentalWarning lines; any other stderr output
// (OOM/FATAL ERROR, I/O errors, uncaught errors, manifest drift, etc.) is rejected.
function hasAbnormalStderr(rawStderr) {
  const text = String(rawStderr || '');
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (/^\(node:\d+\) ExperimentalWarning: SQLite is an experimental feature/.test(line)) continue;
    if (/^\(Use `node --trace-warnings \.\.\.` to show where the warning was created\)$/.test(line)) continue;
    return true;
  }
  return false;
}

function inspectErrorInfo(errObj) {
  if (!errObj || typeof errObj !== 'object') {
    return { isAssertion: false, isInfra: true, hasManifestDrift: false, errorName: null, errorCode: null, message: '' };
  }
  const cause = errObj.cause && typeof errObj.cause === 'object' ? errObj.cause : errObj;
  const errorName = cause.name || errObj.name || null;
  const errorCode = cause.code || errObj.code || null;
  const message = String(cause.message || errObj.message || '');
  const fullText = `${errObj.message || ''} ${message}`;
  const hasManifestDrift = fullText.includes('R9_MANIFEST_DRIFT');
  const isInfra =
    hasManifestDrift ||
    INFRA_ERROR_CODES.has(errorCode) ||
    INFRA_ERROR_NAMES.has(errorName) ||
    /Cannot find module|MODULE_NOT_FOUND|SyntaxError/.test(fullText);
  const isAssertion =
    !isInfra &&
    (errorCode === 'ERR_ASSERTION' || errorName === 'AssertionError');
  return { isAssertion, isInfra, hasManifestDrift, errorName, errorCode, message };
}

function analyzeTestSet(events, expectedTestNames) {
  const expectedSet = new Set(expectedTestNames);
  const seenCounts = new Map();
  for (const ev of events) {
    if (ev && (ev.type === 'test:pass' || ev.type === 'test:fail')) {
      const name = typeof ev.name === 'string' ? ev.name : '';
      seenCounts.set(name, (seenCounts.get(name) || 0) + 1);
    }
  }
  const duplicateNames = [...seenCounts.entries()].filter(([, c]) => c > 1).map(([n]) => n);
  const missingNames = [...expectedSet].filter(n => !seenCounts.has(n));
  const unexpectedNames = [...seenCounts.keys()].filter(n => !expectedSet.has(n));
  const exactUniqueSet =
    duplicateNames.length === 0 &&
    missingNames.length === 0 &&
    unexpectedNames.length === 0 &&
    seenCounts.size === expectedSet.size;
  return { exactUniqueSet, duplicateNames, missingNames, unexpectedNames };
}

function validateSuiteSummary(runReport, expectedTotal, passed, failed, skipped, todo, cancelled) {
  const s = runReport && runReport.summary;
  if (!s || typeof s !== 'object' || s.type !== 'suite:complete') return false;
  return (
    s.total === expectedTotal &&
    s.passed === passed &&
    s.failed === failed &&
    s.skipped === skipped &&
    s.todo === todo &&
    s.cancelled === cancelled
  );
}

function scoreBaseline(runReport, expectedTestNames = EXPECTED_TEST_NAMES) {
  const events = Array.isArray(runReport && runReport.events) ? runReport.events : [];
  const rawStderr = String((runReport && runReport.stderr) || '');
  const normalZeroExit = Boolean(
    runReport &&
    runReport.exitCode === 0 &&
    runReport.signal == null,
  );
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let todo = 0;
  let cancelled = 0;
  let hasManifestDrift = rawStderr.includes('R9_MANIFEST_DRIFT');
  let hasInfraError = hasAbnormalStderr(rawStderr);

  for (const ev of events) {
    if (ev.type === 'test:pass') {
      if (ev.skip) skipped++;
      else if (ev.todo) todo++;
      else passed++;
    } else if (ev.type === 'test:fail') {
      if (ev.skip) skipped++;
      else if (ev.todo) todo++;
      else if (ev.failureType === 'cancelledByParent' || ev.failureType === 'testTimeoutFailure') cancelled++;
      else failed++;
      const info = inspectErrorInfo(ev.error);
      if (info.hasManifestDrift) hasManifestDrift = true;
      if (info.isInfra) hasInfraError = true;
    }
  }

  const setCheck = analyzeTestSet(events, expectedTestNames);
  const summaryValid = validateSuiteSummary(runReport, expectedTestNames.length, passed, failed, skipped, todo, cancelled);
  const ok =
    normalZeroExit &&
    summaryValid &&
    setCheck.exactUniqueSet &&
    passed === expectedTestNames.length &&
    failed === 0 &&
    skipped === 0 &&
    todo === 0 &&
    cancelled === 0 &&
    !hasManifestDrift &&
    !hasInfraError;

  return {
    passed: ok,
    exitCode: runReport ? runReport.exitCode : -1,
    signal: runReport && runReport.signal != null ? runReport.signal : null,
    suiteSummaryVerified: summaryValid,
    expectedTests: expectedTestNames.length,
    testsPassed: passed,
    testsFailed: failed,
    testsSkipped: skipped,
    testsTodo: todo,
    testsCancelled: cancelled,
    exactUniqueTestSet: setCheck.exactUniqueSet,
    manifestDriftFree: !hasManifestDrift,
    infraErrorFree: !hasInfraError,
  };
}

function scoreMutation(runReport, expectedFailedTest, expectedTestNames = EXPECTED_TEST_NAMES) {
  const events = Array.isArray(runReport && runReport.events) ? runReport.events : [];
  const rawStderr = String((runReport && runReport.stderr) || '');
  const exactAssertionExit = Boolean(runReport && runReport.exitCode === 1 && runReport.signal == null);
  let passed = 0;
  let skipped = 0;
  let todo = 0;
  let cancelled = 0;
  const failures = [];
  let hasManifestDrift = rawStderr.includes('R9_MANIFEST_DRIFT');
  const abnormalStderr = hasAbnormalStderr(rawStderr);
  let hasInfraError = abnormalStderr;

  for (const ev of events) {
    if (ev.type === 'test:pass') {
      if (ev.skip) skipped++;
      else if (ev.todo) todo++;
      else passed++;
    } else if (ev.type === 'test:fail') {
      if (ev.skip) skipped++;
      else if (ev.todo) todo++;
      if (ev.failureType === 'cancelledByParent' || ev.failureType === 'testTimeoutFailure') cancelled++;
      const info = inspectErrorInfo(ev.error);
      if (info.hasManifestDrift) hasManifestDrift = true;
      if (info.isInfra) hasInfraError = true;
      failures.push({
        name: ev.name,
        skip: Boolean(ev.skip),
        todo: Boolean(ev.todo),
        failureType: ev.failureType || null,
        ...info,
      });
    }
  }

  const setCheck = analyzeTestSet(events, expectedTestNames);
  const summaryValid = validateSuiteSummary(runReport, expectedTestNames.length, passed, failures.length, skipped, todo, cancelled);
  const targetFailedAssertion = failures.some(
    f =>
      !f.skip &&
      !f.todo &&
      f.name === expectedFailedTest &&
      f.failureType === 'testCodeFailure' &&
      f.isAssertion === true,
  );
  const allFailuresAreCodeAssertions =
    failures.length >= 1 &&
    failures.every(f => !f.skip && !f.todo && f.failureType === 'testCodeFailure' && f.isAssertion === true);
  const targetPassed = events.some(ev => ev.type === 'test:pass' && ev.name === expectedFailedTest);

  const caught =
    exactAssertionExit &&
    summaryValid &&
    setCheck.exactUniqueSet &&
    !targetPassed &&
    skipped === 0 &&
    todo === 0 &&
    cancelled === 0 &&
    targetFailedAssertion &&
    allFailuresAreCodeAssertions &&
    !hasManifestDrift &&
    !hasInfraError;

  return {
    caught,
    matchedExpectedTest: targetFailedAssertion,
    assertionFailureVerified: targetFailedAssertion && allFailuresAreCodeAssertions,
    suiteSummaryVerified: summaryValid,
    exactUniqueTestSet: setCheck.exactUniqueSet,
    manifestDriftFree: !hasManifestDrift,
    infraErrorFree: !hasInfraError,
    testsPassed: passed,
    testsFailed: failures.length,
    testsSkipped: skipped,
    testsTodo: todo,
    testsCancelled: cancelled,
    exitCode: runReport ? runReport.exitCode : -1,
    signal: runReport && runReport.signal != null ? runReport.signal : null,
  };
}

function runStructuredTestFile(testFilePath) {
  const runnerCode = `
const { run } = require('node:test');
const stream = run({ files: [${JSON.stringify(testFilePath)}], isolation: 'none' });
let passed = 0, failed = 0, skipped = 0, todo = 0, cancelled = 0;
stream.on('test:pass', d => {
  if (d.nesting !== 0) return;
  if (d.skip) skipped++; else if (d.todo) todo++; else passed++;
  process.stdout.write(JSON.stringify({
    type: 'test:pass',
    name: d.name,
    skip: Boolean(d.skip),
    todo: Boolean(d.todo),
  }) + '\\n');
});
stream.on('test:fail', d => {
  if (d.nesting !== 0) return;
  process.exitCode = 1;
  const e = d.details && d.details.error;
  const ft = e && e.failureType ? e.failureType : null;
  if (d.skip) skipped++;
  else if (d.todo) todo++;
  else if (ft === 'cancelledByParent' || ft === 'testTimeoutFailure') cancelled++;
  else failed++;
  const c = e && e.cause;
  process.stdout.write(JSON.stringify({
    type: 'test:fail',
    name: d.name,
    skip: Boolean(d.skip),
    todo: Boolean(d.todo),
    failureType: ft,
    error: e ? {
      name: e.name || null,
      code: e.code || null,
      message: String(e.message || ''),
      cause: c && typeof c === 'object' ? {
        name: c.name || null,
        code: c.code || null,
        message: String(c.message || ''),
      } : null,
    } : null,
  }) + '\\n');
});
stream.on('end', () => {
  process.stdout.write(JSON.stringify({
    type: 'suite:complete',
    total: passed + failed + skipped + todo + cancelled,
    passed,
    failed,
    skipped,
    todo,
    cancelled,
  }) + '\\n');
});
stream.resume();
`;
  const proc = spawnSync(
    process.execPath,
    ['--max-old-space-size=512', '-e', runnerCode],
    { encoding: 'utf8' },
  );
  const events = [];
  let summary = null;
  for (const line of String(proc.stdout || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && (parsed.type === 'test:pass' || parsed.type === 'test:fail')) {
        events.push(parsed);
      } else if (parsed && parsed.type === 'suite:complete') {
        summary = parsed;
      }
    } catch {
      // ignore non-JSON diagnostic lines
    }
  }
  return {
    exitCode: proc.status,
    signal: proc.signal || null,
    events,
    summary,
    stdout: proc.stdout || '',
    stderr: proc.stderr || '',
  };
}

function prepareScratch(scratch, mutation) {
  for (const entry of fs.readdirSync(r9Dir)) {
    let content = fs.readFileSync(path.join(r9Dir, entry), 'utf8');
    if (entry.endsWith('.cjs') && entry !== 'mutation-check.cjs') {
      content = content
        .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r1/g, r1Abs)
        .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r8/g, r8Abs)
        .replace("path.resolve(__dirname, '../../..')", JSON.stringify(rootAbs));
    }
    fs.writeFileSync(path.join(scratch, entry), content, 'utf8');
  }

  if (mutation) {
    const target = path.join(scratch, mutation.file);
    let src = fs.readFileSync(target, 'utf8');
    if (!src.includes(mutation.find)) {
      throw new Error(`MUTATION_TARGET_NOT_FOUND:${mutation.id}`);
    }
    src = src.replace(mutation.find, mutation.replace);
    fs.writeFileSync(target, src, 'utf8');
  }

  const freeze = spawnSync(
    process.execPath,
    [
      '--max-old-space-size=512',
      '-e',
      `const fs = require('node:fs'); const r9 = require(${JSON.stringify(path.join(scratch, 'run-live-eval-r9.cjs'))}); fs.writeFileSync(${JSON.stringify(path.join(scratch, 'manifest.json'))}, JSON.stringify(r9.computeManifest(), null, 2) + '\\n', 'utf8');`,
    ],
    { encoding: 'utf8' },
  );
  if (freeze.status !== 0) {
    throw new Error(`SCRATCH_MANIFEST_FREEZE_FAILED:${freeze.stderr || freeze.stdout}`);
  }
}

function runAllMutations() {
  let baselineResult = null;
  const baselineScratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r9-baseline-'));
  try {
    prepareScratch(baselineScratch, null);
    const report = runStructuredTestFile(path.join(baselineScratch, 'r9.test.cjs'));
    baselineResult = scoreBaseline(report, EXPECTED_TEST_NAMES);
    if (!baselineResult.passed) {
      if (report.stderr) console.error(report.stderr);
      return { baseline: baselineResult, total: mutations.length, caught: 0, results: [] };
    }
  } finally {
    fs.rmSync(baselineScratch, { recursive: true, force: true });
  }

  const results = [];
  for (const m of mutations) {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `sf-v5-r9-mut-${m.id}-`));
    try {
      prepareScratch(scratch, m);
      const report = runStructuredTestFile(path.join(scratch, 'r9.test.cjs'));
      const scored = scoreMutation(report, m.expectedFailedTest, EXPECTED_TEST_NAMES);
      results.push({
        id: m.id,
        file: m.file,
        expectedFailedTest: m.expectedFailedTest,
        ...scored,
      });
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  }

  const caught = results.filter(r => r.caught).length;
  return { baseline: baselineResult, total: results.length, caught, results };
}

if (require.main === module) {
  const out = runAllMutations();
  console.log(JSON.stringify(out, null, 2));
  if (!out.baseline.passed || out.caught !== out.total) process.exitCode = 1;
}

module.exports = {
  EXPECTED_TEST_NAMES,
  EXPECTED_BASELINE_TESTS,
  mutations,
  hasAbnormalStderr,
  inspectErrorInfo,
  analyzeTestSet,
  validateSuiteSummary,
  scoreBaseline,
  scoreMutation,
  runAllMutations,
};
