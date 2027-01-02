'use strict';
// Structured behavioral mutation suite for V5 Launcher R8.
// Closes R7 Finding 6:
//   1. Requires normal runner exit (Number.isInteger(exitCode), signal == null;
//      exitCode === 0 for baseline, exitCode > 0 for mutation — rejects exitCode: null).
//   2. Requires exact unique set equality against EXPECTED_TEST_NAMES (rejects duplicate
//      test names like 13 copies of one passing name, missing tests, or extra tests).
//   3. Checks ev.skip and ev.todo across BOTH test:pass and test:fail events and requires
//      zero skipped, zero todo, zero cancelled, zero R8_MANIFEST_DRIFT, and zero infra errors.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const r8Dir = __dirname;
const r1Abs = path.resolve(r8Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r1').replace(/\\/g, '/');
const r7Abs = path.resolve(r8Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r7').replace(/\\/g, '/');
const rootAbs = path.resolve(r8Dir, '../../..').replace(/\\/g, '/');

const EXPECTED_TEST_NAMES = [
  'R8 verify-only preserves V5 packet and R1-R7 untouched with r8ReviewApproved false',
  'R8 halts on cleanup errors including null-prototype rejections, releases lease independently, and awaits post-acquire setup',
  'R8 binds unique runId/initHead, requires persistent Redis run anchor + independent durable consumed log, and blocks rollback replay',
  'R8 durably records DISPATCH_ENTER before model probe, halts on probe/acquire failure, and blocks resuming interrupted dispatches',
  'R8 rechecks UTC day, remaining transport window, lifecycle deadline, and abort signal at final fetch boundary with zero generations',
  'R8 validates every supplied Redis URL against app target/DB 0 and rejects malformed Lua daily counters',
  'R8 mutation-check scorer requires normal exit, exact unique test name set, and zero skip/todo/cancelled/infra failures',
  'R8 coordinates shared Redis quota with Assistant (busy, exhausted, contention, outage) and skips model probe when halted',
  'R8 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true',
  'R8 RESP2 wire codec, custody workflow (--init-run -> --verify-checkpoint), and dual-file rollback detection',
  'R8 CLI rejects unverified quota config, unapproved R8, wrong anchor, and CLI secrets',
  'R8 blocks dispatch on 2027-01-01 UTC and enforces scheduled UTC dates',
  'R8 rejects billing-linked, non-free-tier, missing privacy consent, Redis reset, or stale attestation',
  'R8 happy path completes G1 -> AWAITING_REVIEW -> human review -> READY and records consumed log + Redis anchor',
  'R8 verify-only confirms Assistant ChatQuota lock coordination remains intact in backend source',
];

const EXPECTED_BASELINE_TESTS = EXPECTED_TEST_NAMES.length;

const INFRA_ERROR_CODES = new Set([
  'MODULE_NOT_FOUND',
  'ERR_MODULE_NOT_FOUND',
  'ERR_REQUIRE_ESM',
  'ENOENT',
]);

const INFRA_ERROR_NAMES = new Set([
  'SyntaxError',
  'ReferenceError',
]);

const mutations = [
  {
    id: 'M1_drop_fetch_boundary_utc_day_check',
    file: 'live-adapter.cjs',
    find: "failBoundary(day(t0) === scheduledDate, 'WRONG_UTC_DAY_AT_FETCH_BOUNDARY');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[4],
  },
  {
    id: 'M2_drop_fetch_boundary_transport_window_check',
    file: 'live-adapter.cjs',
    find: "failBoundary(remainingUtcDayMs(t0) > transportDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_FETCH_BOUNDARY');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[4],
  },
  {
    id: 'M3_drop_fetch_boundary_abort_check',
    file: 'live-adapter.cjs',
    find: "failBoundary(!(signal && signal.aborted) && !(init && init.signal && init.signal.aborted), 'ABORTED_BEFORE_FETCH');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[4],
  },
  {
    id: 'M4_do_not_await_post_acquire_setup',
    file: 'live-adapter.cjs',
    find: 'await Promise.resolve(_onPostAcquireSetup());',
    replace: '{ const p = Promise.resolve(_onPostAcquireSetup()); p.catch(() => {}); }',
    expectedFailedTest: EXPECTED_TEST_NAMES[1],
  },
  {
    id: 'M5_throw_on_null_proto_in_destroy_cleanup',
    file: 'live-adapter.cjs',
    find: "cleanupCodes.push('DESTROY_HOOK_FAILED');",
    replace: "cleanupCodes.push(String(Object.create(null)));",
    expectedFailedTest: EXPECTED_TEST_NAMES[1],
  },
  {
    id: 'M6_swallow_redis_release_error',
    file: 'shared-capacity-redis.cjs',
    find: "throw new Error('SHARED_REDIS_RELEASE_FAILED');",
    replace: 'return { released: true, lockKey: EVAL_LOCK_KEY };',
    expectedFailedTest: EXPECTED_TEST_NAMES[1],
  },
  {
    id: 'M7_ignore_unconfirmed_release_count',
    file: 'shared-capacity-redis.cjs',
    find: "check(released === 1, 'SHARED_REDIS_RELEASE_UNCONFIRMED');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[1],
  },
  {
    id: 'M8_drop_dispatching_phase_block_on_resume',
    file: 'live-adapter.cjs',
    find: "if (prior.phase === 'DISPATCHING') {\n    throw new Error('INTERRUPTED_DISPATCH_REQUIRES_RECONCILIATION');\n  }\n  check(prior.phase === 'RESERVED'",
    replace: "/* mutated */\n  check(prior.phase === 'RESERVED' || prior.phase === 'DISPATCHING'",
    expectedFailedTest: EXPECTED_TEST_NAMES[3],
  },
  {
    id: 'M9_drop_pre_probe_durable_consumed_log_check',
    file: 'live-adapter.cjs',
    find: "const consumedBefore = readConsumedLog(consumedLogPath, EXPECTED_PACKET_SHA256, prior.runId, prior.initHead);\n  check(!consumedBefore.consumedCases.has(caseId), 'CASE_ALREADY_CONSUMED_IN_DURABLE_LOG');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[2],
  },
  {
    id: 'M10_drop_redis_run_anchor_missing_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'run_anchor_missing') throw new Error('REDIS_RUN_ANCHOR_MISSING');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[2],
  },
  {
    id: 'M11_drop_durable_redis_case_consumed_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'case_consumed') throw new Error('CASE_ALREADY_CONSUMED_IN_SHARED_STORE');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[2],
  },
  {
    id: 'M12_skip_validating_env_redis_url_when_cli_url_present',
    file: 'shared-capacity-redis.cjs',
    find: "if (env && env.REDIS_URL !== undefined && env.REDIS_URL !== null && String(env.REDIS_URL).trim() !== '') {\n    suppliedUrls.push(String(env.REDIS_URL).trim());\n  }",
    replace: "if (suppliedUrls.length === 0 && env && env.REDIS_URL) { suppliedUrls.push(String(env.REDIS_URL).trim()); }",
    expectedFailedTest: EXPECTED_TEST_NAMES[5],
  },
  {
    id: 'M13_drop_malformed_lua_counter_rejection',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'malformed_counter') throw new Error('REDIS_DAILY_COUNTER_MALFORMED');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[5],
  },
  {
    id: 'M14_drop_explicit_app_daily_limit_requirement',
    file: 'shared-capacity-redis.cjs',
    find: "check(\n    rawEnvLimit !== undefined && rawEnvLimit !== null && String(rawEnvLimit).trim() !== '',\n    'APP_PROJECT_DAILY_LIMIT_UNVERIFIED',\n  );",
    replace: 'const _bypass = rawEnvLimit;',
    expectedFailedTest: EXPECTED_TEST_NAMES[5],
  },
  {
    id: 'M15_drop_authorization_run_id_binding',
    file: 'live-preflight.cjs',
    find: "check(auth.boundRunId === expectedRunId, 'AUTHORIZATION_RUN_ID_MISMATCH');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[2],
  },
  {
    id: 'M16_drop_actual_AI_INVESTIGATION_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_INVESTIGATION_ENABLED !== 'true', 'APP_INVESTIGATION_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[8],
  },
  {
    id: 'M17_drop_dual_file_independent_head_check',
    file: 'external-checkpoint.cjs',
    find: "check(cpChainHead === expectedIndependentHead, 'DUAL_FILE_ROLLBACK_DETECTED');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[9],
  },
  {
    id: 'M18_bypass_r8_approval_flag',
    file: 'live-preflight.cjs',
    find: "check(auth.r8ReviewApproved === true, 'R8_OWNER_REVIEW_NOT_APPROVED');",
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[10],
  },
  {
    id: 'M19_drop_pre_transport_redis_verifyActive',
    file: 'live-adapter.cjs',
    find: 'await quotaProvider.verifyActive(lease);',
    replace: '/* mutated */',
    expectedFailedTest: EXPECTED_TEST_NAMES[7],
  },
  {
    id: 'M20_accept_null_exit_code_in_scoreMutation',
    file: 'mutation-check.cjs',
    find: [
      'const normalNonZeroExit =',
      'Boolean(runReport && Number.isInteger(runReport.exitCode) && runReport.exitCode > 0 && runReport.signal == null);',
    ].join(' '),
    replace: 'const normalNonZeroExit = Boolean(runReport && runReport.exitCode !== 0);',
    expectedFailedTest: EXPECTED_TEST_NAMES[6],
  },
];

function inspectErrorInfo(errObj) {
  if (!errObj || typeof errObj !== 'object') {
    return { isAssertion: false, isInfra: true, hasManifestDrift: false, errorName: null, errorCode: null, message: '' };
  }
  const cause = errObj.cause && typeof errObj.cause === 'object' ? errObj.cause : errObj;
  const errorName = cause.name || errObj.name || null;
  const errorCode = cause.code || errObj.code || null;
  const message = String(cause.message || errObj.message || '');
  const fullText = `${errObj.message || ''} ${message}`;
  const hasManifestDrift = fullText.includes('R8_MANIFEST_DRIFT');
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

function scoreBaseline(runReport, expectedTestNames = EXPECTED_TEST_NAMES) {
  const events = Array.isArray(runReport && runReport.events) ? runReport.events : [];
  const rawStderr = String((runReport && runReport.stderr) || '');
  const normalZeroExit = Boolean(
    runReport &&
    Number.isInteger(runReport.exitCode) &&
    runReport.exitCode === 0 &&
    runReport.signal == null,
  );
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let todo = 0;
  let cancelled = 0;
  let hasManifestDrift = rawStderr.includes('R8_MANIFEST_DRIFT');
  let hasInfraError = /Cannot find module|MODULE_NOT_FOUND|SyntaxError/.test(rawStderr);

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
  const ok =
    normalZeroExit &&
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
  const normalNonZeroExit = Boolean(runReport && Number.isInteger(runReport.exitCode) && runReport.exitCode > 0 && runReport.signal == null);
  let passed = 0;
  let skipped = 0;
  let todo = 0;
  let cancelled = 0;
  const failures = [];
  let hasManifestDrift = rawStderr.includes('R8_MANIFEST_DRIFT');
  let hasInfraError = /Cannot find module|MODULE_NOT_FOUND|SyntaxError/.test(rawStderr);

  for (const ev of events) {
    if (ev.type === 'test:pass') {
      if (ev.skip) skipped++;
      else if (ev.todo) todo++;
      else passed++;
    } else if (ev.type === 'test:fail') {
      if (ev.skip) skipped++;
      if (ev.todo) todo++;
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
    normalNonZeroExit &&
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
stream.on('test:pass', d => {
  if (d.nesting !== 0) return;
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
stream.resume();
`;
  const proc = spawnSync(
    process.execPath,
    ['--max-old-space-size=512', '-e', runnerCode],
    { encoding: 'utf8' },
  );
  const events = [];
  for (const line of String(proc.stdout || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && (parsed.type === 'test:pass' || parsed.type === 'test:fail')) {
        events.push(parsed);
      }
    } catch {
      // ignore non-JSON diagnostic lines
    }
  }
  return {
    exitCode: proc.status,
    signal: proc.signal || null,
    events,
    stdout: proc.stdout || '',
    stderr: proc.stderr || '',
  };
}

function prepareScratch(scratch, mutation) {
  for (const entry of fs.readdirSync(r8Dir)) {
    let content = fs.readFileSync(path.join(r8Dir, entry), 'utf8');
    if (entry.endsWith('.cjs') && entry !== 'mutation-check.cjs') {
      content = content
        .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r1/g, r1Abs)
        .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r7/g, r7Abs)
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
      `const fs = require('node:fs'); const r8 = require(${JSON.stringify(path.join(scratch, 'run-live-eval-r8.cjs'))}); fs.writeFileSync(${JSON.stringify(path.join(scratch, 'manifest.json'))}, JSON.stringify(r8.computeManifest(), null, 2) + '\\n', 'utf8');`,
    ],
    { encoding: 'utf8' },
  );
  if (freeze.status !== 0) {
    throw new Error(`SCRATCH_MANIFEST_FREEZE_FAILED:${freeze.stderr || freeze.stdout}`);
  }
}

function runAllMutations() {
  let baselineResult = null;
  const baselineScratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r8-baseline-'));
  try {
    prepareScratch(baselineScratch, null);
    const report = runStructuredTestFile(path.join(baselineScratch, 'r8.test.cjs'));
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
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `sf-v5-r8-mut-${m.id}-`));
    try {
      prepareScratch(scratch, m);
      const report = runStructuredTestFile(path.join(scratch, 'r8.test.cjs'));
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
  inspectErrorInfo,
  analyzeTestSet,
  scoreBaseline,
  scoreMutation,
  runAllMutations,
};
