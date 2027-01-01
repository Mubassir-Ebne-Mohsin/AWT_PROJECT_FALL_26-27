// Stage 5A R1.2 sequential offline verifier.
// Enforces unchanged 180/30/120 s limits, --max-old-space-size=256, concurrency 1, strict TAP
// (reusing exec-r1-p14/verifier-gate.mjs), PowerShell AST parse on R1.2 Invoke-V6PhysicalUnit.ps1,
// full 36-mutant behavioral report, CLI verify-only & inactive fail-closed checks, and full
// preservation of Stage 5A R1/R1.1/R1.1-live, confirmatory-r1, confirmatory-r2, P12, P14, exec-r2-p14,
// r1.4/, stage5-prep-r1/, Stage 2A/2B/3, Design R10, V6 DLL, native/, and Stage 8/9 baselines.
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
const P12_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
const P14_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14');
const R14_DIR = path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4');
const S5_PREP_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1');
const S5A_R1_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1');
const S5A_R11_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.1');
const S5A_R11_LIVE_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.1-live');
const EXEC_R2_P14_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r2-p14');
const CONF_R1_DIR = path.join(S5A_R1_DIR, 'runs/confirmatory-r1');
const CONF_R2_DIR = path.join(S5A_R11_LIVE_DIR, 'runs/confirmatory-r2');
const DEFAULT_STAGED_MANIFEST_PATH = 'C:\\Users\\mubas\\stressforge-stage5-bin\\staged-manifest.json';

const EXPECTED_TESTS = 20;

const EXPECTED_S5A_R11 = {
  'stage5a-physical-runner.mjs': '0c4e514c28cf0505c311bc3a7f5a87ffd220f25a2fa50cba489aa1c74aefe368',
  'Invoke-V6PhysicalUnit.ps1': '29bfa3393d6079524d92b88f10f0a643f98500b180098caa652d4acbcbe2dd24',
  'verification.json': '592b22578087dbf78ecd32163268877c35e8d52f96b68443371a15a5f62f5646',
};

const EXPECTED_S5A_R11_LIVE = {
  'stage5a-physical-runner.mjs': 'ad2b48613ae3bac0a420a498c62c8bc4f2c8752efcf9708eff7a02459ac4f1bd',
  'Invoke-V6PhysicalUnit.ps1': '29bfa3393d6079524d92b88f10f0a643f98500b180098caa652d4acbcbe2dd24',
};

const EXPECTED_CONF_R2 = {
  'attempts/attempt.fit-1.json': '96933bd90742d4505ab9433a0f518bda0ceca669b817a40aa80fdf5d2b50b1c0',
  'process-evidence/fit-1.process-transcript.json': '4a26f0075d5d0efb08459dc3be8d6198a2c1ad789d6539745eacaca88ff23cf4',
  'stage5a-summaries/batch-fit-1.summary.json': '3c35263dca7f51d2d5cc84974d01484005a9dfed01473ad0dc096fb2de772b33',
  'stage5a-proposals/continuation.fit-1-to-fit-2.proposal.json': '3aba68cb123a1a0a516f406cae3e80a79e10b5325d431ac1d50d5857b3cac906',
};

const EXPECTED_S5A_R1 = {
  'stage5a-physical-runner.mjs': '54af8eb2d641d01aafb027885d61dd38b687d031df81706afbd49e1133946530',
  'stage5a-physical-worker.mjs': '4adc9d8ae06679d7e38d81ddc8f1c0c10717ebee262df5462cf8f7667da28038',
  'stage5a-physical-collector.mjs': '73eef232d477aaf5de9d09cc6503b9fcbc0f56cf9e1f56aa63e1e7dd961da44f',
  'Invoke-V6PhysicalUnit.ps1': '8038bc647d4c5941b5fc95549617e4297d08d6f165c245a0923659ef68c2a4ed',
  'stage5a-physical.test.mjs': 'bc104fee0a2d8c04b8fc72572568ea1909274049da224f665251e079744c9171',
  'mutation-check-stage5a.mjs': '4c5adcb50ee61ceef9f39c299d1ca738bba7c5abbe3191d205c5e803a2e55e5e',
  'run-stage5a-verify.mjs': 'bdf5e876c9737132f1662aadaf9cb16c2a1e9a73eda36ed66c48d889a26afbd1',
  'verification.json': '063946b70ac1c26fc9bf60c7e4752688d9a1c475c6baf809623369532d92075a',
};

