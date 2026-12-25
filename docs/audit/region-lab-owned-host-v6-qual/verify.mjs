import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

// Read-only qualification packet verifier. NEVER loads candidate DLL or executes PowerShell harness.
export const ROOT = 'C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE';
export const EXPECTED_PACKET_SHA256 = '78821455f3786ed9d38cfc70d68173c8de692de4aa9172dbcae198b0a5e17886';
export const EXPECTED_DLL_SHA256 = 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a';
export const EXPECTED_NODE_SHA256 = '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f';
export const EXPECTED_POWER_SHA256 = '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91';
export const EXPECTED_HARNESS_SHA256 = '21172c31a9b12988735e2ffc7bb4b70da5a947c50537b89dc112e770a46e989e';
export const EXPECTED_INVENTORY_SHA256 = 'b16a18017f82ce3d29f203dcadc18d254e29cc54c15f21b00d567800682a794c';
export const EXPECTED_QUAL_DIR = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-qual-b757bebe0205c9b9071570389482b765';

export const EXPECTED_JOB_CONTRACT = Object.freeze({
  requiredFlags: 0x2308,
  jobCommitBytes: 268435456,
  processCommitBytes: 268435456,
  activeProcessLimit: 2,
});

export const EXPECTED_LIMITS = Object.freeze({
  totalWallMs: 60000,
  cleanupMs: 30000,
  automaticRetry: false,
  minAvailableBeforeMiB: 2048,
  minAvailableDuringMiB: 1536,
  minCpus: 4,
  acRequired: true,
  maxArtifactBytes: 67108864,
});

export const EXPECTED_CASE_IDS = Object.freeze(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);

export function check(ok, code) {
  if (!ok) {
    const err = new Error(code);
    err.code = code;
    throw err;
  }
}

function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  }
  return v;
}

export const hash = (v) => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const equal = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

export async function digest(p) {
  const h = createHash('sha256');
  for await (const b of fs.createReadStream(p, { highWaterMark: 65536 })) h.update(b);
  return h.digest('hex');
}

export function validateQualPacket(p, { exists = fs.existsSync } = {}) {
  check(p?.format === 'RL_SV_V6_NATIVE_QUAL_1' && p.id === 'rl-sv-owned-host-v6-qual-1', 'PACKET_ID');
  check(p.candidateDll?.sha256 === EXPECTED_DLL_SHA256 && p.candidateDll?.fileBytes === 21504, 'CANDIDATE_DLL_BINDING');
  check(p.runtime?.nodeSha256 === EXPECTED_NODE_SHA256, 'NODE_BINDING');
  check(p.powerHelper?.sha256 === EXPECTED_POWER_SHA256, 'POWER_HELPER_BINDING');
  check(p.harness?.sha256 === EXPECTED_HARNESS_SHA256, 'HARNESS_BINDING');
  check(p.workingDirectory === EXPECTED_QUAL_DIR, 'QUAL_DIR_BINDING');
  check(!exists(p.workingDirectory), 'QUAL_DIR_ALREADY_EXISTS');
  check(equal(p.jobContract, EXPECTED_JOB_CONTRACT), 'JOB_CONTRACT_MISMATCH');
  check(equal(p.limits, EXPECTED_LIMITS), 'UNCHANGED_LIMITS');
  check(
    Array.isArray(p.cases) &&
      p.cases.length === EXPECTED_CASE_IDS.length &&
      EXPECTED_CASE_IDS.every((id, i) => p.cases[i]?.id === id),
    'CASE_MATRIX_INVALID'
  );
  check(
    equal(p.authorization, {
      nativeQualification: false,
      v5Overwrite: false,
      copyToNativeDir: false,
      physicalWorkload: false,
      attemptsAuthorized: 0,
    }) &&
      p.nativeLoaded === false &&
      p.nativeQualified === false,
    'INACTIVE_ONLY'
  );
  check(
    Array.isArray(p.protectedFiles) &&
      p.protectedFiles.length === 224 &&
      p.protectedInventorySha256 === EXPECTED_INVENTORY_SHA256 &&
      hash(p.protectedFiles) === EXPECTED_INVENTORY_SHA256,
    'PRESERVATION_INVENTORY'
  );
  return true;
}

