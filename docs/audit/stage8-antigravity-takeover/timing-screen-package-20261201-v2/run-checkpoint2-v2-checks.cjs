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
assert.equal(fs.existsSync(output), false, `Exclusive verification output already exists: ${output}`);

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

const bindingTest = 'calibration/region-lab/test/timing-r1-package-binding-v4.test.mjs';
const suites = [
  'calibration/region-lab/test/timing-r1-core.test.mjs',
  'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r1-harness-v3.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs',
  bindingTest,
];

const pkgRel = 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json';

const result = {
  date: '2026-12-01',
  kind: 'checkpoint2-v2-package-binding-verification',
  head: 'f22701d',
  status: 'pending',
  packageFile: pkgRel,
  packageSha256: null,
  tests: null,
  counts: null,
  faults: [],
  fileChecks: [],
  cliFailClosedChecks: null,
  preservation: {},
  sourcePins: 0,
  finalSourceInventorySha256: null,
  candidateHashes: null,
  nativeWorkloads: false,
  physicalPreflightExecuted: false,
  physicalTimingScreenExecuted: false,
  stage8Complete: false,
};

try {
  // 1. Verify v2 package JSON exists and matches live 44-file timingSourcesV4()
  assert.equal(fs.existsSync(p(pkgRel)), true, 'v2 package JSON must exist before verification');
  const pkgSha = shaFile(pkgRel);
  const pkg = JSON.parse(fs.readFileSync(p(pkgRel), 'utf8'));
  result.packageSha256 = pkgSha;
  assert.equal(pkg.executable, false);
  assert.equal(pkg.isApprovalReceipt, false);
  assert.equal(pkg.authorizesPhysicalPreflight, false);
  assert.equal(pkg.authorizesMeasurement, false);
  assert.equal(pkg.attemptsAuthorized, 0);

  const invProc = run([
    '--input-type=module',
    '-e',
    "import {timingSourcesV4} from './calibration/region-lab/lib/timing-r1-harness-v4.mjs'; import {hash} from './calibration/region-lab/lib/timing-r1-core.mjs'; const s=timingSourcesV4(); console.log(JSON.stringify({count:Object.keys(s).length,sha:hash(s),sources:s}));",
  ]);
  assert.equal(invProc.status, 0, invProc.stderr);
  const liveInv = JSON.parse(invProc.stdout);
  assert.equal(liveInv.count, 44);
  assert.deepEqual(pkg.finalSourcePins, liveInv.sources);
  assert.equal(pkg.finalSourceInventorySha256, liveInv.sha);
  result.sourcePins = liveInv.count;
  result.finalSourceInventorySha256 = liveInv.sha;

  // 2. Fresh complete synthetic replay (8 suites, 115 tests, zero native workloads)
  const suite = run(['--test', '--test-concurrency=1', '--test-reporter=tap', ...suites]);
  result.tests = suite;
  assert.equal(suite.status, 0, suite.stdout + suite.stderr);
  const counts = Object.fromEntries(
    ['tests', 'pass', 'fail'].map((k) => [k, Number(suite.stdout.match(new RegExp(`^# ${k} (\\d+)$`, 'm'))?.[1])]),
  );
  result.counts = counts;
  assert.equal(counts.fail, 0);
  assert.equal(counts.pass, counts.tests);
  assert.equal(counts.tests, 115);

  // 3. Deliberate in-memory AssertionError mutations (6 runtime binding faults)
  const loader = path.join(__dirname, 'mutant-loader.mjs');
  const mutations = [
    {
      file: 'calibration/region-lab/lib/timing-r1-harness-v4.mjs',
      name: 'harness bypasses pre-native package binding guard on preflight and campaign',
      pattern: 'Codex counterexample rejected before broker.start',
      from: 'return verifyApprovedTimingPackageV4({allowlist:TIMING_SOURCE_ALLOWLIST_V4,sources:timingSourcesV4,...opts});',
      to: 'return {packageSha256:null,finalSourceInventorySha256:null,approvedRunId:opts.runId??null};',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-package-binding-v4.mjs',
      name: 'package SHA-256 mismatch check bypassed',
      pattern: 'Codex counterexample rejected before broker.start',
      from: "ensure(actualPackageSha256 === receipt.packageSha256, 'APPROVED_PACKAGE_SHA_MISMATCH');",
      to: '/* injected fault: package sha check bypassed */',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-package-binding-v4.mjs',
      name: 'per-file source pin verification bypassed',
      pattern: 'single-file source drift between approved package and live disk fails closed',
      from: "pkgPins[rel] === liveSources[rel],",
      to: 'true,',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-package-binding-v4.mjs',
      name: 'approved runId check bypassed',
      pattern: 'wrong requested runId fails closed before broker.start',
      from: [
        '  if (requireRunId) {',
        "    ensure(typeof runId === 'string' && runId === receipt.approvedRunId, 'APPROVED_RUN_ID_MISMATCH');",
        '  } else if (runId !== null) {',
        "    ensure(runId === receipt.approvedRunId, 'APPROVED_RUN_ID_MISMATCH');",
        '  }',
      ].join('\n'),
      to: '  /* injected fault: runId binding bypassed */',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-package-binding-v4.mjs',
      name: 'pre-start authoritative ledger conflict check bypassed',
      pattern: 'conflicting readable ledger, corrupt ledger, and conflicting run directory fail closed',
      from: "ensure(!state.ledgerExists, 'ATTEMPT_ALREADY_CONSUMED');",
      to: '/* injected fault: pre-start ledger conflict bypassed */',
    },
    {
      file: 'calibration/region-lab/lib/timing-r1-package-binding-v4.mjs',
      name: 'package unchanged limits verification bypassed',
      pattern: 'tampered package broker binary, plan hash, or relaxed limits fail closed',
      from: "ensure(hash(pkg.unchangedLimits) === hash(spec.limits), 'APPROVED_LIMITS_MISMATCH');",
      to: '/* injected fault: limits verification bypassed */',
    },
  ];

  for (const m of mutations) {
    const normalized = fs.readFileSync(p(m.file), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(normalized.includes(m.from), `Mutation target missing: ${m.name}`);
    const mutant = normalized.replaceAll(m.from, m.to);
    const r = run(
      ['--import', pathToFileURL(loader).href, '--test', '--test-reporter=tap', `--test-name-pattern=${m.pattern}`, bindingTest],
      {
        STRESSFORGE_MUTANT_URL: pathToFileURL(p(m.file)).href,
        STRESSFORGE_MUTANT_DEFLATE: zlib.deflateSync(Buffer.from(mutant)).toString('base64'),
      },
    );
    const caught = r.status === 1 && /AssertionError|ERR_ASSERTION/.test(r.stdout + r.stderr);
    result.faults.push({ name: m.name, caught, ...r });
    assert.equal(caught, true, `${m.name}: ${r.stdout}${r.stderr}`);
  }

  // 4. Syntax & scoped ESLint checks on changed/new ESM files
  const esmFiles = [
    'calibration/region-lab/lib/timing-r1-package-binding-v4.mjs',
    'calibration/region-lab/lib/timing-r1-harness-v4.mjs',
    bindingTest,
    'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/build-v2-package.mjs',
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
              ['process', 'Buffer', 'URL', 'setTimeout', 'clearTimeout', 'structuredClone', 'console'].map((k) => [k, 'readonly']),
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

  // 5. Live CLI deferred-receipt fail-closed checks (zero consumption)
  const cliPre = run(['calibration/region-lab/timing-feasibility-v4.mjs', '--preflight']);
  const cliPreJson = JSON.parse(cliPre.stdout.trim());
  assert.equal(cliPre.status, 2);
  assert.match(cliPreJson.error, /PHYSICAL_NOT_AUTHORIZED/);
  assert.equal(cliPreJson.allowed, false);
  assert.equal(cliPreJson.ledgerExists, false);
  assert.equal(cliPreJson.attemptConsumed, false);

  const cliMeas = run(['calibration/region-lab/timing-feasibility-v4.mjs', '--measure', 'timing-r1-20261201-screen1']);
  const cliMeasJson = JSON.parse(cliMeas.stdout.trim());
  assert.equal(cliMeas.status, 2);
  assert.match(cliMeasJson.error, /PHYSICAL_NOT_AUTHORIZED/);
  assert.equal(cliMeasJson.allowed, false);
  assert.equal(cliMeasJson.ledgerExists, false);
  assert.equal(cliMeasJson.attemptConsumed, false);
  assert.equal(cliMeasJson.runDirectory, null);
  result.cliFailClosedChecks = {
    preflight: { status: cliPre.status, parsed: cliPreJson },
    measure: { status: cliMeas.status, parsed: cliMeasJson },
  };

  // 6. Preservation checks (64 prior frozen + v1 package + Checkpoint 1/2 reviews + pre-edit baselines + unchanged integration/CLI + deferred receipt)
  const priorBaseline = JSON.parse(
    fs.readFileSync(p('docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/baseline.json'), 'utf8'),
  );
  for (const [f, h] of Object.entries(priorBaseline.preservation)) {
    assert.equal(shaFile(f), h, `Prior preservation mismatch: ${f}`);
  }
  const preservedHistorical = {
    'calibration/region-lab/lib/timing-r1-integration-v4.mjs': '2644c7f7c9036999764e06693cc5a5db1b22ed2313d14b098af4dc7b4696231b',
    'calibration/region-lab/timing-feasibility-v4.mjs': '809095c9a7fe58b38334953d347bec898a6dac675c40e4e7e94a90a26b3ce778',
    'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs': '9fd019fa89ba1504d9f69bf19ccae9e70296b6f817b768ffbbbae603d195c400',
    'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/verification-v2.json':
      'f04751aff0dee2919e81b8b768da0290143952e5e221e9e862ed1344eb536468',
    'docs/CODEX-STAGE8-CHECKPOINT1-REVIEW-2026-12-01.md': '28d1e93e7ea24ade22050b91b6c061e0c98031a8cec4fe932b1f7cd6a5baa87a',
    'docs/CODEX-STAGE8-CHECKPOINT2-REVIEW-2026-12-01.md': '90b83d3ebc33ca38254796f91d770f54fda32267d22da5323cf4b9d1b728d3b5',
    'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/timing-r1-v4-final-package-20261201.json':
      '2e0636de871083af822ddd546514c7ad0f69e533159eadb2b35fa5dc29439fc1',
    'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/package-verification.json':
      'e9fce868484aa71cccd04bbded009cc90bc04a7395ec18c4ff6bdadc0ac309a9',
    'docs/REGION-LAB-TIMING-R1-FINAL-PACKAGE-2026-12-01.md': 'da48b9f717ee29489e41b2d12235d8f5e55fd5cc6a9d0da4b57efdaac3b8dce2',
    'docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json':
      '020c8430d6af2fa58d2e10de8e46e9d2654e4c372f17627a2c4d0f0ee582b298',
    'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/baseline/01-timing-r1-harness-v4.mjs':
      '0d23c3087ee2402f0fa5198f6c8ac17f99271d70fb1c43fceb5864e55947735d',
    'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/baseline/02-timing-feasibility-v4.mjs':
      '809095c9a7fe58b38334953d347bec898a6dac675c40e4e7e94a90a26b3ce778',
  };
  for (const [f, h] of Object.entries(preservedHistorical)) {
    assert.equal(shaFile(f), h, `Historical artifact drifted: ${f}`);
  }

  const timingReceipt = JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1.json'), 'utf8'));
  assert.equal(timingReceipt.measurementExecution, 'deferred_pending_separate_authorization');
  assert.equal(timingReceipt.attemptsAuthorized, 0);
  assert.equal(timingReceipt.attemptConsumed, false);

  result.preservation = {
    priorFrozenHashes: Object.keys(priorBaseline.preservation).length,
    historicalArtifactsVerified: Object.keys(preservedHistorical).length,
    existingTestsUnchanged: true,
    timingReceiptDeferred: {
      measurementExecution: timingReceipt.measurementExecution,
      attemptsAuthorized: timingReceipt.attemptsAuthorized,
      attemptConsumed: timingReceipt.attemptConsumed,
    },
  };

  result.candidateHashes = Object.fromEntries(
    [
      ...esmFiles,
      'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/run-checkpoint2-v2-checks.cjs',
      'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/mutant-loader.mjs',
      pkgRel,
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
  JSON.stringify(
    {
      status: result.status,
      packageSha256: result.packageSha256,
      sourcePins: result.sourcePins,
      finalSourceInventorySha256: result.finalSourceInventorySha256,
      counts: result.counts,
      faultsCaught: result.faults.filter((f) => f.caught).length,
      faultsTotal: result.faults.length,
      error: result.error ?? null,
    },
    null,
    2,
  ),
);
