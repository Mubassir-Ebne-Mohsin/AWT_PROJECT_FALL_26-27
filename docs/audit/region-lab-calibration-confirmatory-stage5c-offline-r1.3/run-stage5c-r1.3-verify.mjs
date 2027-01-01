// Stage 5C R1.3 sequential offline verifier.
// Enforces unchanged 180/30/120 s limits, --max-old-space-size=256, concurrency 1, strict TAP
// (reusing exec-r1-p14/verifier-gate.mjs), full 44-mutant behavioral report, CLI --verify-only &
// inactive fail-closed checks, and complete preservation of Stage 5C R1, R1.1, R1.2, Qual R1, Qual R2,
// R1-R3 runs, P12, P14, exec-r2/r3-p14, Stage 5A R1..R1.2-live, r1.4/, stage5-prep-r1/, Stage 2A/2B/3,
// Design R10, V6 DLL, native/, and Stage 8/9.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VERIFIER_LIMITS, evaluateSuiteResult } from '../region-lab-calibration-confirmatory-exec-r1-p14/verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const S5C_R1_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1');
const S5C_R1_REPORT = path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-STAGE5C-OFFLINE-R1.md');
const S5C_R1_1_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1.1');
const S5C_R1_1_REPORT = path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-STAGE5C-OFFLINE-R1.1.md');
const S5C_R1_2_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1.2');
const S5C_R1_2_REPORT = path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-STAGE5C-OFFLINE-R1.2.md');
const S5C_QUAL_R1_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5c-qual-r1');
const S5C_QUAL_R2_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5c-qual-r2');
const P12_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
const P14_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14');
const EXEC_R2_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r2-p14');
const EXEC_R3_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r3-p14');
const R14_DIR = path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4');
const S5_PREP_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1');
const S5A_R1_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1');
const S5A_R11_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.1');
const S5A_R11_LIVE_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.1-live');
const S5A_R12_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2');
const S5A_R12_LIVE_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2-live');
const CONF_R1_DIR = path.join(S5A_R1_DIR, 'runs/confirmatory-r1');
const CONF_R2_DIR = path.join(S5A_R11_LIVE_DIR, 'runs/confirmatory-r2');
const CONF_R3_DIR = path.join(S5A_R12_LIVE_DIR, 'runs/confirmatory-r3');

const EXPECTED_TESTS = 21;
const P12_EXPECTED_PACKET_SHA = 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c';

const EXPECTED_S5C_R1 = {
  'stage5c-offline-slot-core.mjs': '75413b821c7763b74ce20da0258abd270d461faebc36f174a32a7834b94840b9',
  'stage5c-offline-runner.mjs': '6adad32404712d638c6bc4626d203c7661a701916dfd375ed2d00e44058f046f',
  'stage5c-offline-r1.test.mjs': '18dc3ecab949882c228b460a2c2183248463630182c25353621e431744acc24c',
  'mutation-check-stage5c-r1.mjs': 'ad0501855d74cd8832920c298a6e66eef9823769ed5e00cc6b8dde4923b1b2eb',
  'run-stage5c-r1-verify.mjs': '2a49c4c65fc765724067d6a6f9ffa4704f07c17a0a7d718cc36086546375f841',
  'stage5c-offline-r1.tap': '0a2400b48a3d346d6aa78285dc7aacc1896e4c1366f2f3b0bed08d204eec8740',
  'mutations-stage5c-r1.json': '49c79be4226a7f06b8ff480e2f4402f45ff340a1c8d24442297177c4d40d84c8',
  'mutations-stage5c-r1-run1.json': '55dad4c0c9097c4b8c2dd4853f0e6abe2ff19c7a93cecc696a7473cce3b487da',
  'verification.json': '2ef94b69a8c50bf83ef34e7ae2fc8afbafa94cfd81d3c7c28e567642bea9d618',
};

