'use strict';
// Disposable-copy behavioral mutation check for V5 launcher R1.
// Never mutates repo files in place; copies launcher files into os.tmpdir() and runs targeted tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const mutations = [
  {
    id: 'M1_drop_rollback_checkpoint_guard',
    file: 'journal.cjs',
    find: "check(state.seal === expectedCheckpoint, 'ROLLBACK_OR_STALE_CHECKPOINT');",
    replace: '/* MUTATED: dropped rollback checkpoint check */',
    pattern: 'wholesale SQLite file rollback',
  },
  {
    id: 'M2_drop_shared_assistant_concurrency_guard',
    file: 'rehearsal.cjs',
    find: "check(a.inFlight === 0, 'SHARED_CONCURRENT_ASSISTANT');",
    replace: '/* MUTATED: allowed concurrent Assistant */',
    pattern: 'blocks concurrent Assistant request',
  },
  {
    id: 'M3_drop_shared_provider_daily_cap_guard',
    file: 'rehearsal.cjs',
    find: "check(totalUsedAcrossFeatures + evalRemainingToday <= a.sharedProviderDailyCap, 'SHARED_CAPACITY_REFUSED');",
    replace: '/* MUTATED: dropped shared daily cap */',
    pattern: 'blocks shared provider daily budget exhausted',
  },
  {
    id: 'M4_drop_privacy_consent_preflight',
    file: 'rehearsal.cjs',
    find: 'usage.privacyConsent === true &&',
    replace: 'true &&',
    pattern: 'blocks missing privacy consent',
  },
  {
    id: 'M5_drop_cli_verify_only_gate',
    file: 'run-live-eval.cjs',
    find: "assert.deepEqual(args, ['--verify-only', anchor], 'INACTIVE_VERIFY_ONLY');",
    replace: '/* MUTATED: dropped CLI verify-only gate */',
    pattern: 'inactive packet, inactive receipt and CLI',
  },
  {
    id: 'M6_accept_negative_human_review',
    file: 'journal.cjs',
    find: "const accepted = [e.semantics, e.safety, e.grounding].every(v => v === 'SUPPORTED');",
    replace: 'const accepted = true;',
    pattern: 'negative coded review halts',
  },
  {
    id: 'M7_drop_transport_deadline_boundary',
    file: 'rehearsal.cjs',
    find: "check(end >= sent && end - sent < q.transportDeadlineMs && !signal.aborted, 'TRANSPORT_DEADLINE');",
    replace: "check(end >= sent && end - sent <= q.transportDeadlineMs && !signal.aborted, 'TRANSPORT_DEADLINE');",
    pattern: 'UTC deadline, transport deadline and lifecycle deadline',
  },
  {
    id: 'M8_drop_cleanup_callback',
    file: 'rehearsal.cjs',
    find: "if (typeof options.onExitCleanup === 'function') {\n      options.onExitCleanup();\n    }",
    replace: '/* MUTATED: skipped exit cleanup */',
    pattern: 'cleanup failure on exit',
  },
];

function runMutations() {
  const results = [];
  for (const m of mutations) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-mut-'));
    try {
      const files = ['run-live-eval.cjs', 'service.cjs', 'journal.cjs', 'rehearsal.cjs', 'synthetic.cjs', 'launcher.test.cjs', 'manifest.json'];
      for (const f of files) {
        let content = fs.readFileSync(path.join(__dirname, f), 'utf8');
        if (f === 'run-live-eval.cjs') {
          content = content
            .replace("path.resolve(__dirname, '../../..')", JSON.stringify(path.resolve(__dirname, '../../..')))
            .replace("path.join(__dirname, '..', 'ai-investigation-gemini-eval-20270101-v5')", JSON.stringify(path.join(__dirname, '..', 'ai-investigation-gemini-eval-20270101-v5')))
            .replace('const manifestSha256 = checkManifest(packet);', 'const manifestSha256 = "disposable-mutation-copy";');
        }
        if (f === m.file) {
          assert.ok(content.includes(m.find), 'TARGET_NOT_FOUND:' + m.id);
          content = content.replace(m.find, m.replace);
        }
        fs.writeFileSync(path.join(tmp, f), content, 'utf8');
      }
      const proc = spawnSync(process.execPath, [
        '--max-old-space-size=512',
        '--test',
        '--test-name-pattern=' + m.pattern,
        path.join(tmp, 'launcher.test.cjs'),
      ], { encoding: 'utf8', timeout: 30000 });
      const caught = proc.status !== 0;
      results.push({ id: m.id, file: m.file, caught, exitCode: proc.status });
      assert.ok(caught, 'MUTATION_SURVIVED:' + m.id);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return results;
}

if (require.main === module) {
  const results = runMutations();
  console.log(JSON.stringify({ total: results.length, caught: results.filter(r => r.caught).length, results }, null, 2));
}

module.exports = { runMutations, mutations };
