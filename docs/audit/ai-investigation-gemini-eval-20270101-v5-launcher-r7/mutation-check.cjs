'use strict';
// Structured behavioral mutation suite for V5 Launcher R7.
// Closes R6 Finding 4:
//   1. Runs node:test programmatically (`run()`) in an isolated child process and collects
//      structured JSON events (never regex-parsing human text output).
//   2. Baseline gate (`scoreBaseline`) requires EXACTLY EXPECTED_BASELINE_TESTS passes,
//      0 failed, 0 skipped, 0 todo, 0 cancelled, exitCode === 0, zero R7_MANIFEST_DRIFT,
//      and zero infrastructure errors.
//   3. Per-mutation gate (`scoreMutation`) requires passed === 0, skipped === 0, todo === 0,
//      failed === 1, exact name === expectedFailedTest, failureType === 'testCodeFailure',
//      and an AssertionError / ERR_ASSERTION cause (rejecting MODULE_NOT_FOUND, SyntaxError,
//      teardown/hook failures, R7_MANIFEST_DRIFT, and unrelated failures).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const r7Dir = __dirname;
const r1Abs = path.resolve(r7Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r1').replace(/\\/g, '/');
const r6Abs = path.resolve(r7Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r6').replace(/\\/g, '/');
const rootAbs = path.resolve(r7Dir, '../../..').replace(/\\/g, '/');

const EXPECTED_BASELINE_TESTS = 13;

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
    id: 'M1_swallow_redis_release_error',
    file: 'shared-capacity-redis.cjs',
    find: "throw new Error('SHARED_REDIS_RELEASE_FAILED');",
    replace: 'return { released: true, lockKey: EVAL_LOCK_KEY };',
    expectedFailedTest: 'R7 halts on Redis release failure, unconfirmed release, rejected hook promises, falsy throws, and post-acquire setup errors',
  },
  {
    id: 'M2_ignore_unconfirmed_release_count',
    file: 'shared-capacity-redis.cjs',
    find: "check(released === 1, 'SHARED_REDIS_RELEASE_UNCONFIRMED');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 halts on Redis release failure, unconfirmed release, rejected hook promises, falsy throws, and post-acquire setup errors',
  },
  {
    id: 'M3_do_not_await_onModuleDestroy',
    file: 'live-adapter.cjs',
    find: 'if (service) await Promise.resolve(service.onModuleDestroy());',
    replace: 'if (service) { const p = Promise.resolve(service.onModuleDestroy()); p.catch(() => {}); }',
    expectedFailedTest: 'R7 halts on Redis release failure, unconfirmed release, rejected hook promises, falsy throws, and post-acquire setup errors',
  },
  {
    id: 'M4_do_not_await_onExitCleanup',
    file: 'live-adapter.cjs',
    find: 'await Promise.resolve(onExitCleanup());',
    replace: '{ const p = Promise.resolve(onExitCleanup()); p.catch(() => {}); }',
    expectedFailedTest: 'R7 halts on Redis release failure, unconfirmed release, rejected hook promises, falsy throws, and post-acquire setup errors',
  },
  {
    id: 'M5_use_truthy_error_check_instead_of_boolean',
    file: 'live-adapter.cjs',
    find: 'const cleanupConfirmed = !cleanupFailed;',
    replace: 'const cleanupConfirmed = cleanupErrorMessage === null || cleanupErrorMessage === "null";',
    expectedFailedTest: 'R7 halts on Redis release failure, unconfirmed release, rejected hook promises, falsy throws, and post-acquire setup errors',
  },
  {
    id: 'M6_drop_authorization_run_id_binding',
    file: 'live-preflight.cjs',
    find: "check(auth.boundRunId === expectedRunId, 'AUTHORIZATION_RUN_ID_MISMATCH');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 binds unique runId/initHead, requires two-phase reservation confirmation, and blocks replay after dual-file rollback',
  },
  {
    id: 'M7_allow_dispatch_without_confirmed_reservation',
    file: 'live-adapter.cjs',
    find: "check(prior.phase === 'RESERVED', 'RESERVATION_NOT_CONFIRMED_BEFORE_DISPATCH');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 binds unique runId/initHead, requires two-phase reservation confirmation, and blocks replay after dual-file rollback',
  },
  {
    id: 'M8_drop_durable_redis_case_consumed_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'case_consumed') throw new Error('CASE_ALREADY_CONSUMED_IN_SHARED_STORE');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 binds unique runId/initHead, requires two-phase reservation confirmation, and blocks replay after dual-file rollback',
  },
  {
    id: 'M9_drop_admission_utc_window_check',
    file: 'live-adapter.cjs',
    find: "check(remainingUtcDayMs(nowStart) > q.requestLifecycleDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 refuses admission with insufficient UTC-day window and rechecks UTC day immediately before transport',
  },
  {
    id: 'M10_drop_transport_utc_window_recheck',
    file: 'live-adapter.cjs',
    find: "check(remainingUtcDayMs(sent) > q.transportDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_TRANSPORT');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 refuses admission with insufficient UTC-day window and rechecks UTC day immediately before transport',
  },
  {
    id: 'M11_drop_explicit_app_daily_limit_requirement',
    file: 'shared-capacity-redis.cjs',
    find: "check(\n    rawEnvLimit !== undefined && rawEnvLimit !== null && String(rawEnvLimit).trim() !== '',\n    'APP_PROJECT_DAILY_LIMIT_UNVERIFIED',\n  );",
    replace: 'const _bypass = rawEnvLimit;',
    expectedFailedTest: 'R7 requires verified agreement on app project daily cap and Redis instance/DB with no silent default',
  },
  {
    id: 'M12_drop_redis_db_zero_check',
    file: 'shared-capacity-redis.cjs',
    find: "check(db === APP_REDIS_DB_INDEX, 'REDIS_DB_MISMATCH');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 requires verified agreement on app project daily cap and Redis instance/DB with no silent default',
  },
  {
    id: 'M13_drop_redis_target_agreement_check',
    file: 'shared-capacity-redis.cjs',
    find: "check(\n      parsedUrl.host === appRedis.host &&\n      parsedUrl.port === appRedis.port &&\n      parsedUrl.tls === appRedis.tls &&\n      parsedUrl.db === appRedis.db,\n      'REDIS_TARGET_MISMATCH',\n    );",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 requires verified agreement on app project daily cap and Redis instance/DB with no silent default',
  },
  {
    id: 'M14_drop_shared_limit_exceeds_app_cap',
    file: 'shared-capacity-redis.cjs',
    find: "check(requested <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 requires verified agreement on app project daily cap and Redis instance/DB with no silent default',
  },
  {
    id: 'M15_drop_actual_AI_INVESTIGATION_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_INVESTIGATION_ENABLED !== 'true', 'APP_INVESTIGATION_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true',
  },
  {
    id: 'M16_drop_dual_file_independent_head_check',
    file: 'external-checkpoint.cjs',
    find: "check(cpChainHead === expectedIndependentHead, 'DUAL_FILE_ROLLBACK_DETECTED');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 RESP2 wire codec, custody workflow (--init-run -> --verify-checkpoint), and dual-file rollback detection',
  },
  {
    id: 'M17_bypass_r7_approval_flag',
    file: 'live-preflight.cjs',
    find: "check(auth.r7ReviewApproved === true, 'R7_OWNER_REVIEW_NOT_APPROVED');",
    replace: '/* mutated */',
    expectedFailedTest: 'R7 CLI rejects unverified quota config, unapproved R7, wrong anchor, and CLI secrets',
  },
  {
    id: 'M18_drop_pre_transport_redis_verifyActive',
    file: 'live-adapter.cjs',
    find: 'await quotaProvider.verifyActive(lease);',
    replace: '/* mutated */',
    expectedFailedTest: 'R7 coordinates shared Redis quota with Assistant (busy, exhausted, contention, outage) and skips model probe when halted',
  },
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
  const hasManifestDrift = fullText.includes('R7_MANIFEST_DRIFT');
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

function scoreBaseline(runReport, expectedTests = EXPECTED_BASELINE_TESTS) {
  const events = Array.isArray(runReport && runReport.events) ? runReport.events : [];
  const rawStderr = String((runReport && runReport.stderr) || '');
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let todo = 0;
  let cancelled = 0;
  let hasManifestDrift = rawStderr.includes('R7_MANIFEST_DRIFT');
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

  const ok =
    runReport &&
    runReport.exitCode === 0 &&
    passed === expectedTests &&
    failed === 0 &&
    skipped === 0 &&
    todo === 0 &&
    cancelled === 0 &&
    !hasManifestDrift &&
    !hasInfraError;

  return {
    passed: ok,
    exitCode: runReport ? runReport.exitCode : -1,
    expectedTests,
    testsPassed: passed,
    testsFailed: failed,
    testsSkipped: skipped,
    testsTodo: todo,
    testsCancelled: cancelled,
    manifestDriftFree: !hasManifestDrift,
    infraErrorFree: !hasInfraError,
  };
}

function scoreMutation(runReport, expectedFailedTest) {
  const events = Array.isArray(runReport && runReport.events) ? runReport.events : [];
  const rawStderr = String((runReport && runReport.stderr) || '');
  let passed = 0;
  let skipped = 0;
  let todo = 0;
  const failures = [];
  let hasManifestDrift = rawStderr.includes('R7_MANIFEST_DRIFT');
  let hasInfraError = /Cannot find module|MODULE_NOT_FOUND|SyntaxError/.test(rawStderr);

  for (const ev of events) {
    if (ev.type === 'test:pass') {
      if (ev.skip) skipped++;
      else if (ev.todo) todo++;
      else passed++;
    } else if (ev.type === 'test:fail') {
      const info = inspectErrorInfo(ev.error);
      if (info.hasManifestDrift) hasManifestDrift = true;
      if (info.isInfra) hasInfraError = true;
      failures.push({
        name: ev.name,
        failureType: ev.failureType || null,
        ...info,
      });
    }
  }

  const targetFailedAssertion = failures.some(
    f => f.name === expectedFailedTest && f.failureType === 'testCodeFailure' && f.isAssertion === true,
  );
  const allFailuresAreCodeAssertions =
    failures.length >= 1 &&
    failures.every(f => f.failureType === 'testCodeFailure' && f.isAssertion === true);
  const targetPassed = events.some(ev => ev.type === 'test:pass' && ev.name === expectedFailedTest);

  const caught =
    Boolean(runReport && runReport.exitCode !== 0) &&
    !targetPassed &&
    skipped === 0 &&
    todo === 0 &&
    targetFailedAssertion &&
    allFailuresAreCodeAssertions &&
    !hasManifestDrift &&
    !hasInfraError;

  return {
    caught,
    matchedExpectedTest: targetFailedAssertion,
    assertionFailureVerified: targetFailedAssertion && allFailuresAreCodeAssertions,
    manifestDriftFree: !hasManifestDrift,
    infraErrorFree: !hasInfraError,
    testsPassed: passed,
    testsFailed: failures.length,
    testsSkipped: skipped,
    exitCode: runReport ? runReport.exitCode : -1,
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
    events,
    stdout: proc.stdout || '',
    stderr: proc.stderr || '',
  };
}

function prepareScratch(scratch, mutation) {
  for (const entry of fs.readdirSync(r7Dir)) {
    let content = fs.readFileSync(path.join(r7Dir, entry), 'utf8');
    if (entry.endsWith('.cjs') && entry !== 'mutation-check.cjs') {
      content = content
        .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r1/g, r1Abs)
        .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r6/g, r6Abs)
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
      `const fs = require('node:fs'); const r7 = require(${JSON.stringify(path.join(scratch, 'run-live-eval-r7.cjs'))}); fs.writeFileSync(${JSON.stringify(path.join(scratch, 'manifest.json'))}, JSON.stringify(r7.computeManifest(), null, 2) + '\\n', 'utf8');`,
    ],
    { encoding: 'utf8' },
  );
  if (freeze.status !== 0) {
    throw new Error(`SCRATCH_MANIFEST_FREEZE_FAILED:${freeze.stderr || freeze.stdout}`);
  }
}

