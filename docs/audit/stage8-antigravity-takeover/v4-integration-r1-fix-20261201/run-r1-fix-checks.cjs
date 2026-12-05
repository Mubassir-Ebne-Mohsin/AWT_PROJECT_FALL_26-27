const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../../../..');
const p = (f) => path.join(root, f);
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const shaFile = (rel) => sha(fs.readFileSync(p(rel)));

const output = path.join(__dirname, process.argv[2] || 'verification.json');
assert.equal(fs.existsSync(output), false, `Exclusive output already exists: ${output}`);

const run = (args, env = {}) => {
  const r = cp.spawnSync(process.execPath, ['--max-old-space-size=192', ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, error: r.error?.message ?? null };
};

const correctionTest = 'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs';
const r1Test = 'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs';
const suites = [
  'calibration/region-lab/test/timing-r1-core.test.mjs',
  'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r1-harness-v3.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4.test.mjs',
  correctionTest,
  r1Test,
];

const result = {
  date: '2026-12-01',
  kind: 'v4-integration-r1-fix-checkpoint',
  head: 'f22701d',
  status: 'pending',
  tests: null,
  counts: null,
  faults: [],
  fileChecks: [],
  preservation: {},
  sourceInventory: null,
  sourcePins: 0,
  candidateHashes: null,
  nativeWorkloads: false,
  physicalPreflightExecuted: false,
  physicalTimingScreenExecuted: false,
  stage8Complete: false,
};

try {
  // 1. Fresh complete synthetic replay (7 suites, 107 tests, zero native workloads)
  const suite = run(['--test', '--test-concurrency=1', '--test-reporter=tap', ...suites]);
  result.tests = suite;
  assert.equal(suite.status, 0, suite.stdout + suite.stderr);
  const counts = Object.fromEntries(
    ['tests', 'pass', 'fail'].map((k) => [k, Number(suite.stdout.match(new RegExp(`^# ${k} (\\d+)$`, 'm'))?.[1])]),
  );
  result.counts = counts;
  assert.equal(counts.fail, 0);
  assert.equal(counts.pass, counts.tests);
  assert.equal(counts.tests, 107);

  // 2. Deliberate in-memory AssertionError mutations (3 new R1 mutations + 6 prior correction mutations = 9)
  const loader = path.join(__dirname, 'mutant-loader.mjs');
  const identityBlock = [
    '    const existing=this.coordinator.containers.get(opts.scopeId);',
    '    if(',
    '     existing&&',
    '     registeredBinding&&',
    '     info?.scopeId===opts.scopeId&&',
    "     typeof info?.containerId==='string'&&",
    '     existing.containerId===info.containerId&&',
    '     existing.containerId===registeredBinding.containerId&&',
    '     existing.pid===info.pid&&',
    '     existing.pid===registeredBinding.pid&&',
    '     existing.identityToken===registeredBinding.identityToken&&',
    '     info?.rolledBack===true&&',
    '     info?.verified===true&&',
    '     isVerifiedExitProof(info.proof)',
    '    ){',
  ].join('\n');
  const weakScopeOnlyBlock =
    '    if(info?.scopeId===opts.scopeId&&info?.rolledBack===true&&info?.verified===true&&isVerifiedExitProof(info.proof)){';

  const mutations = [
    {
      file: 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
      testFile: r1Test,
      name: 'R1 rollback identity guard reverted to scopeId-only (parent-vs-parent)',
      pattern: 'R1 parent-vs-parent duplicate-scope rollback preserves live job-1',
      from: identityBlock,
      to: weakScopeOnlyBlock,
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
      testFile: r1Test,
      name: 'R1 rollback identity guard reverted to scopeId-only (worker-vs-parent TOCTOU)',
      pattern: 'R1 worker-vs-parent TOCTOU duplicate-scope rollback preserves live parent job',
      from: identityBlock,
      to: weakScopeOnlyBlock,
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
      testFile: r1Test,
      name: 'R1 worker coordinator duplicate-scope precheck removed',
      pattern: 'R1 worker-vs-parent duplicate scope is rejected before broker launch',
      from: '&&!this.coordinator.containers.has(message.scopeId)',
      to: '',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-harness-v4.mjs',
      testFile: correctionTest,
      name: 'cleanup short circuits after lock refusal',
      pattern: 'lock refusal still closes',
      from: 'try{await session.beginCleanup(opts.cleanupDeadlineEpochMs);}catch(error){if(!session.faults.includes(error.message))session.faults.push(error.message);}',
      to: 'await session.beginCleanup(opts.cleanupDeadlineEpochMs);',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
      testFile: correctionTest,
      name: 'clean rollback retains busy slot',
      pattern: 'verified assign rollback releases',
      from: 'if(launchReserved&&!owned.has(message.scopeId)&&!this.coordinator.containers.has(message.scopeId)&&this.backend.unresolvedRollbacks.length===unresolvedBefore)inFlight=false;',
      to: '/* injected fault: busy slot never reset */',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
      testFile: correctionTest,
      name: 'verified rollback keeps ghost coordinator entry',
      pattern: 'resume rollback removes verified ghost',
      from: 'this.coordinator.unregisterVerified(opts.scopeId,info.proof);',
      to: '/* injected fault: verified ghost retained */',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
      testFile: correctionTest,
      name: 'truncated output accepted',
      pattern: 'truncated output invalidates',
      from: "ensure(value?.outputBudgetExceeded!==true,'QUERY_OUTPUT_BUDGET');",
      to: '/* injected fault: output marker ignored */',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
      testFile: correctionTest,
      name: 'query deadline no longer capped',
      pattern: 'absolute per-query caps',
      from: 'return Math.min(...cutoffs);',
      to: 'return requested;',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
      testFile: correctionTest,
      name: 'valid foreign container mismatch accepted',
      pattern: 'foreign container request with valid',
      from: "ensure(entry&&entry.containerId===message.containerId,'RESOURCE_NOT_OWNER');",
      to: '/* injected fault: container mismatch ignored */',
    },
  ];

  for (const m of mutations) {
    const rawSrc = fs.readFileSync(p(m.file), 'utf8');
    // Normalize CRLF for matching while preserving exact mutation fidelity
    const normalized = rawSrc.replace(/\r\n/g, '\n');
    assert.ok(normalized.includes(m.from), `Mutation target missing: ${m.name}`);
    const mutant = normalized.replaceAll(m.from, m.to);
    const r = run(
      ['--import', pathToFileURL(loader).href, '--test', '--test-reporter=tap', `--test-name-pattern=${m.pattern}`, m.testFile],
      {
        STRESSFORGE_MUTANT_URL: pathToFileURL(p(m.file)).href,
        STRESSFORGE_MUTANT_DEFLATE: zlib.deflateSync(Buffer.from(mutant)).toString('base64'),
      },
    );
    const caught = r.status === 1 && /AssertionError|ERR_ASSERTION/.test(r.stdout + r.stderr);
    result.faults.push({ name: m.name, caught, ...r });
    assert.equal(caught, true, `${m.name}: ${r.stdout}${r.stderr}`);
  }

  // 3. Syntax & scoped ESLint checks on all changed/new ESM files
  const esmFiles = [
    'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
    'calibration/region-lab/lib/timing-r1-harness-v4.mjs',
    r1Test,
  ];
  const { Linter } = require(p('nest-boilerplate/nest-boilerplate/node_modules/eslint'));
  const lint = new Linter();
  for (const file of esmFiles) {
    const syntax = run(['--check', file]);
    const messages = lint.verify(
      fs.readFileSync(p(file), 'utf8'),
      [
        {
          files: ['**/*.mjs'],
          languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: Object.fromEntries(
              ['process', 'Buffer', 'URL', 'setTimeout', 'clearTimeout', 'structuredClone'].map((k) => [k, 'readonly']),
            ),
          },
          rules: {
            'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
            'no-undef': 'error',
            'no-unreachable': 'error',
            'no-dupe-keys': 'error',
          },
        },
      ],
      { filename: file },
    );
    result.fileChecks.push({ file, syntax: syntax.status, lint: messages });
    assert.equal(syntax.status, 0, `${file} syntax check failed`);
    assert.equal(messages.length, 0, `${file} lint errors: ${JSON.stringify(messages)}`);
  }

  // 4. Preservation checks (64 prior frozen + 6 original baseline archives + Codex correction artifacts + R1 pre-edit snapshots + Antigravity reviews + deferred receipt)
  const priorBaseline = JSON.parse(
    fs.readFileSync(p('docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/baseline.json'), 'utf8'),
  );
  for (const [f, h] of Object.entries(priorBaseline.preservation)) {
    assert.equal(shaFile(f), h, `Prior preservation mismatch: ${f}`);
  }
  for (const [f, entry] of Object.entries(priorBaseline.archived)) {
    assert.equal(shaFile(entry.copy), entry.sha256, `Archived original baseline mismatch: ${entry.copy}`);
    if (!esmFiles.includes(f)) {
      assert.equal(shaFile(f), entry.sha256, `Unchanged V4 file drifted: ${f}`);
    }
  }

  const additionalPreserved = {
    'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs':
      '525e43548122e813160e95f9cab22d0d758313346962d398c4b69997fd001b1d',
    'docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/verification-v3.json':
      'ca8b6fd29265f7037a18c754879cc14c6fb3f43ccfe65302a554a49151101cd8',
    'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/baseline/01-timing-r1-integration-v4.mjs':
      'f74fe593d6e25dbe1f21455384801d3f492c5f03c1f2aef1019694be86b5edeb',
    'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/baseline/02-timing-r1-harness-v4.mjs':
      '47d128b07cde0f64059ac991e23e7172bcbb424bd80927858820d8a928b38f1e',
    'docs/ANTIGRAVITY-V4-INTEGRATION-INDEPENDENT-REVIEW.md':
      'd337a065a3aff6c65318ebe4259e92de118dedd909239097380f2bf2213afeb0',
    'docs/audit/antigravity-v4-integration-independent-review-20261201/review-evidence.json':
      'b0ce0d816f335e05b1dd63f87598952e4c62a66bebf308135dfeea443a4e1e08',
    'docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW.md':
      '5ce4d1908ac711eee66240c6a017a59d34a39542a0141a775a4c278513335b7a',
    'docs/audit/antigravity-v4-correction-rereview-20261201/rereview-evidence.json':
      '3257587c0ecc8a60b81ea9f6af5732341ec7fae677c2af6ca01beb6fbb2721a8',
  };
  for (const [f, h] of Object.entries(additionalPreserved)) {
    assert.equal(shaFile(f), h, `Additional preservation mismatch: ${f}`);
  }

  const timingReceipt = JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1.json'), 'utf8'));
  assert.equal(timingReceipt.measurementExecution, 'deferred_pending_separate_authorization');
  assert.equal(timingReceipt.attemptsAuthorized, 0);
  assert.equal(timingReceipt.attemptConsumed, false);

  result.preservation = {
    priorFrozenHashes: Object.keys(priorBaseline.preservation).length,
    originalArchivedFiles: Object.keys(priorBaseline.archived).length,
    r1PreEditBaselineSnapshots: 2,
    additionalPreservedArtifacts: Object.keys(additionalPreserved).length,
    existingTestsUnchanged: true,
    timingReceiptDeferred: {
      measurementExecution: timingReceipt.measurementExecution,
      attemptsAuthorized: timingReceipt.attemptsAuthorized,
      attemptConsumed: timingReceipt.attemptConsumed,
    },
  };

  // 5. Capture live 39-file source inventory via ESM helper
  const invProc = run([
    '--input-type=module',
    '-e',
    "import {timingSourcesV4} from './calibration/region-lab/lib/timing-r1-harness-v4.mjs'; console.log(JSON.stringify(timingSourcesV4()));",
  ]);
  assert.equal(invProc.status, 0, invProc.stderr);
  const inventory = JSON.parse(invProc.stdout);
  result.sourceInventory = inventory;
  result.sourcePins = Object.keys(inventory).length;
  assert.equal(result.sourcePins, 39);

  result.candidateHashes = Object.fromEntries(
    [
      ...esmFiles,
      'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/run-r1-fix-checks.cjs',
      'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/mutant-loader.mjs',
    ].map((f) => [f, shaFile(f)]),
  );

  result.status = 'passed';
} catch (error) {
  result.status = 'failed';
  result.error = { name: error.name, message: error.message };
  process.exitCode = 1;
}

fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify({
    status: result.status,
    counts: result.counts,
    faultsCaught: result.faults.filter((f) => f.caught).length,
    faultsTotal: result.faults.length,
    sourcePins: result.sourcePins,
    candidateHashes: result.candidateHashes,
    error: result.error ?? null,
    output,
  }),
);
