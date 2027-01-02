'use strict';
// Behavioral mutation suite for V5 Launcher R6.
// 1. Proves the unchanged disposable scratch copy passes 100% of r6.test.cjs first (no R6_MANIFEST_DRIFT).
// 2. Runs each mutation on a fresh scratch copy with a re-frozen scratch manifest so verifyR6()
//    does not mask behavioral regressions with R6_MANIFEST_DRIFT.
// 3. Counts a mutation as caught ONLY when its specific intended test fails AND no R6_MANIFEST_DRIFT
//    or SyntaxError occurred.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const r6Dir = __dirname;
const r1Abs = path.resolve(r6Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r1').replace(/\\/g, '/');
const r5Abs = path.resolve(r6Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r5').replace(/\\/g, '/');
const rootAbs = path.resolve(r6Dir, '../../..').replace(/\\/g, '/');

const mutations = [
  {
    id: 'M1_swallow_redis_release_error',
    file: 'shared-capacity-redis.cjs',
    find: "throw new Error('SHARED_REDIS_RELEASE_FAILED');",
    replace: 'return { released: true, lockKey: EVAL_LOCK_KEY };',
    expectedFailedTest: 'R6 halts immediately on Redis release failure or unconfirmed release and blocks review or G2 progress',
  },
  {
    id: 'M2_ignore_unconfirmed_release_count',
    file: 'shared-capacity-redis.cjs',
    find: "check(released === 1, 'SHARED_REDIS_RELEASE_UNCONFIRMED');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 halts immediately on Redis release failure or unconfirmed release and blocks review or G2 progress',
  },
  {
    id: 'M3_advance_to_valid_on_cleanup_failure',
    file: 'live-adapter.cjs',
    find: 'if (!cleanupConfirmed) {\n    code = \'CRITICAL\';',
    replace: 'if (false && !cleanupConfirmed) {\n    code = \'CRITICAL\';',
    expectedFailedTest: 'R6 halts immediately on Redis release failure or unconfirmed release and blocks review or G2 progress',
  },
  {
    id: 'M4_drop_shared_limit_exceeds_app_cap_resolver',
    file: 'shared-capacity-redis.cjs',
    find: "check(requested <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 enforces app AI_CHAT_PROJECT_DAILY_LIMIT cap (1..24) and rejects any higher --shared-daily-limit',
  },
  {
    id: 'M5_drop_app_project_limit_max_24_bound',
    file: 'shared-capacity-redis.cjs',
    find: "check(appProjectDailyLimit <= MAX_APP_PROJECT_DAILY_LIMIT, 'APP_PROJECT_DAILY_LIMIT_INVALID');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 enforces app AI_CHAT_PROJECT_DAILY_LIMIT cap (1..24) and rejects any higher --shared-daily-limit',
  },
  {
    id: 'M6_drop_provider_shared_limit_exceeds_app_cap',
    file: 'shared-capacity-redis.cjs',
    find: "check(sharedProviderDailyLimit <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 enforces app AI_CHAT_PROJECT_DAILY_LIMIT cap (1..24) and rejects any higher --shared-daily-limit',
  },
  {
    id: 'M7_drop_redis_busy_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'busy') throw new Error('SHARED_REDIS_CAPACITY_BUSY');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 coordinates shared Redis quota with Assistant (busy, 24/24 exhausted, 23->24, contention, outage)',
  },
  {
    id: 'M8_drop_redis_project_budget_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'project') throw new Error('SHARED_REDIS_DAILY_BUDGET_EXHAUSTED');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 coordinates shared Redis quota with Assistant (busy, 24/24 exhausted, 23->24, contention, outage)',
  },
  {
    id: 'M9_drop_pre_transport_redis_verifyActive',
    file: 'live-adapter.cjs',
    find: 'await quotaProvider.verifyActive(lease);',
    replace: '/* mutated */',
    expectedFailedTest: 'R6 coordinates shared Redis quota with Assistant (busy, 24/24 exhausted, 23->24, contention, outage)',
  },
  {
    id: 'M10_drop_required_redis_url_check',
    file: 'run-live-eval-r6.cjs',
    find: "check(typeof redisUrl === 'string' && redisUrl.trim().length > 0, 'REDIS_SHARED_RESERVATION_REQUIRED');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 CLI rejects missing Redis reservation, unapproved R6, wrong anchor, and CLI secrets',
  },
  {
    id: 'M11_drop_actual_AI_INVESTIGATION_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_INVESTIGATION_ENABLED !== 'true', 'APP_INVESTIGATION_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true',
  },
  {
    id: 'M12_drop_AI_CHAT_LIVE_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_CHAT_LIVE_ENABLED !== 'true', 'ASSISTANT_LIVE_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true',
  },
  {
    id: 'M13_drop_dual_file_independent_head_check',
    file: 'external-checkpoint.cjs',
    find: "check(cpChainHead === expectedIndependentHead, 'DUAL_FILE_ROLLBACK_DETECTED');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 RESP2 wire codec, custody workflow (--init-run -> --verify-checkpoint), and dual-file rollback detection',
  },
  {
    id: 'M14_bypass_r6_approval_flag',
    file: 'live-preflight.cjs',
    find: "check(auth.r6ReviewApproved === true, 'R6_OWNER_REVIEW_NOT_APPROVED');",
    replace: '/* mutated */',
    expectedFailedTest: 'R6 CLI rejects missing Redis reservation, unapproved R6, wrong anchor, and CLI secrets',
  },
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function prepareScratch(scratch, mutation) {
  for (const entry of fs.readdirSync(r6Dir)) {
    let content = fs.readFileSync(path.join(r6Dir, entry), 'utf8');
    if (entry.endsWith('.cjs')) {
      content = content
        .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r1/g, r1Abs)
        .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r5/g, r5Abs)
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

  // Re-freeze scratch manifest.json so rewritten require paths (and mutated runtime code)
  // pass verifyR6() cleanly instead of falsely failing with R6_MANIFEST_DRIFT.
  const freeze = spawnSync(
    process.execPath,
    [
      '--max-old-space-size=512',
      '-e',
      `const fs = require('node:fs'); const path = require('node:path'); const r6 = require(${JSON.stringify(path.join(scratch, 'run-live-eval-r6.cjs'))}); fs.writeFileSync(${JSON.stringify(path.join(scratch, 'manifest.json'))}, JSON.stringify(r6.computeManifest(), null, 2) + '\\n', 'utf8');`,
    ],
    { encoding: 'utf8' },
  );
  if (freeze.status !== 0) {
    throw new Error(`SCRATCH_MANIFEST_FREEZE_FAILED:${freeze.stderr || freeze.stdout}`);
  }
}

// Step 1: Prove unchanged scratch copy passes 100% of r6.test.cjs.
let baselineResult = null;
{
  const baselineScratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r6-baseline-'));
  try {
    prepareScratch(baselineScratch, null);
    const run = spawnSync(
      process.execPath,
      ['--max-old-space-size=512', '--test', path.join(baselineScratch, 'r6.test.cjs')],
      { encoding: 'utf8' },
    );
    const combined = `${run.stdout || ''}\n${run.stderr || ''}`;
    const passMatch = combined.match(/pass\s+(\d+)/);
    const failMatch = combined.match(/fail\s+(\d+)/);
    baselineResult = {
      passed: run.status === 0 && !combined.includes('R6_MANIFEST_DRIFT') && Number(failMatch ? failMatch[1] : 1) === 0,
      exitCode: run.status,
      testsPassed: passMatch ? Number(passMatch[1]) : 0,
      testsFailed: failMatch ? Number(failMatch[1]) : -1,
    };
    if (!baselineResult.passed) {
      console.error(combined);
      console.log(JSON.stringify({ baseline: baselineResult, total: mutations.length, caught: 0, results: [] }, null, 2));
      process.exit(1);
    }
  } finally {
    fs.rmSync(baselineScratch, { recursive: true, force: true });
  }
}

// Step 2: Run each behavioral mutation and verify its exact intended test fails cleanly.
const results = [];
for (const m of mutations) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `sf-v5-r6-mut-${m.id}-`));
  try {
    prepareScratch(scratch, m);
    const run = spawnSync(
      process.execPath,
      [
        '--max-old-space-size=512',
        '--test',
        `--test-name-pattern=^${escapeRegex(m.expectedFailedTest)}$`,
        path.join(scratch, 'r6.test.cjs'),
      ],
      { encoding: 'utf8' },
    );
    const combined = `${run.stdout || ''}\n${run.stderr || ''}`;
    const manifestDriftFree = !combined.includes('R6_MANIFEST_DRIFT');
    const syntaxFree = !combined.includes('SyntaxError');
    const matchedExpectedTest =
      combined.includes(m.expectedFailedTest) &&
      (/fail\s+1\b/.test(combined) || /✖/.test(combined) || /not ok\b/.test(combined));
    const caught = run.status !== 0 && matchedExpectedTest && manifestDriftFree && syntaxFree;
    results.push({
      id: m.id,
      file: m.file,
      expectedFailedTest: m.expectedFailedTest,
      matchedExpectedTest,
      manifestDriftFree,
      caught,
      exitCode: run.status,
    });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

const caught = results.filter(r => r.caught).length;
console.log(JSON.stringify({ baseline: baselineResult, total: results.length, caught, results }, null, 2));
if (caught !== results.length) process.exitCode = 1;