function runAllMutations() {
  // Step 1: Prove unchanged scratch copy passes EXACTLY EXPECTED_BASELINE_TESTS with zero skips.
  let baselineResult = null;
  const baselineScratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r7-baseline-'));
  try {
    prepareScratch(baselineScratch, null);
    const report = runStructuredTestFile(path.join(baselineScratch, 'r7.test.cjs'));
    baselineResult = scoreBaseline(report, EXPECTED_BASELINE_TESTS);
    if (!baselineResult.passed) {
      if (report.stderr) console.error(report.stderr);
      return { baseline: baselineResult, total: mutations.length, caught: 0, results: [] };
    }
  } finally {
    fs.rmSync(baselineScratch, { recursive: true, force: true });
  }

  // Step 2: Run each behavioral mutation and verify its exact intended assertion fails cleanly.
  const results = [];
  for (const m of mutations) {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `sf-v5-r7-mut-${m.id}-`));
    try {
      prepareScratch(scratch, m);
      const report = runStructuredTestFile(path.join(scratch, 'r7.test.cjs'), m.expectedFailedTest);
      const scored = scoreMutation(report, m.expectedFailedTest);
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
  EXPECTED_BASELINE_TESTS,
  mutations,
  inspectErrorInfo,
  scoreBaseline,
  scoreMutation,
  runAllMutations,
};