const EXPECTED_S5C_R1_1 = {
  'stage5c-offline-slot-core.mjs': 'd7e3c5aa5b9f84e6917886050bd48aa330222f9722f922505e9f78a3c13464bc',
  'stage5c-offline-runner.mjs': '8f8f23c772406319ee2b74604914e12ffef99f81c2679a72ecbae487fcc1087c',
  'stage5c-offline-r1.1.test.mjs': '3b56717b59794d58e240e41644b094639349ad3915178e6bcac312fbd2734e6f',
  'mutation-check-stage5c-r1.1.mjs': '08d0a17cb7b4bc0d3662d483c4327d34d9224f1b6b70b6d322319bee119887cf',
  'run-stage5c-r1.1-verify.mjs': 'e4f28b0e790057ca3a5acf58aa5162dbf4ce33f771668b8da693570b61344eca',
  'stage5c-offline-r1.1.tap': 'e2d7269d078b25656876063186c4e70ac9763ae1465579b7d921f2b65a478e25',
  'mutations-stage5c-r1.1.json': '3c041a61a4007cba952b76ed44e25a8fcc05bec880d6b8534e276106e5ab8de1',
  'mutations-stage5c-r1.1-run1.json': '62dd893993735cbba5becfabd0e26771cac7618af9fb965366f1cbda1e869f37',
  'verification.json': 'b44da6a0138d96a828a6b122326e061d0aa63746c0dbcf0e4095df5958dd3578',
};

const EXPECTED_S5C_R1_2 = {
  'mutation-check-stage5c-r1.2.mjs': '136c9b5cc23d4fcbdbc10bb7a199630d2433d5db3d3338007537013486113d33',
  'mutations-stage5c-r1.2.json': '4c35ee7e8038c9ead98b980b176407536255c8f62fa6cdf6103da8e7302c766d',
  'run-stage5c-r1.2-verify.mjs': '983e90b98eaee0cae394d30ac97feab143278dfb090f7dd2db10a2bee6043722',
  'stage5c-offline-r1.2.tap': '60f12e0660bad4d862731045b0238b5ae2297896a495c9abfdf2f85beeb6b492',
  'stage5c-offline-r1.2.test.mjs': 'f12c0a2295ce8660dc1a21021915ac32af3bc693ecfa65d232e03b2058ef9a1d',
  'stage5c-offline-runner.mjs': '35601c0a9bf37fb7f8d82f79403b687800bc0f940a49e5ed2ebce19c633f4c77',
  'stage5c-offline-slot-core.mjs': '77d7e6ec0a169fc205a8b8fe34cf4413e1b723c10db41274e3eb20f7f0dc56ce',
  'verification.json': 'cc827a0e982294a401745bbde2b06b806e3cb04774155038cc1253424fd0cdcb',
};

const EXPECTED_QUAL_R1 = {
  'attempt.stage5c-qual.json': '44af45e78ea025ddfe57d21fc3e70ecf245c2fbd97521b28a46504a963d00908',
  'run-stage5c-qual-probe.mjs': 'cbfd0834886213d5449f5d22a0d639e3afe0e0fe13ff4a0898c26e62995ad450',
  'stage5c-qual-lib.mjs': 'c987c34b8d7047a99571971026925055b6c08b8e97b3b4321a87d600203491e9',
  'stage5c-qual-r1.test.mjs': 'b9fb46e3c791e89528f1e8aa30b7a91bf9deb669cd207033d8b96ede87e7a733',
  'stage5c-qual-result.json': '826984b352a0c3953f55d6eb85c2b65718a0c1b05da0eb3bff63432f25b6b283',
};

const EXPECTED_QUAL_R2 = {
  'attempt.stage5c-qual-r2.json': '36d075954fffc881697e9b967ea7c8bfe14b35d4984b4c28f100a3fa7056b76e',
  'run-stage5c-qual-probe-r2.mjs': 'b2cbf32ed3c7e74aab0649ebaba6f47872e4a2ad6f1739373dccd4ba3770d899',
  'stage5-offline-worker-r2.mjs': 'bf2a60581cc93ed75a2c1899f617c6e32cdd9ad9297f6d43f45edf299300251b',
  'stage5c-qual-r2-result.json': '6bb765f6affd54241d952e1775e72c8c37157a3f67deb126b246199356f02348',
  'stage5c-qual-r2.test.mjs': '0c857d8944b713be91611c34d14ce18e79a8e8a7fbff164f4c15a758fd1a587b',
  'v2-pretranspiled-binding.mjs': 'c566bbc4e0e7cb4362a0c0062a81bf00a66ae7d0e7c6a7b08aaf8cb353433a2f',
  'v2-transpiled-bundle.mjs': '44fdd02411b4df83cb0eb0f49d0053f547d0262c994941f6f46af84a91b759c6',
};

