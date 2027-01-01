// Read-only verifier for Windows Integration Design R10.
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
  assert(d?.format === 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_R10', 'FORMAT_INVALID');
  assert(d.version === 'RL-SV-WIN-INT-DESIGN-R10', 'VERSION_INVALID');
  assert(d.supersedes === 'RL-SV-WIN-INT-DESIGN-R9', 'SUPERSEDES_INVALID');
  assert(d.status === 'DESIGN_ONLY_INACTIVE', 'STATUS_NOT_INACTIVE');
  assert(d.liveOsEnforcement === 'UNVERIFIED', 'LIVE_OS_MUST_BE_UNVERIFIED');
  assert(d.liveProducerCompatibility === 'UNVERIFIED', 'LIVE_PRODUCER_MUST_BE_UNVERIFIED');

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

  const lim = d.unchangedLimits;
  assert(lim.maxEngineWallMs === 45000 && lim.cleanupMaxMs === 30000 && lim.maxOfflineInvocationWallMs === 300000 && lim.reserveOfflineWallMs === 75000 && lim.supervisorAckAllowanceMs === 5000, 'LIMIT_TIMERS_INVALID');
  assert(lim.maxResultBytes === 2097152 && lim.maxCumulativeStudyBytes === 67108864, 'LIMIT_BYTES_INVALID');
  assert(lim.minAvailableBeforeMiB === 2048 && lim.minAvailableDuringMiB === 1536 && lim.minLogicalCpus === 4 && lim.acRequired === true, 'LIMIT_HOST_INVALID');
  assert(lim.monitorIntervalMs === 500 && lim.monitorMaxGapMs === 1000, 'LIMIT_MONITOR_INVALID');
  assert(lim.candidateSuiteTimeoutMs === 180000 && lim.watchdogSuiteTimeoutMs === 180000 && lim.mutationBaselineTimeoutMs === 180000 && lim.syntaxCheckTimeoutMs === 30000 && lim.targetedMutationTimeoutMs === 120000, 'LIMIT_SUITE_INVALID');

  const c1 = d.contracts?.windowsParentWatchdogAndV6Containment;
  assert(c1 != null, 'CONTRACT_1_MISSING');
  assert(c1.expectedV6JobLimits?.flags === 0x2308 && c1.expectedV6JobLimits?.killOnJobClose === true && c1.expectedV6JobLimits?.jobCommitBytes === 268435456 && c1.expectedV6JobLimits?.processCommitBytes === 268435456 && c1.expectedV6JobLimits?.activeProcessLimit === 2, 'V6_LIMITS_INVALID');
  assert(c1.childNodeRuntime?.maxOldSpaceSizeMiB === 128 && c1.childNodeRuntime?.maxObservedPeakJobCommitBytes === 201326592 && c1.childNodeRuntime?.allowedEnvVars?.length === 4, 'CHILD_RUNTIME_INVALID');
  assert(c1.dualTimerPolicy?.workTimeoutMs === 45000 && c1.dualTimerPolicy?.cleanupTimeoutMs === 30000 && c1.dualTimerPolicy?.progressExtendsDeadline === false, 'DUAL_TIMER_INVALID');

  const ul = c1.unifiedLifecycle;
  assert(ul?.supportsAsyncVerify === true && ul.recheckDeadlineAfterVerifyBeforeOpenSuspended === true && ul.recheckDeadlineAfterOpenSuspendedBeforeResume === true && ul.finishOnResumeForbidden === true && ul.finalVerifyRequiredAfterCleanup === true, 'UNIFIED_LIFECYCLE_R3_INVALID');
  assert(ul?.requireResumeAckAndExitBeforeSuccess === true && ul.finalVerifyCoveredByIndependentDeadline === true && ul.rejectLateFinalVerifyAfterDeadline === true && ul.cleanupCappedBySlotEnd === true && ul.disarmBeforeFinalVerifyForbidden === true, 'UNIFIED_LIFECYCLE_R4_INVALID');
  assert(ul?.verifyDllHashBeforeResume === true && ul.verifyAllV6LimitsBeforeResume === true && ul.rejectDuplicateMatchingExit === true && ul.verifyBrokerTerminatedOrExitedOnEveryPath === true, 'UNIFIED_LIFECYCLE_R5_INVALID');
  assert(ul?.requireExplicitFalseForBrokerExit === true && ul.separateKillRequestFromConfirmedTermination === true && ul.validateAndCaptureNonEmptyTokenBeforeLaunch === true, 'UNIFIED_LIFECYCLE_R6_INVALID');
  assert(ul?.enforceMonotonicFiniteClock === true && ul.captureFiniteSlotEndUpfront === true && ul.finalVerifyCannotDeadlockOnThrow === true && ul.terminateJobTreeOnStartupRejection === true, 'UNIFIED_LIFECYCLE_R7_INVALID');
  assert(ul?.cleanupTransitionFullyWrapped === true && ul.validateSchedulerCancelHandleImmediately === true && ul.protectBrokerAndTreeMethodLookupAndCall === true, 'UNIFIED_LIFECYCLE_R8_INVALID');
  assert(ul?.guardExceptionMessageLookupAndStringify === true && ul.fixedFallbackReasonBeforeExceptionInspection === true, 'UNIFIED_LIFECYCLE_R9_INVALID');
  assert(ul?.skipKillRequestOnConfirmedBrokerExit === true, 'SKIP_KILL_ON_EXITED_REQUIRED');

  const su = c1.startupOrdering;
  assert(su?.armTimerBeforeFirstBlockingCall === true && su.initialState === 'LAUNCHING' && su.workState === 'WORK' && (su.steps ?? []).map(s => s.step).join(',') === 'S1,S2,S3,S4,S5,S6', 'STARTUP_ORDERING_INVALID');
  assert((c1.workOrdering?.steps ?? []).map(s => s.step).join(',') === 'W1,W2,W3,W4', 'WORK_STEPS_INVALID');
  assert(c1.cleanupOrdering?.tempRemovedOnlyAfterCloseVerified === true && c1.cleanupOrdering?.parentReleaseFinalizesSessionOnly === true && (c1.cleanupOrdering?.steps ?? []).map(s => s.step).join(',') === 'C1,C2,C3,C4,C5,C6', 'CLEANUP_ORDERING_INVALID');
  assert(c1.finalizationGate?.step === 'F1' && c1.finalizationGate?.boundedState === 'FINAL_VERIFY' && c1.finalizationGate?.disarmBeforeVerify === false, 'FINALIZATION_GATE_INVALID');

  const c2 = d.contracts?.windowsProtectedFilePinProvider;
  assert(c2?.win32CreateFileW?.dwDesiredAccessHex === '0x80000000' && c2.win32CreateFileW.dwShareModeHex === '0x00000001' && c2.win32CreateFileW.allowFileShareWrite === false && c2.win32CreateFileW.allowFileShareDelete === false, 'PIN_CREATEFILE_INVALID');
  assert(c2?.parentHandleSurvival?.duplicateHandleIntoParent === true && c2.parentHandleSurvival.rehashCollectionBeforeFinalPreUnlinkCheck === true, 'PIN_SURVIVAL_INVALID');
  assert(c2?.observableConvergence?.parentBranchesOnInjectedFaultTiming === false && c2.observableConvergence.unifiedPostUnlinkHelperUnavailableOutcome === 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED', 'PIN_CONVERGENCE_INVALID');
  assert(c2?.fourPhaseFailureSemantics?.phase2_postDeletion?.claimRawPreservedAllowed === false && c2.fourPhaseFailureSemantics?.phase3_pinRelease?.swallowExceptionsAllowed === false, 'PIN_PHASES_INVALID');

  const c3 = d.contracts?.boundedQualificationAndPromotionGates;
  const wIds = new Set((c3?.watchdogAndV6Cases ?? []).map(x => x.id));
  const pIds = new Set((c3?.win32PinCases ?? []).map(x => x.id));
  const eIds = new Set((c3?.liveProducerSmokeCases ?? []).map(x => x.id));
  for (let i = 1; i <= 25; i++) assert(wIds.has(`W-Q${i}`), `MISSING_CASE:W-Q${i}`);
  for (let i = 1; i <= 10; i++) assert(pIds.has(`P-Q${i}`), `MISSING_CASE:P-Q${i}`);
  for (let i = 1; i <= 3; i++) assert(eIds.has(`E-Q${i}`), `MISSING_CASE:E-Q${i}`);
  assert(c3?.hostPreconditions?.automaticRetry === false, 'QUAL_RETRY_FORBIDDEN');

  assert(d.baselinePins?.qualifiedV6Dll?.sha256 === 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a', 'V6_DLL_PIN_MISMATCH');
  assert(d.baselinePins?.frozenP12?.packetJson?.sha256 === 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c', 'P12_PIN_MISMATCH');
  assert(d.baselinePins?.designR9?.designJson?.sha256 === '9c32565db2fe4eecbac3be4804e91c2af51394000e20068cbf14141e567f946a', 'R9_DESIGN_PIN_MISMATCH');

  const allCaseIds = new Set([...wIds, ...pIds, ...eIds]);
  const gaps = d.gaps ?? [];
  assert(gaps.length === 29, `GAP_COUNT_INVALID:${gaps.length}`);
  const gapIds = new Set();
  for (const g of gaps) {
    assert(!gapIds.has(g.id), `DUPLICATE_GAP:${g.id}`);
    gapIds.add(g.id);
    assert(typeof g.sourceRef === 'string' && g.sourceRef.includes(':'), `GAP_REF_INVALID:${g.id}`);
    for (const cid of g.linkedQualificationCases ?? []) assert(allCaseIds.has(cid), `GAP_UNKNOWN_CASE:${g.id}:${cid}`);
  }
  for (let i = 1; i <= 29; i++) assert(gapIds.has(`GAP-${i}`), `MISSING_GAP:GAP-${i}`);
  return true;
}

function verifyStrictTap(tapText, expectedCount) {
  assert(!/^\s*Bail out!/m.test(tapText), 'TAP_BAIL_OUT');
  const lines = tapText.replace(/\r\n/g, '\n').split('\n');
  assert(lines[0] === 'TAP version 13' && lines.slice(1).every(l => l !== 'TAP version 13'), 'TAP_HEADER_INVALID');
  const planLines = lines.filter(l => /^1\.\.\d+$/.test(l));
  assert(planLines.length === 1 && planLines[0] === `1..${expectedCount}`, `TAP_PLAN_INVALID:${planLines.join(',')}`);
  const topResults = [];
  for (const line of lines) {
    const m = /^(ok|not ok) (\d+) - (.+)$/.exec(line);
    if (!m) continue;
    const [, verdict, numStr, title] = m;
    assert(!/^0\d/.test(numStr) && !/\s#\s*(SKIP|TODO)\b/i.test(title) && verdict === 'ok', `TAP_RESULT_INVALID:${line}`);
    topResults.push(Number(numStr));
  }
  assert(topResults.length === expectedCount, `TAP_RESULT_COUNT:${topResults.length}:${expectedCount}`);
  for (let i = 0; i < expectedCount; i++) assert(topResults[i] === i + 1, `TAP_SEQUENCE_INVALID:${topResults.join(',')}`);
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
    if (k === 'frozenP12' || /^designR[1-9]$/.test(k)) {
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
    if (g.id === 'GAP-29') {
      const snippet = lines.slice(163, 169).join('\n');
      assert(lines[163].includes('function killBrokerOnce()') && !snippet.includes("observeBrokerLiveness() === 'EXITED'"), 'GAP29_ANCHOR_DRIFT');
    }
  }
});

runCheck('owned_host_v6_cs_constants_match_design', () => {
  const cs = fs.readFileSync(path.join(ROOT, 'calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs'), 'utf8');
  assert(cs.includes('JobCommitLimitBytes = 268435456UL;') && cs.includes('ProcessCommitLimitBytes = 268435456UL;') && cs.includes('ActiveProcessLimit = 2U;') && cs.includes('0x00002000U | 0x00000200U | 0x00000100U | 0x00000008U') && cs.includes('MaximumWorkMs = 300000;') && cs.includes('MaximumCleanupMs = 30000;'), 'CS_CONSTANTS_DRIFT');
});

runCheck('p12_inactive_and_37_pins_intact', () => {
  const execDir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  const pkt = JSON.parse(fs.readFileSync(path.join(execDir, 'packet.json'), 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(execDir, 'approval.confirmatory.json'), 'utf8'));
  assert(pkt.pinnedFiles.length === 37, 'P12_PIN_COUNT');
  for (const pin of pkt.pinnedFiles) assert(sha256File(path.join(ROOT, pin.path)) === pin.sha256, `P12_PIN_DRIFT:${pin.path}`);
  const tpls = fs.readdirSync(execDir).filter(f => f.startsWith('continuation.') && f.endsWith('.json'));
  assert(tpls.length === 6, 'P12_TEMPLATE_COUNT');
  for (const f of tpls) {
    const t = JSON.parse(fs.readFileSync(path.join(execDir, f), 'utf8'));
    assert(t.templateOnly === true && t.authorized === false && t.ownerApproved === false, `P12_TEMPLATE_ACTIVE:${f}`);
  }
  assert(app.authorized === false && app.attemptsAuthorized === 0 && !fs.existsSync(path.join(execDir, 'runs')) && !fs.existsSync(path.join(execDir, 'attempts')), 'P12_STATE_INVALID');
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
  for (const f of pres.files) assert(sha256File(path.join(ROOT, f.path)) === f.sha256, `PROTECTED_DRIFT:${f.path}`);
  const v9 = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/packet.json'), 'utf8'));
  assert(v9.pinnedFiles.length === 21, 'V9_PIN_COUNT');
  for (const p of v9.pinnedFiles) assert(sha256File(path.join(ROOT, p.path)) === p.sha256, `V9_PIN_DRIFT:${p.path}`);
  const recCount = fs.readdirSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records')).filter(f => f.endsWith('.json')).length;
  assert(recCount === 912 && sha256File(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json')) === '267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d' && !fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json')), 'STAGE_DRIFT');
  const vd = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=256', path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs')], { encoding: 'utf8', timeout: 60000 }));
  assert(vd.checksPassed === 27 && vd.invalidDesignsRejected === 45, 'CONF_DESIGN_VERIFIER_DRIFT');
});