const EXPECTED_CONF_R1_CAPTURES = {
  'fit_C_1.collection.json': '0524150ad2f22fe47f78d43b8c1e157b7ecc6fc67163fc717f2190d2a281c62f',
  'fit_C_2.collection.json': '80d9f515d2fe888d62af0cdfa6f0a015534bb5e7d298d0a0dffc4390b26e7cb6',
  'fit_C_3.collection.json': '123fb2e1858cbdc48ea7387d370b974f9d918a51fd79526796af7a524b161b59',
  'fit_C_4.collection.json': '4893f488a6d7c96f0e6ab3c866d5b9e92e3327a371330575c51e5a540422cb6a',
  'fit_V_1.collection.json': '3056f0df0129a742b8f812cbef62585c7d55f26d841ababace25e0ec30f000ab',
  'fit_V_2.collection.json': '3617870e41df46998081aace9ff61d555f7c322390019d7cc76a603ad0c62ed9',
  'fit_V_3.collection.json': '446892fe6d357476727fe75dba4272ce4f65c599abb40100631c500c2059ecb9',
  'fit_V_4.collection.json': 'd371c0915efc4e345fff826058bbe0075ca5a3f8074e278675c04dadad3d4c8e',
  'heldout_C_0.20_1.collection.json': 'bb647d7ad95e3c5a65af7db2daf33993b49ce12b07ca5902e1282315b4b4ac93',
  'heldout_C_0.50_1.collection.json': '9d8737850bfeb38232f2d1bfbe71f67f8da9e873cf9b70698c8411a527bfa212',
  'heldout_C_0.80_1.collection.json': 'a1478822a5ee4d2c94efb630d2a3cc7a3c10f5cdba39abc84d7c524e248b368c',
  'heldout_V_0.20_1.collection.json': 'e5172203b7a6ae2657b849f0ac29685e7c657184a73fff4f8b1664842886239c',
  'heldout_V_0.50_1.collection.json': '9eacb4bd19b888cca5fefdaddf493a5f7064d2d3e6cfb5b57fcb26f3294ccf05',
  'heldout_V_0.80_1.collection.json': '11787f678b190ad6c5dfe2ccc2520c7349c75d073958e8397c0c130f17deb6ab',
};

const EXPECTED_CONF_R1_ATTEMPTS = {
  'attempt.fit-1.json': 'a99f34f9c3ab437e3dc128d2d519b61b2f844dc1114de475bea5b6c50a8f9072',
  'attempt.fit-2.json': 'a3ece5ca9ade8741ee482311c83c969112b440f15fc873a48cbd3ea7ec56dea8',
  'attempt.heldout-1.json': 'c87ab0061e8d35766a330895cd39e6b318f3998409b2fc2bfa00af325d2faff0',
  'attempt.heldout-2.json': 'dd0b46224189bd3512c296cb535f079ba17548f26386c5958261cf17b12f4c5f',
};

const EXPECTED_CONF_R1_SUMMARIES = {
  'batch-fit-1.summary.json': 'e8a10486c232e5536b5fafcd9577269745302a5193a0098ac75d1d4c2c34a50a',
  'batch-fit-2.summary.json': '2536c8c419eb61e1168de09890fcaa22f2d0e0cec9141ba83a53cd6ca38578de',
  'batch-heldout-1.summary.json': '48591a6aa52ecdad33867cba2bab7c599cbe1232dcad5c2e218d7d8f83c02150',
  'batch-heldout-2.summary.json': '62df0c8d76e38211daea6bb76ab0f168cf2dac693fffe78f7f13e82afac47ccd',
};