const EXPECTED_R3_ATTEMPTS = {
  'attempt.fit-1.json': '88abc3621f3ee20f9786182624c66637b72fb2c11ddc1aa69e254f1aeebe692a',
  'attempt.fit-2.json': 'eb0df34abda7a5193495b61db7bbc9d6d7a07cc0b63dbdcb2ccb031cd869d197',
  'attempt.heldout-1.json': '04ea9a415fb7540c2266226bba0ba10aa897f326f4a4c4a15ed126e55bab0b04',
  'attempt.heldout-2.json': '7a67dafa67a36cdc038513381f10aaa137e2361208d3f562ef712514bfbbf227',
  'attempt.heldout-3.json': '9f32e4a43bd0a30413dc90b5f8b1e6ab7a3b67f70f2bffe0fa11de4a30adf015',
};

const EXPECTED_R3_SUMMARIES = {
  'batch-fit-1.summary.json': '9a06eb0f6b1d0b7334da077eb3f2ab5645d83730abfc5e809bd70c1458547920',
  'batch-fit-2.summary.json': '92180e81923547c6c3f17c2d8d0addda32762a8348d94a924da4c52c1ca15e70',
  'batch-heldout-1.summary.json': '94677b1b094bfd9bf4c4a40eb9ee89fdfad33306abfa8e89ac00623ad29ba3d1',
  'batch-heldout-2.summary.json': '3a24f5456a5c1bd73b77dc99e90824b3bff5d77810523555254b145b6805a62f',
  'batch-heldout-3.summary.json': '21f71be40330bc061d35c6236b2b0a4b6486ff52a6db8c72c8832bad1b263436',
};

const EXPECTED_R3_PROPOSALS = {
  'continuation.fit-1-to-fit-2.proposal.json': '25d3254a32e0bcb1e96ddb7001e973dbe3bf3b7b5ad055401b73129bd247825c',
  'continuation.fit-2-to-heldout-1.proposal.json': 'e9f6396563eda17f1d168cc07c2b91cc023d78fbdbdfcdd4fc39c6a6fecbbb21',
  'continuation.heldout-1-to-heldout-2.proposal.json': '2ef2aa04a9283dce9b53e78469699eb297065bd6f72c34a4fef767d3e4ed95fe',
  'continuation.heldout-2-to-heldout-3.proposal.json': '01a3a91e1c5814e27002d0286feafc2108c83ba8d034fdf4d847ea6347b13e5c',
  'continuation.heldout-3-to-offline.proposal.json': '79a9eb022f7eb0c46242ddb50864dcda5e67859fa9669c88322712e032bf5d6d',
};

const EXPECTED_EXEC_R3 = {
  'packet.json': '8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0',
  'approval.confirmatory.json': 'b1cfef52fc1de1ed84fe4928ed68d7356adf1f2aeed60ac45ebd58d50a31f4ff',
  'continuation.heldout-3-to-offline.json': 'c8db23487209e7293d803996234314dc63cea17c868296a2b824b24783f698b4',
  'continuation.offline-1-to-offline-2.json': 'f3919618a68a177d08307ca46312d0079924fdfcbf82a099a2035d88a2ef1459',
};

const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function checkHashMap(baseDir, expectedMap, prefix, failures) {
  let matched = 0;
  for (const [name, expectedSha] of Object.entries(expectedMap)) {
    const full = path.join(baseDir, name);
    if (fs.existsSync(full) && sha(full) === expectedSha) matched += 1;
    else failures.push(`${prefix}:${name}`);
  }
  return { matched, total: Object.keys(expectedMap).length };
}

