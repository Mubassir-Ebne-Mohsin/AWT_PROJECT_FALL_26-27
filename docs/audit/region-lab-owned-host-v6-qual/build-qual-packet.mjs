import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = 'C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE';
const QUAL_DIR_AUDIT = path.join(ROOT, 'docs', 'audit', 'region-lab-owned-host-v6-qual');
const HARNESS_PATH = path.join(QUAL_DIR_AUDIT, 'Run-V6NativeQualification.ps1');
const BUILD_V2_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-owned-host-v6-build-binding-v2');

const CANDIDATE_DLL = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll';
const NODE_EXE = 'C:\\Program Files\\nodejs\\node.exe';
const POWER_EXE = path.join(ROOT, 'calibration', 'region-lab', 'native', 'timing-r2-win32-power-status-v2.exe');
const QUAL_WORK_DIR = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-qual-b757bebe0205c9b9071570389482b765';

function sha256File(p) {
  return createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

const buildV2Plan = JSON.parse(fs.readFileSync(path.join(BUILD_V2_DIR, 'bound-plan.json'), 'utf8'));

const packet = {
  format: 'RL_SV_V6_NATIVE_QUAL_1',
  id: 'rl-sv-owned-host-v6-qual-1',
  buildV2Evidence: {
    boundPlanPath: 'docs/audit/region-lab-owned-host-v6-build-binding-v2/bound-plan.json',
    boundPlanSha256: sha256File(path.join(BUILD_V2_DIR, 'bound-plan.json')),
    attemptPath: 'docs/audit/region-lab-owned-host-v6-build-binding-v2/attempt.v6-build-v2.json',
    attemptSha256: sha256File(path.join(BUILD_V2_DIR, 'attempt.v6-build-v2.json')),
    buildResultPath: 'docs/audit/region-lab-owned-host-v6-build-binding-v2/build-result.json',
    buildResultSha256: sha256File(path.join(BUILD_V2_DIR, 'build-result.json')),
  },
  source: buildV2Plan.source,
  candidateDll: {
    path: CANDIDATE_DLL,
    fileBytes: fs.statSync(CANDIDATE_DLL).size,
    sha256: sha256File(CANDIDATE_DLL),
  },
  runtime: {
    nodeExe: NODE_EXE,
    nodeVersion: process.version,
    nodeSha256: sha256File(NODE_EXE),
    arch: process.arch,
  },
  powerHelper: {
    path: POWER_EXE,
    sha256: sha256File(POWER_EXE),
  },
  harness: {
    path: 'docs/audit/region-lab-owned-host-v6-qual/Run-V6NativeQualification.ps1',
    sha256: sha256File(HARNESS_PATH),
  },
  workingDirectory: QUAL_WORK_DIR,
  workingDirectoryExistsAtReview: fs.existsSync(QUAL_WORK_DIR),
  jobContract: {
    requiredFlags: 0x2308,
    jobCommitBytes: 268435456,
    processCommitBytes: 268435456,
    activeProcessLimit: 2,
  },
  cases: [
    { id: 'Q1', name: 'Suspended launch, exact Job readback, clean exit 0, stdout capture, verified close' },
    { id: 'Q2', name: 'Wall-timeout auto-termination (400 ms -> exit 124, zero survivors)' },
    { id: 'Q3', name: 'Explicit TerminateAndVerify (exit 125, zero survivors)' },
    { id: 'Q4', name: 'ActiveProcessLimit=2 blocks 3rd concurrent process, tree kill clears all PIDs' },
    { id: 'Q5', name: 'Negative contract rejections (bad hash, non-node.exe, forbidden env var, outside TEMP)' },
  ],
  limits: {
    totalWallMs: 60000,
    cleanupMs: 30000,
    automaticRetry: false,
    minAvailableBeforeMiB: 2048,
    minAvailableDuringMiB: 1536,
    minCpus: 4,
    acRequired: true,
    maxArtifactBytes: 67108864,
  },
  authorization: {
    nativeQualification: false,
    v5Overwrite: false,
    copyToNativeDir: false,
    physicalWorkload: false,
    attemptsAuthorized: 0,
  },
  nativeLoaded: false,
  nativeQualified: false,
  protectedInventorySha256: buildV2Plan.protectedInventorySha256,
  protectedFiles: buildV2Plan.protectedFiles,
};

const packetPath = path.join(QUAL_DIR_AUDIT, 'packet.json');
fs.writeFileSync(packetPath, JSON.stringify(packet, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
console.log(JSON.stringify({
  packetPath,
  packetSha256: sha256File(packetPath),
  harnessSha256: packet.harness.sha256,
  candidateDllSha256: packet.candidateDll.sha256,
  nodeSha256: packet.runtime.nodeSha256,
}, null, 2));
