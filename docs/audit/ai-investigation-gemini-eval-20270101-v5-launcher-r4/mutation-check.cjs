'use strict';
// Behavioral mutation suite for V5 Launcher R4.
// Runs every mutation on a disposable copy in os.tmpdir(); never modifies workspace files.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const r4Dir = __dirname;
const mutations = [
  {
    id: 'M1_drop_redis_busy_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'busy') throw new Error('SHARED_REDIS_CAPACITY_BUSY');",
    replace: '/* mutated */',
  },
  {
    id: 'M2_drop_redis_project_budget_check',
    file: 'shared-capacity-redis.cjs',
    find: "if (status === 'project') throw new Error('SHARED_REDIS_DAILY_BUDGET_EXHAUSTED');",
    replace: '/* mutated */',
  },
  {
    id: 'M3_drop_pre_transport_redis_verifyActive',
    file: 'live-adapter.cjs',
    find: 'await quotaProvider.verifyActive(lease);',
    replace: '/* mutated */',
  },
  {
    id: 'M4_drop_required_redis_url_check',
    file: 'run-live-eval-r4.cjs',
    find: "check(typeof redisUrl === 'string' && redisUrl.trim().length > 0, 'REDIS_SHARED_RESERVATION_REQUIRED');",
    replace: '/* mutated */',
  },
  {
    id: 'M5_drop_actual_AI_INVESTIGATION_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_INVESTIGATION_ENABLED !== 'true', 'APP_INVESTIGATION_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
  },
  {
    id: 'M6_drop_AI_CHAT_LIVE_ENABLED_check',
    file: 'live-preflight.cjs',
    find: "check(env.AI_CHAT_LIVE_ENABLED !== 'true', 'ASSISTANT_LIVE_FLAG_MUST_STAY_OFF');",
    replace: '/* mutated */',
  },
  {
    id: 'M7_drop_dual_file_independent_head_check',
    file: 'external-checkpoint.cjs',
    find: "check(cpChainHead === expectedIndependentHead, 'DUAL_FILE_ROLLBACK_DETECTED');",
    replace: '/* mutated */',
  },
  {
    id: 'M8_bypass_r4_approval_flag',
    file: 'live-preflight.cjs',
    find: "check(auth.r4ReviewApproved === true, 'R4_OWNER_REVIEW_NOT_APPROVED');",
    replace: '/* mutated */',
  },
  {
    id: 'M9_skip_model_availability_check',
    file: 'live-adapter.cjs',
    find: 'await verifyModelAvailability({',
    replace: 'if (false) await verifyModelAvailability({',
  },
  {
    id: 'M10_allow_api_key_in_cli_args',
    file: 'live-preflight.cjs',
    find: "throw new Error('API_KEY_IN_CLI_ARGS_FORBIDDEN');",
    replace: '/* mutated */',
  },
];

const results = [];
for (const m of mutations) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `sf-v5-r4-mut-${m.id}-`));
  try {
    const r1Abs = path.resolve(r4Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r1').replace(/\\/g, '/');
    const r2Abs = path.resolve(r4Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r2').replace(/\\/g, '/');
    const r3Abs = path.resolve(r4Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r3').replace(/\\/g, '/');
    for (const entry of fs.readdirSync(r4Dir)) {
      let content = fs.readFileSync(path.join(r4Dir, entry), 'utf8');
      if (entry.endsWith('.cjs')) {
        content = content
          .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r1/g, r1Abs)
          .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r2/g, r2Abs)
          .replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r3/g, r3Abs);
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
      ['--max-old-space-size=512', '--test', path.join(scratch, 'r4.test.cjs')],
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