function runTapSuite({ name, testPath, tapFile, expectedTests, timeoutMs }) {
  const t0 = performance.now();
  const proc = spawnSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, '--test', '--test-isolation=none', '--test-concurrency=1', '--test-reporter=tap', testPath],
    { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
  );
  const parentElapsedMs = Math.round((performance.now() - t0) * 1000) / 1000;
  const tapText = String(proc.stdout ?? '').replace(/\r\n/g, '\n');
  fs.writeFileSync(path.join(HERE, tapFile), tapText, 'utf8');
  return evaluateSuiteResult({
    name,
    exitCode: typeof proc.status === 'number' ? proc.status : null,
    signal: proc.signal ?? null,
    errorCode: proc.error?.code ?? null,
    parentElapsedMs,
    maxTimeoutMs: timeoutMs,
    expectedTests,
    tapText,
  });
}

async function runPreservation() {
  const failures = [];

  // Stage 5C R1 & R1.1 preserved untouched.
  const s5cR1 = checkHashMap(S5C_R1_DIR, EXPECTED_S5C_R1, 'STAGE5C_R1_DRIFT', failures);
  const s5cR1ReportOk = fs.existsSync(S5C_R1_REPORT) &&
    sha(S5C_R1_REPORT) === '58cf9ad4746be92a9ba0eecb6b3b03b90a008eeb1fed709a94cdee5c15ca5618';
  if (!s5cR1ReportOk) failures.push('STAGE5C_R1_REPORT_DRIFT');
  const s5cR1_1 = checkHashMap(S5C_R1_1_DIR, EXPECTED_S5C_R1_1, 'STAGE5C_R1_1_DRIFT', failures);
  const s5cR1_1ReportOk = fs.existsSync(S5C_R1_1_REPORT);
  if (!s5cR1_1ReportOk) failures.push('STAGE5C_R1_1_REPORT_MISSING');
  const s5cR1_2 = checkHashMap(S5C_R1_2_DIR, EXPECTED_S5C_R1_2, 'STAGE5C_R1_2_DRIFT', failures);
  const s5cR1_2ReportOk = fs.existsSync(S5C_R1_2_REPORT);
  if (!s5cR1_2ReportOk) failures.push('STAGE5C_R1_2_REPORT_MISSING');
  const qualR1 = checkHashMap(S5C_QUAL_R1_DIR, EXPECTED_QUAL_R1, 'QUAL_R1_DRIFT', failures);
  const qualR2 = checkHashMap(S5C_QUAL_R2_DIR, EXPECTED_QUAL_R2, 'QUAL_R2_DRIFT', failures);

  // Frozen P12
  const p12PacketPath = path.join(P12_DIR, 'packet.json');
  if (sha(p12PacketPath) !== P12_EXPECTED_PACKET_SHA) failures.push('P12_PACKET_HASH_DRIFT');
  const p12Packet = JSON.parse(fs.readFileSync(p12PacketPath, 'utf8'));
  let p12PinsPassed = 0;
  for (const row of p12Packet.pinnedFiles) {
    const full = path.join(ROOT, row.path);
    if (fs.existsSync(full) && sha(full) === row.sha256) p12PinsPassed += 1;
    else failures.push(`P12_PIN_DRIFT:${row.path}`);
  }
  const p12Approval = JSON.parse(fs.readFileSync(path.join(P12_DIR, 'approval.confirmatory.json'), 'utf8'));
  const p12Inactive = p12Approval.authorized === false && p12Approval.attemptsAuthorized === 0;
  if (!p12Inactive) failures.push('P12_NOT_INACTIVE');
  if (fs.existsSync(path.join(P12_DIR, 'runs'))) failures.push('P12_RUNS_EXISTS');

  // Frozen P14
  const p14Packet = JSON.parse(fs.readFileSync(path.join(P14_DIR, 'packet.json'), 'utf8'));
  let p14PinsPassed = 0;
  for (const row of p14Packet.pinnedFiles) {
    const full = path.join(ROOT, row.path);
    if (fs.existsSync(full) && sha(full) === row.sha256) p14PinsPassed += 1;
    else failures.push(`P14_PIN_DRIFT:${row.path}`);
  }
  if (fs.existsSync(path.join(P14_DIR, 'runs'))) failures.push('P14_RUNS_EXISTS');

  // exec-r2-p14 & exec-r3-p14
  const execR2Ok = fs.existsSync(path.join(EXEC_R2_DIR, 'approval.confirmatory.json')) &&
    sha(path.join(EXEC_R2_DIR, 'approval.confirmatory.json')) === '10faa91181b8d002ca3d3646b24ed73ee6002db6f090aff940cc01f646dda426';
  if (!execR2Ok) failures.push('EXEC_R2_DRIFT');
  const execR3 = checkHashMap(EXEC_R3_DIR, EXPECTED_EXEC_R3, 'EXEC_R3_DRIFT', failures);

  // confirmatory-r1, r2, r3
  const r1Caps = fs.existsSync(path.join(CONF_R1_DIR, 'captures')) ? fs.readdirSync(path.join(CONF_R1_DIR, 'captures')).filter(n => n.endsWith('.collection.json')).length : 0;
  if (r1Caps !== 14) failures.push(`CONF_R1_CAPS_COUNT:${r1Caps}`);
  const r2AttOk = fs.existsSync(path.join(CONF_R2_DIR, 'attempts/attempt.fit-1.json')) &&
    sha(path.join(CONF_R2_DIR, 'attempts/attempt.fit-1.json')) === '96933bd90742d4505ab9433a0f518bda0ceca669b817a40aa80fdf5d2b50b1c0';
  if (!r2AttOk) failures.push('CONF_R2_ATTEMPT_DRIFT');

  const r3Attempts = checkHashMap(path.join(CONF_R3_DIR, 'attempts'), EXPECTED_R3_ATTEMPTS, 'CONF_R3_ATTEMPT_DRIFT', failures);
  const r3Summaries = checkHashMap(path.join(CONF_R3_DIR, 'stage5a-summaries'), EXPECTED_R3_SUMMARIES, 'CONF_R3_SUMMARY_DRIFT', failures);
  const r3Proposals = checkHashMap(path.join(CONF_R3_DIR, 'stage5a-proposals'), EXPECTED_R3_PROPOSALS, 'CONF_R3_PROPOSAL_DRIFT', failures);
  const r3Caps = fs.readdirSync(path.join(CONF_R3_DIR, 'captures')).filter(n => n.endsWith('.collection.json')).length;
  const r3Mons = fs.readdirSync(path.join(CONF_R3_DIR, 'monitors')).filter(n => n.endsWith('.monitor.ndjson')).length;
  if (r3Caps !== 26 || r3Mons !== 26) failures.push(`CONF_R3_PAIRS:${r3Caps}/${r3Mons}`);
  if (fs.existsSync(path.join(CONF_R3_DIR, 'study.lock.json'))) failures.push('CONF_R3_LOCK_EXISTS');
  const r3Records = fs.existsSync(path.join(CONF_R3_DIR, 'records')) ? fs.readdirSync(path.join(CONF_R3_DIR, 'records')).length : 0;
  const r3Admitted = fs.existsSync(path.join(CONF_R3_DIR, 'admitted')) ? fs.readdirSync(path.join(CONF_R3_DIR, 'admitted')).length : 0;
  if (r3Records !== 0 || r3Admitted !== 0) failures.push(`CONF_R3_OFFLINE_NOT_EMPTY:${r3Records}/${r3Admitted}`);

  // Stage 5A R1..R1.2-live
  const s5aChecks = [
    ['s5a-r1-verif', path.join(S5A_R1_DIR, 'verification.json'), '063946b70ac1c26fc9bf60c7e4752688d9a1c475c6baf809623369532d92075a'],
    ['s5a-r11-verif', path.join(S5A_R11_DIR, 'verification.json'), '592b22578087dbf78ecd32163268877c35e8d52f96b68443371a15a5f62f5646'],
    ['s5a-r11-live-runner', path.join(S5A_R11_LIVE_DIR, 'stage5a-physical-runner.mjs'), 'ad2b48613ae3bac0a420a498c62c8bc4f2c8752efcf9708eff7a02459ac4f1bd'],
    ['s5a-r12-verif', path.join(S5A_R12_DIR, 'verification.json'), 'fbbfda794927a0d4413ed75acbf6a1d48a4adf476ca089ad1e1180dd728ea20f'],
    ['s5a-r12-live-runner', path.join(S5A_R12_LIVE_DIR, 'stage5a-physical-runner.mjs'), 'cbbd13ff7bfbcae338270688cc6888566900b4776659eb81a544015427574fe5'],
  ];
  for (const [label, full, expected] of s5aChecks) {
    if (!fs.existsSync(full) || sha(full) !== expected) failures.push(`STAGE5A_DRIFT:${label}`);
  }

  // r1.4/ (18/18) and stage5-prep-r1/ (9/9)
  const p14Verif = JSON.parse(fs.readFileSync(path.join(P14_DIR, 'verification.json'), 'utf8'));
  const r14 = checkHashMap(R14_DIR, p14Verif.candidateHashes ?? {}, 'R14_HASH_DRIFT', failures);
  const s5PrepVerif = JSON.parse(fs.readFileSync(path.join(S5_PREP_DIR, 'verification.json'), 'utf8'));
  const s5Prep = checkHashMap(S5_PREP_DIR, s5PrepVerif.fileHashes ?? {}, 'STAGE5_PREP_HASH_DRIFT', failures);

  // Frozen milestones + Stage 8/9 baselines
  const frozen = [
    ['stage2a.r1.3.5.verification.json', 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5/verification.json', '1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681'],
    ['stage2b.attempt3.verification.json', 'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/verification.json', '2213ed9939718183281f507c28604add1862bf957e9a466dba4733638141a8d6'],
    ['stage3.verification.json', 'docs/audit/region-lab-calibration-confirmatory-stage3-producer-smoke-r1.3.5/verification.json', '9f2e3005d3c9dbd125944e82ebf9dbfcd799cce9f610eb58aa155e46879253bf'],
    ['design-r10.design.json', 'docs/audit/region-lab-calibration-windows-integration-design-r10/design.json', 'd84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b'],
    ['OwnedHostTreeV6.cs', 'calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs', '18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db'],
  ];
  for (const [label, rel, expected] of frozen) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full) || sha(full) !== expected) failures.push(`FROZEN_DRIFT:${label}`);
  }
  const v6DllPath = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll';
  if (!fs.existsSync(v6DllPath) || sha(v6DllPath) !== 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a') failures.push('V6_DLL_DRIFT');

  const nativeFiles = fs.readdirSync(path.join(ROOT, 'calibration/region-lab/native'));
  const nativeDirClean = !nativeFiles.some(f => /CollectionPinHelper|V6WatchdogBroker/i.test(f));
  if (!nativeDirClean) failures.push('NATIVE_DIR_CONTAMINATED');

  const bindingMod = await import(pathToFileURL(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-r2/binding.mjs')).href);
  const bRes = bindingMod.verifyBaseline();
  if (!bRes.verified) failures.push('R2_BINDING_FAILED');

  const designOut = JSON.parse(execFileSync(process.execPath, ['docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000, windowsHide: true,
  }));
  if (designOut.checksPassed !== 27 || designOut.invalidDesignsRejected !== 45) failures.push('CONFIRMATORY_DESIGN_VERIFY_FAILED');

  const recCount = fs.readdirSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records')).filter(n => n.endsWith('.json')).length;
  if (recCount !== 912) failures.push(`FOLLOWUP_RECORDS_COUNT:${recCount}`);
  if (fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json'))) {
    failures.push('FOLLOWUP_SLOT3_EXISTS');
  }

  return {
    ok: failures.length === 0,
    failures,
    stage5cR1: { ...s5cR1, reportOk: s5cR1ReportOk },
    stage5cR1_1: { ...s5cR1_1, reportOk: s5cR1_1ReportOk },
    stage5cR1_2: { ...s5cR1_2, reportOk: s5cR1_2ReportOk },
    qualR1,
    qualR2,
    p12: { pinsPassed: p12PinsPassed, pinsTotal: p12Packet.pinnedFiles.length, inactive: p12Inactive },
    p14: { pinsPassed: p14PinsPassed, pinsTotal: p14Packet.pinnedFiles.length },
    execR2Ok,
    execR3,
    confirmatoryR1Captures: r1Caps,
    confirmatoryR2AttemptOk: r2AttOk,
    confirmatoryR3: { attempts: r3Attempts, summaries: r3Summaries, proposals: r3Proposals, captures: r3Caps, monitors: r3Mons, records: r3Records, admitted: r3Admitted },
    r14,
    stage5Prep: s5Prep,
    r2BindingFiles: bRes.files,
    designChecksPassed: designOut.checksPassed,
    designInvalidRejected: designOut.invalidDesignsRejected,
    followupRecords: recCount,
    nativeDirClean,
  };
}

async function main() {
  const freeMiB = Math.round((os.freemem() / 1048576) * 10) / 10;

  console.log(`[1/5] Syntax checks (freeMiB=${freeMiB})`);
  const allMjs = fs.readdirSync(HERE).filter(n => n.endsWith('.mjs')).sort().map(n => path.join(HERE, n));
  for (const f of allMjs) {
    execFileSync(process.execPath, ['--check', f], { timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true });
  }

  console.log('[2/5] stage5c-offline-r1.3.test.mjs strict TAP (180 s)');
  const testGate = runTapSuite({
    name: 'stage5c-offline-r1.3',
    testPath: path.join(HERE, 'stage5c-offline-r1.3.test.mjs'),
    tapFile: 'stage5c-offline-r1.3.tap',
    expectedTests: EXPECTED_TESTS,
    timeoutMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
  });
  console.log(`  ok=${testGate.ok} pass=${testGate.pass}/${EXPECTED_TESTS} ms=${testGate.parentElapsedMs}`);

  console.log('[3/5] mutation-check-stage5c-r1.3.mjs (180/120 s)');
  const mutT0 = performance.now();
  execFileSync(process.execPath, [path.join(HERE, 'mutation-check-stage5c-r1.3.mjs')], {
    cwd: ROOT, stdio: 'inherit', timeout: 900000, windowsHide: true,
  });
  const mutWallMs = Math.round((performance.now() - mutT0) * 10) / 10;
  const mutReport = JSON.parse(fs.readFileSync(path.join(HERE, 'mutations-stage5c-r1.3.json'), 'utf8'));

  console.log('[4/5] CLI verify-only + inactive --batch fail-closed checks');
  const voOut = JSON.parse(execFileSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5c-offline-runner.mjs'), '--verify-only', '--p14-dir', EXEC_R3_DIR, '--study-dir', CONF_R3_DIR],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  ));

  const off1Proc = spawnSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5c-offline-runner.mjs'), '--batch', 'offline-1', '--p14-dir', EXEC_R3_DIR],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  );
  const off1FailClosed = off1Proc.status === 1 && /BATCH_NOT_AUTHORIZED:offline-1/.test(String(off1Proc.stderr ?? ''));

  const off2Proc = spawnSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5c-offline-runner.mjs'), '--batch', 'offline-2', '--p14-dir', EXEC_R3_DIR],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  );
  const off2FailClosed = off2Proc.status === 1 && /BATCH_NOT_AUTHORIZED:offline-2/.test(String(off2Proc.stderr ?? ''));

  const fit1Proc = spawnSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5c-offline-runner.mjs'), '--batch', 'fit-1', '--p14-dir', EXEC_R3_DIR],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  );
  const fit1FailClosed = fit1Proc.status === 1 && /STAGE5C_OFFLINE_BATCH_ID_INVALID:fit-1/.test(String(fit1Proc.stderr ?? ''));

  const inactiveBatchFailClosed = off1FailClosed && off2FailClosed && fit1FailClosed && !fs.existsSync(path.join(HERE, 'runs'));

  console.log('[5/5] Full preservation check + write verification.json');
  const preservation = await runPreservation();

  const overallOk =
    testGate.ok &&
    testGate.pass === EXPECTED_TESTS &&
    mutReport.killedBehavioral === mutReport.total &&
    mutReport.survivors.length === 0 &&
    mutReport.nonBehavioral.length === 0 &&
    voOut.ok === true &&
    voOut.runnerRevision === 'R1.3' &&
    voOut.runnerActive === false &&
    voOut.liveExecutionAuthorized === false &&
    voOut.qualificationGapsOpen === false &&
    voOut.qualR2Verified === true &&
    voOut.offlineReceiptsInactive === true &&
    voOut.studyCheck?.physicalBatchesVerified === 5 &&
    voOut.livePathExecutes === false &&
    inactiveBatchFailClosed === true &&
    preservation.ok === true;

  const fileHashes = {};
  for (const name of fs.readdirSync(HERE).sort()) {
    if (name === 'verification.json') continue;
    const full = path.join(HERE, name);
    if (fs.statSync(full).isFile()) fileHashes[name] = sha(full);
  }

  const verification = {
    format: 'RL_SV_CONFIRMATORY_STAGE5C_OFFLINE_R1_3_VERIFICATION',
    verifiedAt: new Date().toISOString(),
    overallVerdict: overallOk ? 'PASS_STAGE5C_OFFLINE_R1_3_OFFLINE_VERIFIED' : 'FAIL_STAGE5C_OFFLINE_R1_3_VERIFICATION',
    runnerStatus: { revision: 'R1.3', active: false, liveExecutionAuthorized: false, qualificationGapsOpen: false },
    hostFreeMiBAtStart: freeMiB,
    enforcedLimits: VERIFIER_LIMITS,
    syntaxChecks: { totalMjs: allMjs.length, passMjs: allMjs.length, failMjs: 0 },
    suites: { stage5cOfflineR1_3: testGate },
    mutations: {
      total: mutReport.total,
      killedBehavioral: mutReport.killedBehavioral,
      survivors: mutReport.survivors,
      nonBehavioral: mutReport.nonBehavioral,
      baselineElapsedMs: mutReport.baselineElapsedMs,
      totalWallMs: mutWallMs,
    },
    cliChecks: {
      verifyOnlyExecR3AndConfR3: {
        ok: voOut.ok,
        runnerRevision: voOut.runnerRevision,
        runnerActive: voOut.runnerActive,
        liveExecutionAuthorized: voOut.liveExecutionAuthorized,
        qualificationGapsOpen: voOut.qualificationGapsOpen,
        qualR2Verified: voOut.qualR2Verified,
        offlineReceiptsInactive: voOut.offlineReceiptsInactive,
        pinnedFilesVerified: voOut.pinnedFilesVerified,
        studyCheck: voOut.studyCheck,
      },
      inactiveBatchChecks: {
        offline1FailClosed: off1FailClosed,
        offline2FailClosed: off2FailClosed,
        fit1Rejected: fit1FailClosed,
        runsDirAbsent: !fs.existsSync(path.join(HERE, 'runs')),
      },
    },
    preservation,
    fileHashes,
  };
  fs.writeFileSync(path.join(HERE, 'verification.json'), JSON.stringify(verification, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    overallVerdict: verification.overallVerdict,
    testOk: testGate.ok,
    testPass: `${testGate.pass}/${EXPECTED_TESTS}`,
    testMs: testGate.parentElapsedMs,
    mutKilled: `${mutReport.killedBehavioral}/${mutReport.total}`,
    mutBaselineMs: mutReport.baselineElapsedMs,
    mutWallMs,
    cliVerifyOk: voOut.ok,
    physicalBatchesVerified: voOut.studyCheck?.physicalBatchesVerified,
    inactiveBatchFailClosed,
    preservationOk: preservation.ok,
    preservationFailures: preservation.failures,
  }, null, 2));
  if (!overallOk) process.exit(1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
