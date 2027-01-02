// Read-only verifier for Windows Integration Design R1.
// Zero native compilation, loading, process launches, Job Objects, or engine calls.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function assert(cond, code) {
  if (!cond) throw new Error(code);
}

function validateDesign(d) {
  assert(d?.format === 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_R1', 'FORMAT_INVALID');
  assert(d.status === 'DESIGN_ONLY_INACTIVE', 'STATUS_NOT_INACTIVE');
  assert(d.liveOsEnforcement === 'UNVERIFIED', 'LIVE_OS_MUST_BE_UNVERIFIED');
  assert(d.liveProducerCompatibility === 'UNVERIFIED', 'LIVE_PRODUCER_MUST_BE_UNVERIFIED');

  // All execution/build authorizations MUST remain false / 0
  const auth = d.authorization;
  assert(auth && typeof auth === 'object', 'AUTH_MISSING');
  for (const k of [
    'nativeCompilationAuthorized',
    'nativeLoadingAuthorized',
    'processLaunchAuthorized',
    'jobObjectCreationAuthorized',
    'liveEngineAuthorized',
    'physicalExecutionAuthorized',
    'packetActivationAuthorized',
    'automaticRetry',
  ]) {
    assert(auth[k] === false, `AUTH_FLAG_MUST_BE_FALSE:${k}`);
  }
  assert(auth.attemptsAuthorized === 0, 'AUTH_ATTEMPTS_MUST_BE_ZERO');

  // Unchanged core limits
  const lim = d.unchangedLimits;
  assert(lim.maxEngineWallMs === 45000, 'LIMIT_ENGINE_WALL_INVALID');
  assert(lim.cleanupMaxMs === 30000, 'LIMIT_CLEANUP_INVALID');
  assert(lim.maxOfflineInvocationWallMs === 300000, 'LIMIT_OFFLINE_WALL_INVALID');
  assert(lim.reserveOfflineWallMs === 75000, 'LIMIT_OFFLINE_RESERVE_INVALID');
  assert(lim.supervisorAckAllowanceMs === 5000, 'LIMIT_POST_ACK_INVALID');
  assert(lim.maxResultBytes === 2097152, 'LIMIT_RESULT_BYTES_INVALID');
  assert(lim.maxCumulativeStudyBytes === 67108864, 'LIMIT_STUDY_BYTES_INVALID');
  assert(lim.minAvailableBeforeMiB === 2048, 'LIMIT_RAM_BEFORE_INVALID');
  assert(lim.minAvailableDuringMiB === 1536, 'LIMIT_RAM_DURING_INVALID');
  assert(lim.minLogicalCpus === 4, 'LIMIT_CPUS_INVALID');
  assert(lim.acRequired === true, 'LIMIT_AC_REQUIRED_INVALID');
  assert(lim.monitorIntervalMs === 500 && lim.monitorMaxGapMs === 1000, 'LIMIT_MONITOR_INVALID');
  assert(lim.candidateSuiteTimeoutMs === 180000 && lim.watchdogSuiteTimeoutMs === 180000, 'LIMIT_SUITE_TIMEOUT_INVALID');
  assert(lim.mutationBaselineTimeoutMs === 180000 && lim.syntaxCheckTimeoutMs === 30000 && lim.targetedMutationTimeoutMs === 120000, 'LIMIT_MUTATION_TIMEOUT_INVALID');

  // Contract 1: V6 containment
  const c1 = d.contracts?.windowsParentWatchdogAndV6Containment;
  assert(c1 != null, 'CONTRACT_1_MISSING');
  assert(c1.expectedV6JobLimits?.flags === 0x2308, 'V6_FLAGS_INVALID');
  assert(c1.expectedV6JobLimits?.killOnJobClose === true, 'V6_KILL_ON_CLOSE_REQUIRED');
  assert(c1.expectedV6JobLimits?.jobCommitBytes === 268435456, 'V6_JOB_COMMIT_INVALID');
  assert(c1.expectedV6JobLimits?.processCommitBytes === 268435456, 'V6_PROC_COMMIT_INVALID');
  assert(c1.expectedV6JobLimits?.activeProcessLimit === 2, 'V6_ACTIVE_LIMIT_INVALID');
  assert(c1.childNodeRuntime?.maxOldSpaceSizeMiB === 128, 'CHILD_HEAP_INVALID');
  assert(c1.childNodeRuntime?.maxObservedPeakJobCommitBytes === 201326592, 'CHILD_PEAK_COMMIT_INVALID');
  assert(Array.isArray(c1.childNodeRuntime?.allowedEnvVars) && c1.childNodeRuntime.allowedEnvVars.length === 4, 'ENV_ALLOWLIST_INVALID');
  assert(c1.dualTimerPolicy?.workTimeoutMs === 45000 && c1.dualTimerPolicy?.cleanupTimeoutMs === 30000, 'DUAL_TIMER_INVALID');
  assert(c1.dualTimerPolicy?.progressExtendsDeadline === false, 'PROGRESS_EXTENDS_FORBIDDEN');
  assert(c1.stdioFraming?.maxResultFrameBytes === 2097152, 'FRAME_LIMIT_INVALID');

  // Contract 2: Win32 CreateFileW(FILE_SHARE_READ) pin
  const c2 = d.contracts?.windowsProtectedFilePinProvider;
  assert(c2 != null, 'CONTRACT_2_MISSING');
  assert(c2.contractVersion === 'RL_SV_CONFIRMATORY_COLLECTION_PIN_V1', 'PIN_VERSION_INVALID');
  assert(c2.okToken === 'PIN_INTACT_CONFIRMED', 'PIN_OK_TOKEN_INVALID');
  assert(c2.win32CreateFileW?.dwDesiredAccessHex === '0x80000000', 'PIN_ACCESS_INVALID');
  assert(c2.win32CreateFileW?.dwShareModeHex === '0x00000001', 'PIN_SHARE_MODE_INVALID');
  assert(c2.win32CreateFileW?.allowFileShareWrite === false, 'PIN_SHARE_WRITE_FORBIDDEN');
  assert(c2.win32CreateFileW?.allowFileShareDelete === false, 'PIN_SHARE_DELETE_FORBIDDEN');
  assert(c2.win32CreateFileW?.dwCreationDisposition === 3, 'PIN_DISPOSITION_INVALID');
  assert(c2.win32CreateFileW?.dwFlagsAndAttributesHex === '0x00200080', 'PIN_FLAGS_ATTRS_INVALID');
  assert(c2.syncBridge?.maxWaitMs === 5000 && c2.syncBridge?.helperSelfDestructWatchdogMs === 30000, 'PIN_BRIDGE_TIMEOUT_INVALID');

  // Contract 3: Qualification cases
  const c3 = d.contracts?.boundedQualificationAndPromotionGates;
  assert(c3 != null, 'CONTRACT_3_MISSING');
  const wIds = new Set((c3.watchdogAndV6Cases ?? []).map(x => x.id));
  const pIds = new Set((c3.win32PinCases ?? []).map(x => x.id));
  const eIds = new Set((c3.liveProducerSmokeCases ?? []).map(x => x.id));
  for (let i = 1; i <= 8; i++) assert(wIds.has(`W-Q${i}`), `MISSING_CASE:W-Q${i}`);
  for (let i = 1; i <= 6; i++) assert(pIds.has(`P-Q${i}`), `MISSING_CASE:P-Q${i}`);
  for (let i = 1; i <= 3; i++) assert(eIds.has(`E-Q${i}`), `MISSING_CASE:E-Q${i}`);
  assert(c3.hostPreconditions?.automaticRetry === false, 'QUAL_RETRY_FORBIDDEN');

  // Baseline pins
  assert(d.baselinePins?.qualifiedV6Dll?.sha256 === 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a', 'V6_DLL_PIN_MISMATCH');
  assert(d.baselinePins?.frozenP12?.packetJson?.sha256 === 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c', 'P12_PIN_MISMATCH');

  // All 9 gaps present & linked to valid cases
  const allCaseIds = new Set([...wIds, ...pIds, ...eIds]);
  const gaps = d.gaps ?? [];
  assert(gaps.length === 9, `GAP_COUNT_INVALID:${gaps.length}`);
  const gapIds = new Set();
  for (const g of gaps) {
    assert(!gapIds.has(g.id), `DUPLICATE_GAP:${g.id}`);
    gapIds.add(g.id);
    assert(typeof g.sourceRef === 'string' && g.sourceRef.includes(':'), `GAP_REF_INVALID:${g.id}`);
    assert(Array.isArray(g.linkedQualificationCases) && g.linkedQualificationCases.length > 0, `GAP_CASES_MISSING:${g.id}`);
    for (const cid of g.linkedQualificationCases) {
      assert(allCaseIds.has(cid), `GAP_UNKNOWN_CASE:${g.id}:${cid}`);
    }
  }
  for (let i = 1; i <= 9; i++) assert(gapIds.has(`GAP-${i}`), `MISSING_GAP:GAP-${i}`);
  return true;
}

const designPath = path.join(HERE, 'design.json');
const design = JSON.parse(fs.readFileSync(designPath, 'utf8'));
const positiveChecks = [];
function runCheck(name, fn) {
  fn();
  positiveChecks.push({ name, pass: true });
}

runCheck('design_schema_and_invariants', () => validateDesign(design));

runCheck('baseline_repo_pins_match_disk', () => {
  for (const [k, entry] of Object.entries(design.baselinePins)) {
    if (k === 'frozenP12') {
      for (const [pk, pe] of Object.entries(entry)) {
        assert(sha256File(path.join(ROOT, pe.path)) === pe.sha256, `PIN_DRIFT:frozenP12.${pk}`);
      }
    } else if (entry.path) {
      assert(sha256File(path.join(ROOT, entry.path)) === entry.sha256, `PIN_DRIFT:${k}`);
    } else if (entry.externalPath) {
      assert(sha256File(entry.externalPath) === entry.sha256, `PIN_DRIFT:${k}`);
    }
  }
});

runCheck('gap_source_refs_exist_on_disk', () => {
  for (const g of design.gaps) {
    const [rel, lineStr] = g.sourceRef.split(':');
    const fp = path.join(ROOT, rel);
    assert(fs.existsSync(fp), `GAP_SOURCE_MISSING:${g.id}:${rel}`);
    const lineCount = fs.readFileSync(fp, 'utf8').split(/\r?\n/).length;
    const lineNo = Number(lineStr);
    assert(Number.isSafeInteger(lineNo) && lineNo >= 1 && lineNo <= lineCount, `GAP_LINE_INVALID:${g.id}:${lineStr}`);
  }
});

runCheck('owned_host_v6_cs_constants_match_design', () => {
  const cs = fs.readFileSync(path.join(ROOT, 'calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs'), 'utf8');
  assert(cs.includes('JobCommitLimitBytes = 268435456UL;'), 'CS_JOB_COMMIT_DRIFT');
  assert(cs.includes('ProcessCommitLimitBytes = 268435456UL;'), 'CS_PROC_COMMIT_DRIFT');
  assert(cs.includes('ActiveProcessLimit = 2U;'), 'CS_ACTIVE_LIMIT_DRIFT');
  assert(cs.includes('0x00002000U | 0x00000200U | 0x00000100U | 0x00000008U'), 'CS_FLAGS_DRIFT');
  assert(cs.includes('MaximumWorkMs = 300000;'), 'CS_MAX_WORK_DRIFT');
  assert(cs.includes('MaximumCleanupMs = 30000;'), 'CS_MAX_CLEANUP_DRIFT');
});

runCheck('p12_inactive_and_37_pins_intact', () => {
  const execDir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  const pkt = JSON.parse(fs.readFileSync(path.join(execDir, 'packet.json'), 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(execDir, 'approval.confirmatory.json'), 'utf8'));
  assert(pkt.pinnedFiles.length === 37, 'P12_PIN_COUNT');
  for (const pin of pkt.pinnedFiles) {
    assert(sha256File(path.join(ROOT, pin.path)) === pin.sha256, `P12_PIN_DRIFT:${pin.path}`);
  }
  const tpls = fs.readdirSync(execDir).filter(f => f.startsWith('continuation.') && f.endsWith('.json'));
  assert(tpls.length === 6, 'P12_TEMPLATE_COUNT');
  for (const f of tpls) {
    const t = JSON.parse(fs.readFileSync(path.join(execDir, f), 'utf8'));
    assert(t.templateOnly === true && t.authorized === false && t.ownerApproved === false, `P12_TEMPLATE_ACTIVE:${f}`);
  }
  assert(app.authorized === false && app.attemptsAuthorized === 0, 'P12_AUTHORIZED');
  assert(!fs.existsSync(path.join(execDir, 'runs')), 'P12_RUNS_EXIST');
  assert(!fs.existsSync(path.join(execDir, 'attempts')), 'P12_ATTEMPTS_EXIST');
});

runCheck('preservation_archives_protected_v9_empirical_design', () => {
  const archiveDirs = [
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-initial',
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-v2',
    ...Array.from({ length: 11 }, (_, i) => `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p${i + 1}`),
    'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/archive-p13-r2-baseline',
  ];
  let totalFiles = 0;
  for (const rel of archiveDirs) {
    const dir = path.join(ROOT, rel);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const files = m.files ?? m.entries ?? [];
    for (const f of files) {
      const name = f.archivedFile ?? f.archived ?? f.archivedPath ?? f.path ?? f.file ?? f.name ?? f.relPath;
      assert(sha256File(path.join(dir, name)) === f.sha256, `ARCHIVE_DRIFT:${rel}:${name}`);
    }
    totalFiles += files.length;
  }
  assert(archiveDirs.length === 14 && totalFiles === 365, `ARCHIVE_COUNT:${archiveDirs.length}:${totalFiles}`);
  const pres = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-design-r1/preservation.json'), 'utf8'));
  assert(pres.files.length === 599, 'PROTECTED_COUNT');
  for (const f of pres.files) {
    assert(sha256File(path.join(ROOT, f.path)) === f.sha256, `PROTECTED_DRIFT:${f.path}`);
  }
  const v9 = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/packet.json'), 'utf8'));
  assert(v9.pinnedFiles.length === 21, 'V9_PIN_COUNT');
  for (const p of v9.pinnedFiles) assert(sha256File(path.join(ROOT, p.path)) === p.sha256, `V9_PIN_DRIFT:${p.path}`);
  const recCount = fs.readdirSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records')).filter(f => f.endsWith('.json')).length;
  assert(recCount === 912, `RECORD_COUNT:${recCount}`);
  assert(sha256File(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json')) === '267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d', 'EMPIRICAL_DRIFT');
  assert(!fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json')), 'SLOT3_EXISTS');
  const vd = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=256', path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs')], { encoding: 'utf8', timeout: 60000 }));
  assert(vd.checksPassed === 27 && vd.invalidDesignsRejected === 45, 'CONF_DESIGN_VERIFIER_DRIFT');
});

// 10 in-memory negative-design mutations (every one MUST be rejected)
const mutations = [
  ['enable_native_compilation', d => { d.authorization.nativeCompilationAuthorized = true; }],
  ['nonzero_attempts_authorized', d => { d.authorization.attemptsAuthorized = 1; }],
  ['weaken_engine_wall_timeout', d => { d.unchangedLimits.maxEngineWallMs = 60000; }],
  ['add_file_share_delete', d => { d.contracts.windowsProtectedFilePinProvider.win32CreateFileW.dwShareModeHex = '0x00000005'; }],
  ['allow_file_share_write', d => { d.contracts.windowsProtectedFilePinProvider.win32CreateFileW.allowFileShareWrite = true; }],
  ['drop_kill_on_job_close', d => { d.contracts.windowsParentWatchdogAndV6Containment.expectedV6JobLimits.killOnJobClose = false; }],
  ['raise_active_process_limit', d => { d.contracts.windowsParentWatchdogAndV6Containment.expectedV6JobLimits.activeProcessLimit = 4; }],
  ['lower_ram_gate', d => { d.unchangedLimits.minAvailableBeforeMiB = 1024; }],
  ['mismatch_v6_dll_hash', d => { d.baselinePins.qualifiedV6Dll.sha256 = '0'.repeat(64); }],
  ['drop_gap_entry', d => { d.gaps.pop(); }],
];
const negativeResults = [];
for (const [name, mutate] of mutations) {
  const copy = structuredClone(design);
  mutate(copy);
  let rejected = false;
  let reason = null;
  try {
    validateDesign(copy);
  } catch (err) {
    rejected = true;
    reason = String(err.message);
  }
  if (!rejected) throw new Error(`NEGATIVE_DESIGN_ACCEPTED:${name}`);
  negativeResults.push({ name, rejected, reason });
}

const out = {
  format: 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_CHECKS_R1',
  verifiedAt: new Date().toISOString(),
  designSha256: sha256File(designPath),
  status: 'PASS_DESIGN_ONLY_INACTIVE',
  liveOsEnforcement: 'UNVERIFIED',
  liveProducerCompatibility: 'UNVERIFIED',
  checksPassed: positiveChecks.length,
  positiveChecks,
  invalidDesignsRejected: negativeResults.length,
  negativeResults,
};
fs.writeFileSync(path.join(HERE, 'design-checks.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  status: out.status,
  designSha256: out.designSha256,
  checksPassed: out.checksPassed,
  invalidDesignsRejected: out.invalidDesignsRejected,
}, null, 2));