const modelPath = path.join(HERE, 'design-r10-protocol-model.mjs');
const protocolTestPath = path.join(HERE, 'design-r10-protocol.test.mjs');
const mutationCheckPath = path.join(HERE, 'mutation-check.mjs');

runCheck('synthetic_protocol_tests_r10', () => {
  for (const fp of [modelPath, protocolTestPath, mutationCheckPath]) {
    const syn = spawnSync(process.execPath, ['--check', fp], { encoding: 'utf8', timeout: 30000 });
    assert(syn.status === 0, `SYNTAX_ERROR:${path.basename(fp)}:${syn.stderr}`);
  }
  const t0 = performance.now();
  const proc = spawnSync(process.execPath, ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', protocolTestPath], { encoding: 'utf8', timeout: 180000 });
  const parentElapsedMs = Number((performance.now() - t0).toFixed(2));
  assert(proc.error == null && proc.status === 0 && parentElapsedMs <= 180000, `PROTOCOL_TEST_FAILED:${proc.status}\n${proc.stdout}\n${proc.stderr}`);
  verifyStrictTap(proc.stdout, 22);
  return { testsPassed: 22, parentElapsedMs, timeoutMs: 180000, syntaxTimeoutMs: 30000, nodeOldSpaceMiB: 256, testConcurrency: 1 };
});

runCheck('behavioral_mutations_r10', () => {
  const proc = spawnSync(process.execPath, ['--max-old-space-size=256', mutationCheckPath], { encoding: 'utf8', timeout: 180000 });
  assert(proc.error == null && proc.status === 0, `MUTATION_CHECK_FAILED:${proc.error?.message ?? proc.status}\n${proc.stdout}\n${proc.stderr}`);
  const mut = JSON.parse(fs.readFileSync(path.join(HERE, 'mutations.json'), 'utf8'));
  assert(mut.totalMutations === 43 && mut.behavioralDetected === 43 && mut.survivors === 0 && mut.syntaxErrors === 0 && mut.timeouts === 0 && mut.baselineDurationMs <= 180000, 'MUTATIONS_INVALID');
  for (const r of mut.results) assert(r.classification === 'BEHAVIORAL' && r.elapsedMs <= 120000, `MUTANT_INVALID:${r.id}`);
  return { totalMutations: mut.totalMutations, behavioralDetected: mut.behavioralDetected, baselineDurationMs: mut.baselineDurationMs, mutationsSha256: sha256File(path.join(HERE, 'mutations.json')) };
});

// 43 in-memory negative-design mutations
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
  ['skip_dll_hash_verification', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.verifyDllHashBeforeResume = false; }],
  ['skip_v6_limits_verification', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.verifyAllV6LimitsBeforeResume = false; }],
  ['allow_duplicate_matching_exit', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.rejectDuplicateMatchingExit = false; }],
  ['allow_live_broker_on_failure', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.verifyBrokerTerminatedOrExitedOnEveryPath = false; }],
  ['treat_unknown_broker_status_as_exited', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.requireExplicitFalseForBrokerExit = false; }],
  ['conflate_kill_request_with_confirmed_exit', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.separateKillRequestFromConfirmedTermination = false; }],
  ['allow_empty_session_token', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.validateAndCaptureNonEmptyTokenBeforeLaunch = false; }],
  ['drop_wq18_case', d => { d.contracts.boundedQualificationAndPromotionGates.watchdogAndV6Cases = d.contracts.boundedQualificationAndPromotionGates.watchdogAndV6Cases.filter(x => x.id !== 'W-Q18'); }],
  ['disable_monotonic_finite_clock', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.enforceMonotonicFiniteClock = false; }],
  ['allow_mutable_slot_end', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.captureFiniteSlotEndUpfront = false; }],
  ['allow_final_verify_deadlock', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.finalVerifyCannotDeadlockOnThrow = false; }],
  ['skip_startup_rejection_terminate_tree', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.terminateJobTreeOnStartupRejection = false; }],
  ['allow_unwrapped_cleanup_arm', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.cleanupTransitionFullyWrapped = false; }],
  ['allow_invalid_scheduler_cancel_handle', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.validateSchedulerCancelHandleImmediately = false; }],
  ['allow_unprotected_broker_method_lookup', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.protectBrokerAndTreeMethodLookupAndCall = false; }],
  ['drop_wq23_case', d => { d.contracts.boundedQualificationAndPromotionGates.watchdogAndV6Cases = d.contracts.boundedQualificationAndPromotionGates.watchdogAndV6Cases.filter(x => x.id !== 'W-Q23'); }],
  ['allow_unguarded_error_message_conversion', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.guardExceptionMessageLookupAndStringify = false; }],
  ['drop_phase_fallback_reasons', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.fixedFallbackReasonBeforeExceptionInspection = false; }],
  ['drop_wq24_case', d => { d.contracts.boundedQualificationAndPromotionGates.watchdogAndV6Cases = d.contracts.boundedQualificationAndPromotionGates.watchdogAndV6Cases.filter(x => x.id !== 'W-Q24'); }],
  ['allow_unconditional_kill_on_exited_broker', d => { d.contracts.windowsParentWatchdogAndV6Containment.unifiedLifecycle.skipKillRequestOnConfirmedBrokerExit = false; }],
  ['drop_wq25_case', d => { d.contracts.boundedQualificationAndPromotionGates.watchdogAndV6Cases = d.contracts.boundedQualificationAndPromotionGates.watchdogAndV6Cases.filter(x => x.id !== 'W-Q25'); }],
];
const negativeResults = [];
for (const [name, mutate] of mutations) {
  const copy = structuredClone(design);
  mutate(copy);
  let rejected = false;
  let reason = null;
  try { validateDesign(copy); } catch (err) { rejected = true; reason = String(err.message); }
  if (!rejected) throw new Error(`NEGATIVE_DESIGN_ACCEPTED:${name}`);
  negativeResults.push({ name, rejected, reason });
}

const out = {
  format: 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_CHECKS_R10',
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