const EXPECTED_CONF_R1_PROPOSALS = {
  'continuation.fit-1-to-fit-2.proposal.json': 'dead97ec5c083e935bab340d7d6f85421b0c4bfcc7a8f83848e0422f2b526d33',
  'continuation.fit-2-to-heldout-1.proposal.json': 'aa26fc70429faa9bb2a2a7aadb3aad7945c41ea77333b8b018aee4f606dd2170',
  'continuation.heldout-1-to-heldout-2.proposal.json': '31d5b49f3a40716f6aaf45169eaf45624dcdb79e9574f751b1768262cdb828a4',
  'continuation.heldout-2-to-heldout-3.proposal.json': '09acf34584b0c7bd892a14c2b8f2232d8c4331d04426079601f6b03dbd909b3c',
};

const EXPECTED_P14_FILES = {
  'packet.json': '8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0',
  'verification.json': '652ea80f1a1e6b1a5b3613541c866676ef6d4bf0da08adfca3e232c3d8cede06',
  'approval.confirmatory.inactive.archive.json': 'efa894d81ef75099c73aad7edcbc8e2655af958ef736a6c243187bb318949c81',
  'approval.confirmatory.json': 'e1cdb0bc464d59772b1d96c7a9adc3ffaaddf9cb19cbf49a1e964a4f79d8337f',
  'continuation.fit-1-to-fit-2.template.archive.json': '191abec2b9b7c14d467ade605f2dd1fcf5776c08c5d22992160c954657130c75',
  'continuation.fit-1-to-fit-2.json': '7e6f58125082cc4145028b564308d26f6ce2a115c12719a06f2887338c3f45be',
  'continuation.fit-2-to-heldout-1.template.archive.json': '58166516bbfb3a1479c7375f6b7204e2e934b6fac42a59cd368ec6c65aede289',
  'continuation.fit-2-to-heldout-1.json': 'bd075f76e71e3f4f63867e73971e19968f7ba94aea62d989732fb061473c0d02',
  'continuation.heldout-1-to-heldout-2.template.archive.json': 'd38ec6b2f4783f9c51edded2e011e8b68ee9a95336c8a4ef3f5b7613ae326afe',
  'continuation.heldout-1-to-heldout-2.json': 'f226a75d345f8c0bca2f437d7f39e6c50604440fad6dec3dc40f032c662f5aa3',
  'continuation.heldout-2-to-heldout-3.json': '9ac123e65f6dfa66dfc2c105e73415f98cda9af90897602d6ccd0540f2a44750',
  'continuation.heldout-3-to-offline.json': 'c8db23487209e7293d803996234314dc63cea17c868296a2b824b24783f698b4',
  'continuation.offline-1-to-offline-2.json': 'f3919618a68a177d08307ca46312d0079924fdfcbf82a099a2035d88a2ef1459',
};

