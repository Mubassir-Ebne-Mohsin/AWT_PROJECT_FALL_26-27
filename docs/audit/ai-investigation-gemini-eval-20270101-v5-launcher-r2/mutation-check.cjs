'use strict';
// Behavioral mutation suite for V5 Launcher R2.
// Runs every mutation on a disposable copy in os.tmpdir(); never modifies workspace files.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const r2Dir = __dirname;
const mutations = [
  {
    id: 'M1_bypass_r2_approval_flag',
    file: 'live-preflight.cjs',
    find: "check(auth.r2ReviewApproved === true, 'R2_OWNER_REVIEW_NOT_APPROVED');",
    replace: '/* mutated */',
  },
  {
    id: 'M2_drop_external_checkpoint_rollback_check',
    file: 'external-checkpoint.cjs',
    find: "check(state.seal === cpState.last.ledgerSeal, 'LEDGER_ROLLBACK_DETECTED');",
    replace: '/* mutated */',
    all: true,
  },
  {
    id: 'M3_skip_model_availability_check',
    file: 'live-adapter.cjs',
    find: 'await verifyModelAvailability({',
    replace: 'if (false) await verifyModelAvailability({',
  },
  {
    id: 'M4_skip_shared_assistant_capacity_check',
    file: 'live-preflight.cjs',
    find: "check(Number.isSafeInteger(capacity.assistantInFlight) && capacity.assistantInFlight === 0, 'ASSISTANT_CONCURRENT_REQUEST_ACTIVE');",
    replace: '/* mutated */',
  },
  {
    id: 'M5_allow_billing_linked_attestation',
    file: 'live-preflight.cjs',
    find: "check(attestation.billingLinked === false, 'BILLING_LINKED_REFUSED');",
    replace: '/* mutated */',
  },
  {
    id: 'M6_allow_api_key_in_cli_args',
    file: 'live-preflight.cjs',
    find: "throw new Error('API_KEY_IN_CLI_ARGS_FORBIDDEN');",
    replace: '/* mutated */',
  },
];

const results = [];
for (const m of mutations) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `sf-v5-r2-mut-${m.id}-`));
  try {
    // Copy R2 files into disposable directory and rewrite relative R1 require path to absolute path.
    const r1Abs = path.resolve(r2Dir, '..', 'ai-investigation-gemini-eval-20270101-v5-launcher-r1').replace(/\\/g, '/');
    for (const entry of fs.readdirSync(r2Dir)) {
      let content = fs.readFileSync(path.join(r2Dir, entry), 'utf8');
      if (entry.endsWith('.cjs')) {
        content = content.replace(/\.\.\/ai-investigation-gemini-eval-20270101-v5-launcher-r1/g, r1Abs);
      }
      fs.writeFileSync(path.join(scratch, entry), content, 'utf8');
    }

    const target = path.join(scratch, m.file);
    let src = fs.readFileSync(target, 'utf8');
    if (!src.includes(m.find)) {
      throw new Error(`MUTATION_TARGET_NOT_FOUND:${m.id}`);
    }
    src = m.all ? src.split(m.find).join(m.replace) : src.replace(m.find, m.replace);
    fs.writeFileSync(target, src, 'utf8');

    const run = spawnSync(
      process.execPath,
      ['--max-old-space-size=512', '--test', path.join(scratch, 'r2.test.cjs')],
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
