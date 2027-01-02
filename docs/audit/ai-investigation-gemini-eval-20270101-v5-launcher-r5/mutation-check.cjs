'use strict';
// Behavioral mutation suite for V5 Launcher R5.
// Runs every mutation on a disposable copy in os.tmpdir(); never modifies workspace files.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const r5Dir = __dirname;
const mutations = [
  {
    id: 'M1_drop_shared_limit_exceeds_app_cap_resolver',
    file: 'shared-capacity-redis.cjs',
    find: "check(requested <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');",
    replace: '/* mutated */',
  },
  {
    id: 'M2_drop_app_project_limit_max_24_bound',
    file: 'shared-capacity-redis.cjs',
    find: "check(appProjectDailyLimit <= MAX_APP_PROJECT_DAILY_LIMIT, 'APP_PROJECT_DAILY_LIMIT_INVALID');",
    replace: '/* mutated */',
  },
  {
    id: 'M3_drop_provider_shared_limit_exceeds_app_cap',
    file: 'shared-capacity-redis.cjs',
    find: "check(sharedProviderDailyLimit <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');",
    replace: '/* mutated */',
  },
  {
    id: 'M4_drop_redis_busy_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'busy') throw new Error('SHARED_REDIS_CAPACITY_BUSY');",
    replace: '/* mutated */',
  },
  {
    id: 'M5_drop_redis_project_budget_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'project') throw new Error('SHARED_REDIS_DAILY_BUDGET_EXHAUSTED');",
    replace: '/* mutated */',
  },
  {
    id: 'M6_drop_pre_transport_redis_verifyActive',
    file: 'live-adapter.cjs',
    find: 'await quotaProvider.verifyActive(lease);',
    replace: '/* mutated */',
  },
  {
    id: 'M7_drop_required_redis_url_check',
    file: 'run-live-eval-r5.cjs',
    find: "check(typeof redisUrl === 'string' && redisUrl.trim().length > 0, 'REDIS_SHARED_RESERVATION_REQUIRED');",
    replace: '/* mutated */',
  },
  {
    id: 'M8_drop_actual_AI_INVESTIGATION_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_INVESTIGATION_ENABLED !== 'true', 'APP_INVESTIGATION_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
  },
  {
    id: 'M9_drop_AI_CHAT_LIVE_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_CHAT_LIVE_ENABLED !== 'true', 'ASSISTANT_LIVE_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
  },
  {
    id: 'M10_drop_dual_file_independent_head_check',
    file: 'external-checkpoint.cjs',
    find: "check(cpChainHead === expectedIndependentHead, 'DUAL_FILE_ROLLBACK_DETECTED');",
    replace: '/* mutated */',
  },
  {
    id: 'M11_bypass_r5_approval_flag',
    file: 'live-preflight.cjs',
    find: "check(auth.r5ReviewApproved === true, 'R5_OWNER_REVIEW_NOT_APPROVED');",
    replace: '/* mutated */',
  },
  {
    id: 'M12_skip_model_availability_check',
    file: 'live-adapter.cjs',
    find: 'await verifyModelAvailability({',
    replace: 'if (false) await verifyModelAvailability({',
  },
];

const results = [];
for (const m of mutations) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `sf-v5-r5-mut-${m.id}-`));
  try {
    const r1Abs = path.resolve(r5Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r1').replace(/\\/g, '/');
    const r4Abs = path.resolve(r5Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r4').replace(/\\/g, '/');
    const rootAbs = path.resolve(r5Dir, '../../..').replace(/\\/g, '/');
    for (const entry of fs.readdirSync(r5Dir)) {
      let content = fs.readFileSync(path.join(r5Dir, entry), 'utf8');
      if (entry.endsWith('.cjs')) {
        content = content
          .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r1/g, r1Abs)
          .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r4/g, r4Abs)
          .replace("path.resolve(__dirname, '../../..')", JSON.stringify(rootAbs));
      }
      fs.writeFileSync(path.join(scratch, entry), content, 'utf8');
    }

    const target = path.join(scratch, m.file);
    let src = fs.readFileSync(target, 'utf8');
    if (!src.includes(m.find)) {
      throw new Error(`MUTATION_TARGET_NOT_FOUND:${m.id}`);
    }
    src = src.replace(m.find, m.replace);
    fs.writeFileSync(target, src, 'utf8');

    const run = spawnSync(
      process.execPath,
      ['--max-old-space-size=512', '--test', path.join(scratch, 'r5.test.cjs')],
      { encoding: 'utf8' },
    );
    results.push({ id: m.id, file: m.file, caught: run.status !== 0, exitCode: run.status });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

const caught = results.filter(r => r.caught).length;
console.log(JSON.stringify({ total: results.length, caught, results }, null, 2));
if (caught !== results.length) process.exitCode = 1;