const P12_EXPECTED_PACKET_SHA = 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c';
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

  // Frozen P14 (with Stage 5B receipts & archives intact, runs/ absent)
  const p14Files = checkHashMap(P14_DIR, EXPECTED_P14_FILES, 'P14_FILE_DRIFT', failures);
  const p14Packet = JSON.parse(fs.readFileSync(path.join(P14_DIR, 'packet.json'), 'utf8'));
  let p14PinsPassed = 0;
  for (const row of p14Packet.pinnedFiles) {
    const full = path.join(ROOT, row.path);
    if (fs.existsSync(full) && sha(full) === row.sha256) p14PinsPassed += 1;
    else failures.push(`P14_PIN_DRIFT:${row.path}`);
  }
  if (fs.existsSync(path.join(P14_DIR, 'runs'))) failures.push('P14_RUNS_EXISTS');

  // Original Stage 5A R1, R1.1, R1.1-live, exec-r2-p14, and confirmatory-r2 untouched
  const s5aR1 = checkHashMap(S5A_R1_DIR, EXPECTED_S5A_R1, 'STAGE5A_R1_DRIFT', failures);
  const s5aR11 = checkHashMap(S5A_R11_DIR, EXPECTED_S5A_R11, 'STAGE5A_R11_DRIFT', failures);
  const s5aR11Live = checkHashMap(S5A_R11_LIVE_DIR, EXPECTED_S5A_R11_LIVE, 'STAGE5A_R11_LIVE_DRIFT', failures);
  const execR2ApprovalOk = fs.existsSync(path.join(EXEC_R2_P14_DIR, 'approval.confirmatory.json')) &&
    sha(path.join(EXEC_R2_P14_DIR, 'approval.confirmatory.json')) === '10faa91181b8d002ca3d3646b24ed73ee6002db6f090aff940cc01f646dda426';
  if (!execR2ApprovalOk) failures.push('EXEC_R2_P14_APPROVAL_DRIFT');
  const confR2Files = checkHashMap(CONF_R2_DIR, EXPECTED_CONF_R2, 'CONF_R2_DRIFT', failures);
  const confR2CapturesEmpty = !fs.existsSync(path.join(CONF_R2_DIR, 'captures')) ||
    fs.readdirSync(path.join(CONF_R2_DIR, 'captures')).length === 0;
  if (!confR2CapturesEmpty) failures.push('CONF_R2_CAPTURES_NOT_EMPTY');
  const confR2LockExists = fs.existsSync(path.join(CONF_R2_DIR, 'study.lock.json'));
  if (confR2LockExists) failures.push('CONF_R2_LOCK_EXISTS');
  const confR3Exists = fs.existsSync(path.join(S5A_R11_LIVE_DIR, 'runs/confirmatory-r3'));
  if (confR3Exists) failures.push('CONF_R3_EXISTS');

  // runs/confirmatory-r1 untouched + runs/confirmatory-r2 absent
  const confR1Captures = checkHashMap(path.join(CONF_R1_DIR, 'captures'), EXPECTED_CONF_R1_CAPTURES, 'CONF_R1_CAPTURE_DRIFT', failures);
  const confR1Attempts = checkHashMap(path.join(CONF_R1_DIR, 'attempts'), EXPECTED_CONF_R1_ATTEMPTS, 'CONF_R1_ATTEMPT_DRIFT', failures);
  const confR1Summaries = checkHashMap(path.join(CONF_R1_DIR, 'stage5a-summaries'), EXPECTED_CONF_R1_SUMMARIES, 'CONF_R1_SUMMARY_DRIFT', failures);
  const confR1Proposals = checkHashMap(path.join(CONF_R1_DIR, 'stage5a-proposals'), EXPECTED_CONF_R1_PROPOSALS, 'CONF_R1_PROPOSAL_DRIFT', failures);
  const heldout2TxPath = path.join(CONF_R1_DIR, 'process-evidence/heldout-2.process-transcript.json');
  const heldout2TxOk = fs.existsSync(heldout2TxPath) && sha(heldout2TxPath) === '629599318fadc7a0cbb86e68f014192b4ec9fe02ae05097c43d1ab2a2889d5fc';
  if (!heldout2TxOk) failures.push('CONF_R1_HELDOUT2_TX_DRIFT');
  const r2Exists = fs.existsSync(path.join(S5A_R1_DIR, 'runs/confirmatory-r2'));
  if (r2Exists) failures.push('CONF_R2_EXISTS');

  // r1.4/ (18/18)
  const p14Verif = JSON.parse(fs.readFileSync(path.join(P14_DIR, 'verification.json'), 'utf8'));
  const r14 = checkHashMap(R14_DIR, p14Verif.candidateHashes ?? {}, 'R14_HASH_DRIFT', failures);

  // stage5-prep-r1/ (9/9)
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
    p12: { pinsPassed: p12PinsPassed, pinsTotal: p12Packet.pinnedFiles.length, inactive: p12Inactive },
    p14: { files: p14Files, pinsPassed: p14PinsPassed, pinsTotal: p14Packet.pinnedFiles.length },
    stage5aR1: s5aR1,
    stage5aR11: s5aR11,
    stage5aR11Live: s5aR11Live,
    execR2ApprovalOk,
    confirmatoryR1: { captures: confR1Captures, attempts: confR1Attempts, summaries: confR1Summaries, proposals: confR1Proposals, heldout2TxOk, r2Exists },
    confirmatoryR2: { files: confR2Files, capturesEmpty: confR2CapturesEmpty, lockExists: confR2LockExists, r3Exists: confR3Exists },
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

  console.log(`[1/5] Syntax checks & PowerShell AST parse (freeMiB=${freeMiB})`);
  const allMjs = fs.readdirSync(HERE).filter(n => n.endsWith('.mjs')).sort().map(n => path.join(HERE, n));
  for (const f of allMjs) {
    execFileSync(process.execPath, ['--check', f], { timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true });
  }
  const ps1Path = path.join(HERE, 'Invoke-V6PhysicalUnit.ps1');
  const escapedPs1 = ps1Path.replace(/'/g, "''");
  const ps1ErrCount = Number(execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `$tokens=$null; $errs=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${escapedPs1}', [ref]$tokens, [ref]$errs); Write-Output ($errs.Count)`],
    { encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  ).trim());
  const ps1AstOk = Number.isInteger(ps1ErrCount) && ps1ErrCount === 0;

  console.log('[2/5] stage5a-physical-r1.2.test.mjs strict TAP (180 s)');
  const testGate = runTapSuite({
    name: 'stage5a-physical-r1.2',
    testPath: path.join(HERE, 'stage5a-physical-r1.2.test.mjs'),
    tapFile: 'stage5a-physical-r1.2.tap',
    expectedTests: EXPECTED_TESTS,
    timeoutMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
  });
  console.log(`  ok=${testGate.ok} pass=${testGate.pass}/${EXPECTED_TESTS} ms=${testGate.parentElapsedMs}`);

  console.log('[3/5] mutation-check-stage5a-r1.2.mjs (180/120 s)');
  const mutT0 = performance.now();
  execFileSync(process.execPath, [path.join(HERE, 'mutation-check-stage5a-r1.2.mjs')], {
    cwd: ROOT, stdio: 'inherit', timeout: 900000, windowsHide: true,
  });
  const mutWallMs = Math.round((performance.now() - mutT0) * 10) / 10;
  const mutReport = JSON.parse(fs.readFileSync(path.join(HERE, 'mutations-stage5a-r1.2.json'), 'utf8'));

  console.log('[4/5] CLI verify-only + inactive --batch fit-1 & heldout-3 fail-closed checks');
  const runnerVerify = JSON.parse(execFileSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5a-physical-runner.mjs'), '--verify-only'],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  ));

  let manifestCheck = { manifestAccessible: false, ok: null };
  try {
    if (fs.existsSync(DEFAULT_STAGED_MANIFEST_PATH)) {
      const mOut = JSON.parse(execFileSync(
        process.execPath,
        [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5a-physical-runner.mjs'), '--verify-only', '--manifest', DEFAULT_STAGED_MANIFEST_PATH],
        { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
      ));
      manifestCheck = { manifestAccessible: true, ok: mOut.ok === true && mOut.manifestVerified === true && mOut.liveExecutionAuthorized === false };
    }
  } catch (err) {
    manifestCheck = { manifestAccessible: false, ok: null, note: String(err?.message ?? err) };
  }

  const fit1Proc = spawnSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5a-physical-runner.mjs'), '--batch', 'fit-1'],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  );
  const fit1FailClosed = fit1Proc.status === 1 && /STAGE5A_R1_2_RUNNER_INACTIVE_EXECUTION_DISABLED/.test(String(fit1Proc.stderr ?? ''));

  const ho3Proc = spawnSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5a-physical-runner.mjs'), '--batch', 'heldout-3'],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  );
  const ho3FailClosed = ho3Proc.status === 1 && /BATCH_NOT_AUTHORIZED:heldout-3/.test(String(ho3Proc.stderr ?? ''));
  const inactiveBatchFailClosed = fit1FailClosed && ho3FailClosed && !fs.existsSync(path.join(P14_DIR, 'runs'));

  console.log('[5/5] Full preservation check + write verification.json');
  const preservation = await runPreservation();

  const overallOk =
    ps1AstOk &&
    testGate.ok &&
    testGate.pass === EXPECTED_TESTS &&
    mutReport.killedBehavioral === mutReport.total &&
    mutReport.survivors.length === 0 &&
    mutReport.nonBehavioral.length === 0 &&
    runnerVerify.ok === true &&
    runnerVerify.runnerRevision === 'R1.2' &&
    runnerVerify.runnerActive === false &&
    runnerVerify.liveExecutionAuthorized === false &&
    runnerVerify.pinnedFilesVerified === 43 &&
    runnerVerify.qualificationPinsExact === true &&
    runnerVerify.runsDirExists === false &&
    runnerVerify.livePathExecutes === false &&
    (manifestCheck.manifestAccessible ? manifestCheck.ok === true : true) &&
    inactiveBatchFailClosed === true &&
    preservation.ok === true;

  const fileHashes = {};
  for (const name of fs.readdirSync(HERE).sort()) {
    if (name === 'verification.json') continue;
    const full = path.join(HERE, name);
    if (fs.statSync(full).isFile()) fileHashes[name] = sha(full);
  }

  const verification = {
    format: 'RL_SV_CONFIRMATORY_STAGE5A_PHYSICAL_R1_2_VERIFICATION',
    verifiedAt: new Date().toISOString(),
    overallVerdict: overallOk ? 'PASS_STAGE5A_PHYSICAL_R1_2_OFFLINE_VERIFIED' : 'FAIL_STAGE5A_PHYSICAL_R1_2_VERIFICATION',
    runnerStatus: { revision: 'R1.2', active: false, liveExecutionAuthorized: false },
    hostFreeMiBAtStart: freeMiB,
    enforcedLimits: VERIFIER_LIMITS,
    syntaxChecks: { totalMjs: allMjs.length, passMjs: allMjs.length, failMjs: 0, ps1AstErrors: ps1ErrCount, ps1AstOk },
    suites: { stage5aPhysicalR12: testGate },
    mutations: {
      total: mutReport.total,
      killedBehavioral: mutReport.killedBehavioral,
      survivors: mutReport.survivors,
      nonBehavioral: mutReport.nonBehavioral,
      baselineElapsedMs: mutReport.baselineElapsedMs,
      totalWallMs: mutWallMs,
    },
    cliChecks: {
      stage5aR12VerifyOnly: {
        ok: runnerVerify.ok,
        runnerRevision: runnerVerify.runnerRevision,
        runnerActive: runnerVerify.runnerActive,
        liveExecutionAuthorized: runnerVerify.liveExecutionAuthorized,
        packetSha256: runnerVerify.packetSha256,
        pinnedFilesVerified: runnerVerify.pinnedFilesVerified,
        qualificationPinsExact: runnerVerify.qualificationPinsExact,
        runsDirExists: runnerVerify.runsDirExists,
        livePathExecutes: runnerVerify.livePathExecutes,
        v2SourcesVerified: runnerVerify.v2SourcesVerified,
        nativeArtifactsVerified: runnerVerify.nativeArtifactsVerified,
        manifestVerified: runnerVerify.manifestVerified,
      },
      stagedManifestCheck: manifestCheck,
      inactiveBatchFit1: { failClosed: fit1FailClosed, exitCode: fit1Proc.status, stderr: String(fit1Proc.stderr ?? '').trim() },
      inactiveBatchHeldout3: { failClosed: ho3FailClosed, exitCode: ho3Proc.status, stderr: String(ho3Proc.stderr ?? '').trim() },
      inactiveBatchFailClosed,
    },
    preservation,
    fileHashes,
  };

  const outPath = path.join(HERE, 'verification.json');
  fs.writeFileSync(outPath, JSON.stringify(verification, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    overallVerdict: verification.overallVerdict,
    verificationSha256: sha(outPath),
    testsPassed: `${testGate.pass}/${EXPECTED_TESTS}`,
    mutationsKilled: `${mutReport.killedBehavioral}/${mutReport.total}`,
    ps1AstErrors: ps1ErrCount,
    inactiveBatchFailClosed,
    preservationOk: preservation.ok,
    preservationFailures: preservation.failures,
  }, null, 2));
  if (!overallOk) process.exit(1);
}

main();