export async function verifyReadOnly(file = new URL('./packet.json', import.meta.url)) {
  check((await digest(file)) === EXPECTED_PACKET_SHA256, 'PACKET_HASH');
  const p = readJson(file);
  validateQualPacket(p);

  // Verify candidate DLL, node.exe, power helper, and harness raw-byte SHA-256 (ZERO loading)
  check((await digest(p.candidateDll.path)) === EXPECTED_DLL_SHA256, 'CANDIDATE_DLL_HASH');
  check((await digest(p.runtime.nodeExe)) === EXPECTED_NODE_SHA256, 'NODE_EXE_HASH');
  check((await digest(p.powerHelper.path)) === EXPECTED_POWER_SHA256, 'POWER_HELPER_HASH');
  check((await digest(path.join(ROOT, p.harness.path))) === EXPECTED_HARNESS_SHA256, 'HARNESS_HASH');

  // Verify build v2 upstream evidence (3/3)
  for (const [rel, expected] of [
    [p.buildV2Evidence.boundPlanPath, p.buildV2Evidence.boundPlanSha256],
    [p.buildV2Evidence.attemptPath, p.buildV2Evidence.attemptSha256],
    [p.buildV2Evidence.buildResultPath, p.buildV2Evidence.buildResultSha256],
  ]) {
    check((await digest(path.join(ROOT, rel))) === expected, 'BUILD_V2_EVIDENCE_HASH:' + rel);
  }

  // Verify all 224 protected files
  for (const e of p.protectedFiles) {
    check(!path.win32.isAbsolute(e.path) && !e.path.split('/').includes('..'), 'PROTECTED_PATH');
    check((await digest(path.join(ROOT, e.path))) === e.sha256, 'PROTECTED_HASH:' + e.path);
  }

  // Verify inactive receipt and absent attempt ledger
  const approvalFile = new URL('./approval.v6-qual.json', import.meta.url);
  const attemptFile = new URL('./attempt.v6-qual.json', import.meta.url);
  check(fs.existsSync(approvalFile), 'APPROVAL_MISSING');
  const approval = readJson(approvalFile);
  check(
    approval.authorized === false &&
      approval.attemptsAuthorized === 0 &&
      approval.automaticRetry === false &&
      approval.packetSha256 === EXPECTED_PACKET_SHA256 &&
      approval.candidateDllSha256 === EXPECTED_DLL_SHA256,
    'APPROVAL_MUST_BE_INACTIVE'
  );
  check(!fs.existsSync(attemptFile), 'ATTEMPT_LEDGER_MUST_BE_ABSENT');

  return {
    format: 'RL_SV_V6_NATIVE_QUAL_REVIEW_1',
    status: 'QUAL_PACKET_REVIEWED_INACTIVE',
    packetSha256: EXPECTED_PACKET_SHA256,
    candidateDllSha256: EXPECTED_DLL_SHA256,
    nodeSha256: EXPECTED_NODE_SHA256,
    harnessSha256: EXPECTED_HARNESS_SHA256,
    buildV2EvidenceVerified: 3,
    protectedFilesVerified: p.protectedFiles.length,
    cases: EXPECTED_CASE_IDS,
    workingDirectory: p.workingDirectory,
    workingDirectoryAbsent: true,
    authorizationActive: false,
    attemptLedgerAbsent: true,
    nativeLoaded: false,
    nativeQualified: false,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  check(process.argv.length === 3 && process.argv[2] === '--verify-readonly', 'READONLY_ARGUMENT_REQUIRED');
  console.log(JSON.stringify(await verifyReadOnly()));
}
