// Read-only verifier for Windows Integration Design R2.
// Zero native compilation, loading, real process launches, Job Objects, or engine calls.
// Executes only the pure in-memory synthetic protocol reference tests under strict TAP verification.
import { execFileSync, spawnSync } from 'node:child_process';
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
  assert(d?.format === 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_R2', 'FORMAT_INVALID');
  assert(d.version === 'RL-SV-WIN-INT-DESIGN-R2', 'VERSION_INVALID');
  assert(d.supersedes === 'RL-SV-WIN-INT-DESIGN-R1', 'SUPERSEDES_INVALID');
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

  // Contract 1: V6 containment + R2 startup ordering (S1..S6) + cleanup ordering (C1..C6)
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

  const su = c1.startupOrdering;
  assert(su != null, 'STARTUP_ORDERING_MISSING');
  assert(su.armTimerBeforeFirstBlockingCall === true, 'STARTUP_TIMER_MUST_BE_PREARMED');
  assert(su.initialState === 'LAUNCHING' && su.workState === 'WORK', 'STARTUP_STATES_INVALID');
  assert(su.startupTimeoutReason === 'STARTUP_DEADLINE_EXCEEDED', 'STARTUP_REASON_INVALID');
  assert(su.startupRetainsStudyLock === true, 'STARTUP_MUST_RETAIN_LOCK');
  assert(su.originalWorkEndPreservedOnTransition === true, 'STARTUP_MUST_KEEP_WORK_END');
  const suSteps = (su.steps ?? []).map(s => s.step);
  assert(suSteps.join(',') === 'S1,S2,S3,S4,S5,S6', `STARTUP_STEPS_INVALID:${suSteps.join(',')}`);

  const cl = c1.cleanupOrdering;
  assert(cl != null, 'CLEANUP_ORDERING_MISSING');
  assert(cl.brokerClosesNativeHandles === true, 'BROKER_MUST_CLOSE_HANDLES');
  assert(cl.tempRemovedOnlyAfterCloseVerified === true, 'TEMP_REMOVE_AFTER_CLOSE_VERIFIED_REQUIRED');
  assert(cl.parentReleaseFinalizesSessionOnly === true, 'PARENT_RELEASE_SESSION_ONLY_REQUIRED');
  assert(
    Array.isArray(cl.disconnectsFailClosed) &&
      cl.disconnectsFailClosed.includes('BEFORE_C3') &&
      cl.disconnectsFailClosed.includes('BETWEEN_C3_AND_C4') &&
      cl.disconnectsFailClosed.includes('BETWEEN_C4_AND_C5'),
    'CLEANUP_DISCONNECT_COVERAGE_INVALID'
  );
  const clSteps = (cl.steps ?? []).map(s => s.step);
  assert(clSteps.join(',') === 'C1,C2,C3,C4,C5,C6', `CLEANUP_STEPS_INVALID:${clSteps.join(',')}`);

  // Contract 2: Win32 CreateFileW(FILE_SHARE_READ) pin + R2 three-phase failure semantics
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

  const tp = c2.threePhaseFailureSemantics;
  assert(tp != null, 'PIN_THREE_PHASE_MISSING');
  assert(
    tp.phase1_preDeletion?.rawStdoutState === 'PRESERVED' &&
      tp.phase1_preDeletion?.rawDeleted === false &&
      tp.phase1_preDeletion?.reservationRetained === true &&
      tp.phase1_preDeletion?.studyLockRetained === true &&
      tp.phase1_preDeletion?.disposed === false &&
      tp.phase1_preDeletion?.batchOutcome === 'FAILED' &&
      tp.phase1_preDeletion?.continuationGrantIssued === false,
    'PIN_PHASE1_INVALID'
  );
  assert(
    tp.phase2_postDeletion?.claimRawPreservedAllowed === false &&
      Array.isArray(tp.phase2_postDeletion?.rawDeletedAllowedValues) &&
      tp.phase2_postDeletion.rawDeletedAllowedValues.includes(true) &&
      tp.phase2_postDeletion.rawDeletedAllowedValues.includes(null) &&
      !tp.phase2_postDeletion.rawDeletedAllowedValues.includes(false) &&
      tp.phase2_postDeletion?.reservationRetained === true &&
      tp.phase2_postDeletion?.disposed === false &&
      tp.phase2_postDeletion?.studyLockRetained === true &&
      tp.phase2_postDeletion?.batchOutcome === 'FAILED' &&
      tp.phase2_postDeletion?.continuationGrantIssued === false &&
      tp.phase2_postDeletion?.manualAuditRequired === true,
    'PIN_PHASE2_INVALID'
  );
  assert(
    tp.phase3_pinRelease?.swallowExceptionsAllowed === false &&
      tp.phase3_pinRelease?.forceKillPinHelper === true &&
      tp.phase3_pinRelease?.pinReleaseFailedFlag === true &&
      tp.phase3_pinRelease?.studyLockRetained === true &&
      tp.phase3_pinRelease?.batchOutcome === 'FAILED' &&
      tp.phase3_pinRelease?.eligibleForContinuation === false &&
      tp.phase3_pinRelease?.continuationGrantIssued === false,
    'PIN_PHASE3_INVALID'
  );

  // Contract 3: Qualification cases (W-Q1..W-Q10, P-Q1..P-Q9, E-Q1..E-Q3)
  const c3 = d.contracts?.boundedQualificationAndPromotionGates;
  assert(c3 != null, 'CONTRACT_3_MISSING');
  const wIds = new Set((c3.watchdogAndV6Cases ?? []).map(x => x.id));
  const pIds = new Set((c3.win32PinCases ?? []).map(x => x.id));
  const eIds = new Set((c3.liveProducerSmokeCases ?? []).map(x => x.id));
  for (let i = 1; i <= 10; i++) assert(wIds.has(`W-Q${i}`), `MISSING_CASE:W-Q${i}`);
  for (let i = 1; i <= 9; i++) assert(pIds.has(`P-Q${i}`), `MISSING_CASE:P-Q${i}`);
  for (let i = 1; i <= 3; i++) assert(eIds.has(`E-Q${i}`), `MISSING_CASE:E-Q${i}`);
  assert(c3.hostPreconditions?.automaticRetry === false, 'QUAL_RETRY_FORBIDDEN');

  // Baseline pins
  assert(d.baselinePins?.qualifiedV6Dll?.sha256 === 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a', 'V6_DLL_PIN_MISMATCH');
  assert(d.baselinePins?.frozenP12?.packetJson?.sha256 === 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c', 'P12_PIN_MISMATCH');
  assert(d.baselinePins?.designR1?.designJson?.sha256 === '6b6d24d4d678042cd3280df74bcd3c57d52b0668e91a8de1439840e5a0fb8fff', 'R1_DESIGN_PIN_MISMATCH');

  // All 12 gaps present & linked to valid cases
  const allCaseIds = new Set([...wIds, ...pIds, ...eIds]);
  const gaps = d.gaps ?? [];
  assert(gaps.length === 12, `GAP_COUNT_INVALID:${gaps.length}`);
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
  for (let i = 1; i <= 12; i++) assert(gapIds.has(`GAP-${i}`), `MISSING_GAP:GAP-${i}`);
  return true;
}

function verifyStrictTap(tapText, expectedCount) {
  assert(!/^\s*Bail out!/m.test(tapText), 'TAP_BAIL_OUT');
  const lines = tapText.replace(/\r\n/g, '\n').split('\n');
  assert(lines[0] === 'TAP version 13', 'TAP_HEADER_INVALID');
  assert(lines.slice(1).every(l => l !== 'TAP version 13'), 'TAP_DUPLICATE_HEADER');
  const planLines = lines.filter(l => /^1\.\.\d+$/.test(l));
  assert(planLines.length === 1 && planLines[0] === `1..${expectedCount}`, `TAP_PLAN_INVALID:${planLines.join(',')}`);
  const topResults = [];
  for (const line of lines) {
    const m = /^(ok|not ok) (\d+) - (.+)$/.exec(line);
    if (!m) continue;
    const [, verdict, numStr, title] = m;
    assert(!/^0\d/.test(numStr), `TAP_LEADING_ZERO:${numStr}`);
    assert(!/\s#\s*(SKIP|TODO)\b/i.test(title), `TAP_DIRECTIVE_FORBIDDEN:${title}`);
    assert(verdict === 'ok', `TAP_TEST_FAILED:${numStr}:${title}`);
    topResults.push(Number(numStr));
  }
  assert(topResults.length === expectedCount, `TAP_RESULT_COUNT:${topResults.length}:${expectedCount}`);
  for (let i = 0; i < expectedCount; i++) {
    assert(topResults[i] === i + 1, `TAP_SEQUENCE_INVALID:${topResults.join(',')}`);
  }
}

const designPath = path.join(HERE, 'design.json');
const design = JSON.parse(fs.readFileSync(designPath, 'utf8'));
const positiveChecks = [];
function runCheck(name, fn) {
  const detail = fn();
  positiveChecks.push(detail === undefined ? { name, pass: true } : { name, pass: true, ...detail });
}

runCheck('design_schema_and_invariants', () => validateDesign(design));

runCheck('baseline_repo_pins_match_disk', () => {
  for (const [k, entry] of Object.entries(design.baselinePins)) {
    if (k === 'frozenP12' || k === 'designR1') {
      for (const [pk, pe] of Object.entries(entry)) {
        assert(sha256File(path.join(ROOT, pe.path)) === pe.sha256, `PIN_DRIFT:${k}.${pk}`);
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
    const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/);
    const lineNo = Number(lineStr);
    assert(Number.isSafeInteger(lineNo) && lineNo >= 1 && lineNo <= lines.length, `GAP_LINE_INVALID:${g.id}:${lineStr}`);
    if (g.id === 'GAP-10') {
      assert(lines.slice(155, 163).join('\n').includes('openSuspended') && lines.slice(155, 163).join('\n').includes('arm(workEnd)'), 'GAP10_ANCHOR_DRIFT');
    } else if (g.id === 'GAP-11') {
      assert(lines.slice(104, 118).join('\n').includes('complete(proof)') && lines.slice(104, 118).join('\n').includes('job.release()'), 'GAP11_ANCHOR_DRIFT');
    } else if (g.id === 'GAP-12') {
      assert(lines[1583].includes('unlinkSync(absPath)') && lines[1708].includes('AFTER_UNLINK') && lines[1774].includes('AFTER_UNLINK_RECOVERY') && lines[1823].includes('pin.release()'), 'GAP12_ANCHOR_DRIFT');
    }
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

const protocolTestPath = path.join(HERE, 'design-r2-protocol.test.mjs');
runCheck('synthetic_protocol_tests_r2', () => {
  const t0 = performance.now();
  const proc = spawnSync(
    process.execPath,
    ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', protocolTestPath],
    { encoding: 'utf8', timeout: 30000 }
  );
  const parentElapsedMs = Number((performance.now() - t0).toFixed(2));
  assert(proc.error == null, `PROTOCOL_TEST_SPAWN_ERROR:${proc.error?.message}`);
  assert(proc.status === 0, `PROTOCOL_TEST_FAILED:exit=${proc.status}\n${proc.stdout}\n${proc.stderr}`);
  assert(parentElapsedMs <= 30000, `PROTOCOL_TEST_TIMEOUT:${parentElapsedMs}`);
  verifyStrictTap(proc.stdout, 3);
  return { testsPassed: 3, parentElapsedMs, timeoutMs: 30000, nodeOldSpaceMiB: 256, testConcurrency: 1 };
});

// 14 in-memory negative-design mutations (10 from R1 + 4 new R2 mutations — every one MUST be rejected)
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
  ['arm_timer_after_open_suspended', d => { d.contracts.windowsParentWatchdogAndV6Containment.startupOrdering.armTimerBeforeFirstBlockingCall = false; }],
  ['temp_removed_before_close_verified', d => { d.contracts.windowsParentWatchdogAndV6Containment.cleanupOrdering.tempRemovedOnlyAfterCloseVerified = false; }],
  ['swallow_pin_release_error', d => { d.contracts.windowsProtectedFilePinProvider.threePhaseFailureSemantics.phase3_pinRelease.swallowExceptionsAllowed = true; }],
  ['claim_raw_preserved_after_unlink', d => { d.contracts.windowsProtectedFilePinProvider.threePhaseFailureSemantics.phase2_postDeletion.claimRawPreservedAllowed = true; }],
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
  format: 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_CHECKS_R2',
  verifiedAt: new Date().toISOString(),
  designSha256: sha256File(designPath),
  protocolTestSha256: sha256File(protocolTestPath),
  verifierSha256: sha256File(fileURLToPath(import.meta.url)),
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
  protocolTestSha256: out.protocolTestSha256,
  verifierSha256: out.verifierSha256,
  checksPassed: out.checksPassed,
  invalidDesignsRejected: out.invalidDesignsRejected,
}, null, 2));
