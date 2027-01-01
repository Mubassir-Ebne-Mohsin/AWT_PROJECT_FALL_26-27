// Read-only verifier for Windows Integration Design R4.
// Zero native compilation, loading, real process launches, Job Objects, or engine calls.
// Runs pure in-memory protocol tests and disposable-temp-dir behavioral mutations under 180/30/120 s limits.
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
  assert(d?.format === 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_R4', 'FORMAT_INVALID');
  assert(d.version === 'RL-SV-WIN-INT-DESIGN-R4', 'VERSION_INVALID');
  assert(d.supersedes === 'RL-SV-WIN-INT-DESIGN-R3', 'SUPERSEDES_INVALID');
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

  // Contract 1: V6 containment + unified lifecycle (S1..S6 -> W1..W4 -> C1..C6 -> F1)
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

  const ul = c1.unifiedLifecycle;
  assert(ul != null, 'UNIFIED_LIFECYCLE_MISSING');
  assert(ul.supportsAsyncVerify === true, 'ASYNC_VERIFY_REQUIRED');
  assert(ul.recheckDeadlineAfterVerifyBeforeOpenSuspended === true, 'RECHECK_AFTER_VERIFY_REQUIRED');
  assert(ul.recheckDeadlineAfterOpenSuspendedBeforeResume === true, 'RECHECK_AFTER_OPEN_REQUIRED');
  assert(ul.finishOnResumeForbidden === true, 'FINISH_ON_RESUME_FORBIDDEN');
  assert(ul.finalVerifyRequiredAfterCleanup === true, 'FINAL_VERIFY_REQUIRED');
  assert(ul.requireResumeAckAndExitBeforeSuccess === true, 'RESUME_ACK_AND_EXIT_REQUIRED');
  assert(ul.finalVerifyCoveredByIndependentDeadline === true, 'F1_INDEPENDENT_DEADLINE_REQUIRED');
  assert(ul.rejectLateFinalVerifyAfterDeadline === true, 'F1_REJECT_LATE_REQUIRED');
  assert(ul.cleanupCappedBySlotEnd === true, 'CLEANUP_CAP_SLOT_END_REQUIRED');
  assert(ul.disarmBeforeFinalVerifyForbidden === true, 'DISARM_BEFORE_F1_FORBIDDEN');

  const su = c1.startupOrdering;
  assert(su != null, 'STARTUP_ORDERING_MISSING');
  assert(su.armTimerBeforeFirstBlockingCall === true, 'STARTUP_TIMER_MUST_BE_PREARMED');
  assert(su.initialState === 'LAUNCHING' && su.workState === 'WORK', 'STARTUP_STATES_INVALID');
  assert(su.startupTimeoutReason === 'STARTUP_DEADLINE_EXCEEDED', 'STARTUP_REASON_INVALID');
  assert(su.startupRetainsStudyLock === true, 'STARTUP_MUST_RETAIN_LOCK');
  assert(su.originalWorkEndPreservedOnTransition === true, 'STARTUP_MUST_KEEP_WORK_END');
  assert((su.steps ?? []).map(s => s.step).join(',') === 'S1,S2,S3,S4,S5,S6', 'STARTUP_STEPS_INVALID');

  assert((c1.workOrdering?.steps ?? []).map(s => s.step).join(',') === 'W1,W2,W3,W4', 'WORK_STEPS_INVALID');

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
  assert((cl.steps ?? []).map(s => s.step).join(',') === 'C1,C2,C3,C4,C5,C6', 'CLEANUP_STEPS_INVALID');

  const fg = c1.finalizationGate;
  assert(fg?.step === 'F1' && fg.boundedState === 'FINAL_VERIFY' && fg.disarmBeforeVerify === false && fg.deadlineExceededReason === 'FINAL_BINDING_DEADLINE_EXCEEDED', 'FINALIZATION_GATE_INVALID');

  // Contract 2: Win32 CreateFileW(FILE_SHARE_READ) + parent handle survival + observable convergence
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

  const phs = c2.parentHandleSurvival;
  assert(phs != null, 'PARENT_HANDLE_SURVIVAL_MISSING');
  assert(phs.duplicateHandleIntoParent === true, 'DUPLICATE_HANDLE_REQUIRED');
  assert(phs.win32Api === 'DuplicateHandle', 'PARENT_SURVIVAL_API_INVALID');
  assert(phs.failClosedIfDuplicateHandleFails === true, 'DUP_HANDLE_FAIL_CLOSED_REQUIRED');
  assert(phs.rehashCollectionBeforeFinalPreUnlinkCheck === true, 'REHASH_BEFORE_FINAL_CHECK_REQUIRED');
  assert(phs.protectionSurvivesHelperDeathAfterFinalCheck === true, 'SURVIVAL_AFTER_FINAL_CHECK_REQUIRED');

  const oc = c2.observableConvergence;
  assert(oc != null, 'OBSERVABLE_CONVERGENCE_MISSING');
  assert(oc.parentBranchesOnInjectedFaultTiming === false, 'NO_UNOBSERVABLE_TIMING_BRANCH');
  assert(oc.unifiedPostUnlinkHelperUnavailableOutcome === 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED', 'UNIFIED_OUTCOME_INVALID');

  const fp = c2.fourPhaseFailureSemantics;
  assert(fp != null, 'PIN_FOUR_PHASE_MISSING');
  assert(
    fp.phase1a_preFinalCheck?.rawStdoutState === 'PRESERVED' &&
      fp.phase1a_preFinalCheck?.rawDeleted === false &&
      fp.phase1a_preFinalCheck?.reservationRetained === true &&
      fp.phase1a_preFinalCheck?.studyLockRetained === true &&
      fp.phase1a_preFinalCheck?.disposed === false &&
      fp.phase1a_preFinalCheck?.batchOutcome === 'FAILED' &&
      fp.phase1a_preFinalCheck?.continuationGrantIssued === false,
    'PIN_PHASE1A_INVALID'
  );
  assert(
    fp.phase1b_afterFinalCheckBeforeUnlink?.collectionProtectedByParentHandle === true &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.claimRawPreservedAllowed === false &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.cleanupOutcomes?.includes('POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED') &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.rawDeletedAllowedValues?.includes(true) &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.rawDeletedAllowedValues?.includes(null) &&
      !fp.phase1b_afterFinalCheckBeforeUnlink?.rawDeletedAllowedValues?.includes(false) &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.reservationRetained === true &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.disposed === false &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.studyLockRetained === true &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.batchOutcome === 'FAILED' &&
      fp.phase1b_afterFinalCheckBeforeUnlink?.manualAuditRequired === true,
    'PIN_PHASE1B_INVALID'
  );
  assert(
    fp.phase2_postDeletion?.claimRawPreservedAllowed === false &&
      fp.phase2_postDeletion?.cleanupOutcomes?.includes('POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED') &&
      fp.phase2_postDeletion?.rawDeletedAllowedValues?.includes(true) &&
      fp.phase2_postDeletion?.rawDeletedAllowedValues?.includes(null) &&
      !fp.phase2_postDeletion?.rawDeletedAllowedValues?.includes(false) &&
      fp.phase2_postDeletion?.reservationRetained === true &&
      fp.phase2_postDeletion?.disposed === false &&
      fp.phase2_postDeletion?.studyLockRetained === true &&
      fp.phase2_postDeletion?.batchOutcome === 'FAILED' &&
      fp.phase2_postDeletion?.continuationGrantIssued === false &&
      fp.phase2_postDeletion?.manualAuditRequired === true,
    'PIN_PHASE2_INVALID'
  );
  assert(
    fp.phase3_pinRelease?.swallowExceptionsAllowed === false &&
      fp.phase3_pinRelease?.forceKillPinHelper === true &&
      fp.phase3_pinRelease?.pinReleaseFailedFlag === true &&
      fp.phase3_pinRelease?.studyLockRetained === true &&
      fp.phase3_pinRelease?.batchOutcome === 'FAILED' &&
      fp.phase3_pinRelease?.eligibleForContinuation === false &&
      fp.phase3_pinRelease?.continuationGrantIssued === false,
    'PIN_PHASE3_INVALID'
  );

  // Contract 3: Qualification cases (W-Q1..W-Q13, P-Q1..P-Q10, E-Q1..E-Q3)
  const c3 = d.contracts?.boundedQualificationAndPromotionGates;
  assert(c3 != null, 'CONTRACT_3_MISSING');
  const wIds = new Set((c3.watchdogAndV6Cases ?? []).map(x => x.id));
  const pIds = new Set((c3.win32PinCases ?? []).map(x => x.id));
  const eIds = new Set((c3.liveProducerSmokeCases ?? []).map(x => x.id));
  for (let i = 1; i <= 13; i++) assert(wIds.has(`W-Q${i}`), `MISSING_CASE:W-Q${i}`);
  for (let i = 1; i <= 10; i++) assert(pIds.has(`P-Q${i}`), `MISSING_CASE:P-Q${i}`);
  for (let i = 1; i <= 3; i++) assert(eIds.has(`E-Q${i}`), `MISSING_CASE:E-Q${i}`);
  assert(c3.hostPreconditions?.automaticRetry === false, 'QUAL_RETRY_FORBIDDEN');

  // Baseline pins
  assert(d.baselinePins?.qualifiedV6Dll?.sha256 === 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a', 'V6_DLL_PIN_MISMATCH');
  assert(d.baselinePins?.frozenP12?.packetJson?.sha256 === 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c', 'P12_PIN_MISMATCH');
  assert(d.baselinePins?.designR3?.designJson?.sha256 === '115ab2ba36a842ec6530888a7ca0005e22efcc706dd5f63a4c609c2cbe441ad1', 'R3_DESIGN_PIN_MISMATCH');
  assert(d.baselinePins?.designR2?.designJson?.sha256 === '7f7f62a8ed9ef0535457abc54bd61b998e035a29d0c7036f86fa7e9b37f539ce', 'R2_DESIGN_PIN_MISMATCH');
  assert(d.baselinePins?.designR1?.designJson?.sha256 === '6b6d24d4d678042cd3280df74bcd3c57d52b0668e91a8de1439840e5a0fb8fff', 'R1_DESIGN_PIN_MISMATCH');

  // All 17 gaps present & linked to valid cases
  const allCaseIds = new Set([...wIds, ...pIds, ...eIds]);
  const gaps = d.gaps ?? [];
  assert(gaps.length === 17, `GAP_COUNT_INVALID:${gaps.length}`);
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
  for (let i = 1; i <= 17; i++) assert(gapIds.has(`GAP-${i}`), `MISSING_GAP:GAP-${i}`);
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
    if (k === 'frozenP12' || k === 'designR1' || k === 'designR2' || k === 'designR3') {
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
    } else if (g.id === 'GAP-13') {
      assert(lines[53].includes('port.verify()') && lines[55].includes('openSuspended') && lines[67].includes('finish({ ok: true'), 'GAP13_ANCHOR_DRIFT');
    } else if (g.id === 'GAP-14') {
      assert(lines[1561].includes("verifyPinIntact('BEFORE_UNLINK')") && lines[1583].includes('unlinkSync(absPath)'), 'GAP14_ANCHOR_DRIFT');
    } else if (g.id === 'GAP-15') {
      assert(lines[61].includes('async function finish(') && lines[66].includes('disarm()') && lines[72].includes('await port.verify()'), 'GAP15_ANCHOR_DRIFT');
    } else if (g.id === 'GAP-16') {
      assert(lines[255].includes('function receive(event)') && lines[342].includes('await job.resume(receive)'), 'GAP16_ANCHOR_DRIFT');
    } else if (g.id === 'GAP-17') {
      assert(lines[497].includes('try {') && lines.slice(497, 515).join('\n').includes('AFTER_UNLINK') && lines.slice(497, 515).join('\n').includes('PHASE1B_AFTER_FINAL_CHECK_BEFORE_UNLINK_CRASH'), 'GAP17_ANCHOR_DRIFT');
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

const modelPath = path.join(HERE, 'design-r4-protocol-model.mjs');
const protocolTestPath = path.join(HERE, 'design-r4-protocol.test.mjs');
const mutationCheckPath = path.join(HERE, 'mutation-check.mjs');

runCheck('synthetic_protocol_tests_r4', () => {
  for (const fp of [modelPath, protocolTestPath, mutationCheckPath]) {
    const syn = spawnSync(process.execPath, ['--check', fp], { encoding: 'utf8', timeout: 30000 });
    assert(syn.status === 0, `SYNTAX_ERROR:${path.basename(fp)}:${syn.stderr}`);
  }
  const t0 = performance.now();
  const proc = spawnSync(
    process.execPath,
    ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', protocolTestPath],
    { encoding: 'utf8', timeout: 180000 }
  );
  const parentElapsedMs = Number((performance.now() - t0).toFixed(2));
  assert(proc.error == null, `PROTOCOL_TEST_SPAWN_ERROR:${proc.error?.message}`);
  assert(proc.status === 0, `PROTOCOL_TEST_FAILED:exit=${proc.status}\n${proc.stdout}\n${proc.stderr}`);
  assert(parentElapsedMs <= 180000, `PROTOCOL_TEST_TIMEOUT:${parentElapsedMs}`);
  verifyStrictTap(proc.stdout, 10);
  return { testsPassed: 10, parentElapsedMs, timeoutMs: 180000, syntaxTimeoutMs: 30000, nodeOldSpaceMiB: 256, testConcurrency: 1 };
});

runCheck('behavioral_mutations_r4', () => {
  const proc = spawnSync(process.execPath, ['--max-old-space-size=256', mutationCheckPath], { encoding: 'utf8', timeout: 180000 });
  assert(proc.error == null, `MUTATION_CHECK_SPAWN_ERROR:${proc.error?.message}`);
  assert(proc.status === 0, `MUTATION_CHECK_FAILED:exit=${proc.status}\n${proc.stdout}\n${proc.stderr}`);
  const mut = JSON.parse(fs.readFileSync(path.join(HERE, 'mutations.json'), 'utf8'));
  assert(mut.totalMutations === 18 && mut.behavioralDetected === 18, `MUTATIONS_INCOMPLETE:${mut.behavioralDetected}/${mut.totalMutations}`);
  assert(mut.survivors === 0 && mut.syntaxErrors === 0 && mut.timeouts === 0, 'MUTATIONS_NON_BEHAVIORAL');
  assert(mut.baselineDurationMs <= 180000, `MUTATION_BASELINE_TIMEOUT:${mut.baselineDurationMs}`);
  for (const r of mut.results) {
    assert(r.classification === 'BEHAVIORAL' && r.elapsedMs <= 120000, `MUTANT_INVALID:${r.id}`);
  }
  return {
    totalMutations: mut.totalMutations,
    behavioralDetected: mut.behavioralDetected,
    baselineDurationMs: mut.baselineDurationMs,
    mutationsSha256: sha256File(path.join(HERE, 'mutations.json')),
  };
});

// 22 in-memory negative-design mutations (18 from R3 + 4 new R4 mutations — every one MUST be rejected)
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
  ['swallow_pin_release_error', d => { d.contracts.windowsProtectedFilePinProvider.fourPhaseFailureSemantics.phase3_pinRelease.swallowExceptionsAllowed = true; }],
  ['claim_raw_preserved_after_unlink', d => { d.contracts.windowsProtectedFilePinProvider.fourPhaseFailureSemantics.phase2_postDeletion.claimRawPreservedAllowed = true; }],
  ['finish_on_resume_without_exit', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.finishOnResumeForbidden = false; }],
  ['allow_open_suspended_after_late_verify', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.recheckDeadlineAfterVerifyBeforeOpenSuspended = false; }],
  ['disable_parent_handle_duplication', d => { d.contracts.windowsProtectedFilePinProvider.parentHandleSurvival.duplicateHandleIntoParent = false; }],
  ['hash_after_final_pre_unlink_check', d => { d.contracts.windowsProtectedFilePinProvider.parentHandleSurvival.rehashCollectionBeforeFinalPreUnlinkCheck = false; }],
  ['disarm_timer_before_final_verify', d => { d.contracts.windowsParentWatchdogAndV6Containment.finalizationGate.disarmBeforeVerify = true; }],
  ['accept_late_final_verify_result', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.rejectLateFinalVerifyAfterDeadline = false; }],
  ['allow_exit_without_resume_ack', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.requireResumeAckAndExitBeforeSuccess = false; }],
  ['distinguish_phase1b_by_unobservable_label', d => { d.contracts.windowsProtectedFilePinProvider.observableConvergence.parentBranchesOnInjectedFaultTiming = true; }],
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
  format: 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_CHECKS_R4',
  verifiedAt: new Date().toISOString(),
  designSha256: sha256File(designPath),
  protocolModelSha256: sha256File(modelPath),
  protocolTestSha256: sha256File(protocolTestPath),
  mutationCheckSha256: sha256File(mutationCheckPath),
  mutationsSha256: sha256File(path.join(HERE, 'mutations.json')),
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
  protocolModelSha256: out.protocolModelSha256,
  protocolTestSha256: out.protocolTestSha256,
  mutationCheckSha256: out.mutationCheckSha256,
  mutationsSha256: out.mutationsSha256,
  verifierSha256: out.verifierSha256,
  checksPassed: out.checksPassed,
  invalidDesignsRejected: out.invalidDesignsRejected,
}, null, 2));
