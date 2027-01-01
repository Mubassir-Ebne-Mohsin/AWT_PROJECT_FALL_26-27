import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

// Preserved original limits (NOT raised)
export const BASELINE_TIMEOUT_MS = 180000;
export const SYNTAX_TIMEOUT_MS = 30000;
export const TARGETED_TIMEOUT_MS = 120000;

const P13_REL = 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1';
const V6_MODEL_REL = 'calibration/region-lab/pilots/owned-host-v6-source';
const V6_ADP_REL = 'calibration/region-lab/pilots/service-variability-r3-eng-v3';

const MUTATIONS = [
  // engine-adapter.mjs (OWM_01–OWM_05)
  { id: 'OWM_01_DISABLE_45S_ENGINE_WALL_CHECK', file: `${P13_REL}/engine-adapter.mjs`, pattern: '^T01\\.', find: 'if (!Number.isFinite(wallMs) || wallMs < 0 || wallMs > maxEngineWallMs) {', replace: 'if (false) {', expected: '45,000.001 / 45,001 ms overrun rejected post-return' },
  { id: 'OWM_02_ACCEPT_NEGATIVE_ENGINE_CLOCK', file: `${P13_REL}/engine-adapter.mjs`, pattern: '^T03\\.', find: 'if (!Number.isFinite(wallMs) || wallMs < 0 || wallMs > maxEngineWallMs) {', replace: 'if (!Number.isFinite(wallMs) || wallMs > maxEngineWallMs) {', expected: 'negative engine clock delta rejected' },
  { id: 'OWM_03_OFF_BY_ONE_45S_BOUNDARY', file: `${P13_REL}/engine-adapter.mjs`, pattern: '^T01\\.', find: 'if (!Number.isFinite(wallMs) || wallMs < 0 || wallMs > maxEngineWallMs) {', replace: 'if (!Number.isFinite(wallMs) || wallMs < 0 || wallMs >= maxEngineWallMs) {', expected: 'exact 45,000 ms passes boundary check' },
  { id: 'OWM_04_SKIP_FINAL_BINDING_VERIFY', file: `${P13_REL}/engine-adapter.mjs`, pattern: '^T07\\.', find: '      if (engineEntered) {', replace: '      if (false) {', expected: 'final binding.verify() runs on every engine exit' },
  { id: 'OWM_05_ALLOW_ABOVE_CEILING_WALL_OVERRIDE', file: `${P13_REL}/engine-adapter.mjs`, pattern: '^T10\\.', find: '      value <= ceiling,', replace: '      true,', expected: 'above-ceiling maxEngineWallMs override rejected' },
  // runner.mjs (OWM_06–OWM_11)
  { id: 'OWM_06_DISABLE_5S_OBSERVER_ACK_DEADLINE', file: `${P13_REL}/runner.mjs`, pattern: '^T01\\.', find: '    observedPostAckElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,', replace: '    true,', expected: '5,001 ms post-ack observer delay fails closed' },
  { id: 'OWM_07_DISABLE_GRANT_PRECOMMIT_5S_DEADLINE', file: `${P13_REL}/runner.mjs`, pattern: '^T08\\.', find: '                  elapsed <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,\n                  `CONTINUATION_GRANT_POST_ACK_WALL_ALLOWANCE_EXCEEDED:${elapsed}`', replace: '                  true,\n                  `CONTINUATION_GRANT_POST_ACK_WALL_ALLOWANCE_EXCEEDED:${elapsed}`', expected: '5,001 ms continuation-grant pre-commit delay fails closed' },
  { id: 'OWM_08_IGNORE_OBSERVER_FAILURE', file: `${P13_REL}/runner.mjs`, pattern: '^T05\\.', find: '  if (verifiedObs == null || recErr != null) {\n    return failWithDurableConflict(', replace: "  if (verifiedObs == null || recErr != null) {\n    return freeze({ status: 'VERIFIED_COMPLETED', eligibleForContinuation: true, observerAckSha256: null, continuationGrantSha256: null, observedPostAckElapsedMs: 0, error: null, postPublishDiagnostic: null, observerReconciliation: null });\n    return failWithDurableConflict(", expected: 'observer failure revokes and blocks grant' },
  { id: 'OWM_09_IGNORE_SURVIVING_DESCENDANTS', file: `${P13_REL}/runner.mjs`, pattern: '^T05\\.', find: "  check(outcome.activeAfter === 0 && outcome.pidsAfter === 0 && outcome.tempRemoved === true, 'CLEANUP_INCOMPLETE');", replace: "  check(outcome.tempRemoved === true, 'CLEANUP_INCOMPLETE');", expected: 'activeAfter > 0 / pidsAfter > 0 rejected' },
  { id: 'OWM_10_IGNORE_CLEANUP_30S_DEADLINE', file: `${P13_REL}/runner.mjs`, pattern: '^T06\\.', find: '  check(outcome.cleanupDurationMs <= CONFIRMATORY_LIMITS.cleanupMaxMs, `CLEANUP_WALL_EXCEEDED:${outcome.cleanupDurationMs}`);', replace: '  // mutation: skipped cleanup 30s check', expected: '30,001 ms cleanup duration rejected' },
  { id: 'OWM_11_REDISPATCH_UNRESOLVED_INTERRUPTED_ROLE', file: `${P13_REL}/runner.mjs`, pattern: '^T08\\.', find: '        if (initialDiskScan.unresolvedInterruptedRoleKeys.has(entry.roleKey)) {', replace: '        if (false) {', expected: 'orphaned admitted marker skips redispatch' },
  // storage-store.mjs (OWM_12–OWM_13)
  { id: 'OWM_12_ALLOW_CONTINUATION_WITHOUT_GRANT', file: `${P13_REL}/storage-store.mjs`, pattern: '^T08\\.', find: '    check(base.grantProbe.exists, `PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK:${unitId}`);', replace: '    if (!base.grantProbe.exists) return freeze({ ...base, continuationGrant: null, continuationGrantSha256: null });', expected: 'observer-ack alone cannot authorize continuation' },
  { id: 'OWM_13_IGNORE_RETAINED_STUDY_LOCK', file: `${P13_REL}/storage-store.mjs`, pattern: '^T08\\.', find: '    assertStudyLockClearOrOwned(unitId, allowedActiveLockInvocationId);', replace: '    // mutation: skipped retained study lock check', expected: 'retained study.lock.json blocks restart continuation' },
  // host-model.mjs (OWM_14–OWM_16)
  { id: 'OWM_14_ALLOW_EARLY_WATCHDOG_FIRING', file: `${V6_MODEL_REL}/host-model.mjs`, pattern: '^T01\\.', find: "  expire(){check(this.time()>=this.cutoff,'EARLY_WATCHDOG');return this.cleanup(this.request.cleanupMs);}", replace: '  expire(){return this.cleanup(this.request.cleanupMs);}', expected: 'early watchdog wakeup before cutoff rejected' },
  { id: 'OWM_15_IGNORE_TERMINATE_FAILURE', file: `${V6_MODEL_REL}/host-model.mjs`, pattern: '^T06\\.', find: "      if(!this.empty())check(this.native.terminate(this.job)===true,'TERMINATE_FAILED');", replace: '      if(!this.empty())this.native.terminate(this.job);', expected: 'failed terminate() fails closed' },
  { id: 'OWM_16_IGNORE_SURVIVING_JOB_PIDS', file: `${V6_MODEL_REL}/host-model.mjs`, pattern: '^T05\\.', find: '    return s.rootExited&&s.active===0&&s.pids.length===0;', replace: '    return s.rootExited;', expected: 'surviving descendant prevents closeVerified()' },
  // v6-host-adapter.mjs (OWM_17–OWM_18)
  { id: 'OWM_17_IGNORE_TERMINATION_ERROR', file: `${V6_ADP_REL}/v6-host-adapter.mjs`, pattern: '^T06\\.', find: "  check(launchResult.terminationError === 0 || launchResult.terminationError === undefined, 'TERMINATION_ERROR');", replace: '  // mutation: skipped terminationError check', expected: 'nonzero terminationError rejected' },
  { id: 'OWM_18_IGNORE_CLEANUP_ACTIVE_PROCESSES', file: `${V6_ADP_REL}/v6-host-adapter.mjs`, pattern: '^T05\\.', find: '  if (!cleanupProof.rootExited || cleanupProof.activeProcesses > 0 || !cleanupProof.jobEmptyVerified || !cleanupProof.tempRemoved) {', replace: '  if (!cleanupProof.rootExited || !cleanupProof.jobEmptyVerified || !cleanupProof.tempRemoved) {', expected: 'cleanupProof.activeProcesses > 0 rejected' },
];

const UNSUPPORTED_MUTATIONS = [
  { id: 'UM_01_REMOVE_OUT_OF_PROCESS_45S_ENGINE_WATCHDOG', reason: 'P13 R1.1 has no wired independent out-of-process 45,000 ms engine watchdog around simulateRegionalV2 (Defect D1).' },
  { id: 'UM_02_RESET_45S_ENGINE_TIMER_ON_HEARTBEAT', reason: 'No independent 45,000 ms engine heartbeat/timer loop exists in P13 R1.1 engine-adapter.mjs or runner.mjs (Defect D1).' },
  { id: 'UM_03_RELEASE_OFFLINE_JOB_HANDLE_EARLY', reason: 'No Win32 Job Object handle is wired into P13 R1.1 offline prediction slots (Defect D1).' },
  { id: 'UM_04_DISABLE_CONFIRMATORY_OFFLINE_300S_POST_LOOP_GUARD', reason: 'runConfirmatoryOfflineSlot performs no post-loop 300,000 ms invocation wall check before grant publication (Defect D2a).' },
];

function copyIsolatedWorkspace(tmpRoot) {
  const pilotsDst = path.join(tmpRoot, 'calibration/region-lab/pilots');
  const pilotsSrc = path.join(ROOT, 'calibration/region-lab/pilots');
  fs.mkdirSync(pilotsDst, { recursive: true });
  for (const name of [
    'service-variability-confirmatory-r1-p13-r1.1',
    'service-variability-r2',
    'service-variability-r3-eng',
    'service-variability-r3-eng-v3',
    'service-variability-followup-r1',
    'service-variability-followup-exec-r1',
    'service-variability-diagnostics-r1',
    'owned-host-v6-source',
  ]) {
    fs.cpSync(path.join(pilotsSrc, name), path.join(pilotsDst, name), { recursive: true });
  }
  const pkgUrl = pathToFileURL(path.join(ROOT, 'nest-boilerplate/nest-boilerplate/package.json')).href;
  for (const rel of ['service-variability-r2/contract.mjs', 'service-variability-r3-eng/eng-contract.mjs']) {
    const p = path.join(pilotsDst, rel);
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace("new URL('../../../../nest-boilerplate/nest-boilerplate/package.json', import.meta.url)", JSON.stringify(pkgUrl)), 'utf8');
  }
  const designDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-design-r1');
  fs.mkdirSync(designDst, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/design.json'), path.join(designDst, 'design.json'));
  const revDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1');
  fs.mkdirSync(revDst, { recursive: true });
  fs.copyFileSync(path.join(HERE, 'review-harness.mjs'), path.join(revDst, 'review-harness.mjs'));
  fs.copyFileSync(path.join(HERE, 'observer-watchdog-review.test.mjs'), path.join(revDst, 'observer-watchdog-review.test.mjs'));
  return { testFile: path.join(revDst, 'observer-watchdog-review.test.mjs') };
}

function classify(synOk, run) {
  const out = `${run.stdout || ''}\n${run.stderr || ''}`;
  const testsCount = Number((out.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
  const failCount = Number((out.match(/^# fail (\d+)$/m) || [])[1] ?? 0);
  if (!synOk) return { detected: false, kind: 'SYNTAX_ERROR', testsCount, failCount, detail: 'node --check failed' };
  if (run.error?.code === 'ETIMEDOUT') return { detected: false, kind: 'TIMEOUT', testsCount, failCount, detail: 'timed out' };
  if (run.error) return { detected: false, kind: 'INFRA_ERROR', testsCount, failCount, detail: String(run.error.message) };
  if (testsCount < 1) return { detected: false, kind: 'ZERO_TESTS', testsCount, failCount, detail: 'zero tests ran' };
  if (run.status === 0) return { detected: false, kind: 'SURVIVED', testsCount, failCount, detail: 'passed' };
  if (/SyntaxError|ERR_MODULE_NOT_FOUND|ERR_INVALID_MODULE_SPECIFIER/.test(out)) return { detected: false, kind: 'SYNTAX_OR_LOAD_ERROR', testsCount, failCount, detail: out.slice(0, 180) };
  const notOk = (out.match(/^not ok \d+ - .+$/m) || [])[0] ?? null;
  const code = (out.match(/code:\s*'([^']+)'/) || [])[1] ?? null;
  const isAssertion = /ERR_ASSERTION/.test(out) && failCount >= 1;
  return { detected: isAssertion, kind: isAssertion ? 'BEHAVIORAL' : 'NON_ASSERTION_FAILURE', testsCount, failCount, code, notOk, detail: out.slice(0, 240) };
}

export function runObserverWatchdogMutations() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-ow-mut-'));
  try {
    const { testFile } = copyIsolatedWorkspace(tmpRoot);
    const tBase0 = Date.now();
    const baseRun = spawnSync(process.execPath, ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', testFile], {
      cwd: tmpRoot, encoding: 'utf8', timeout: BASELINE_TIMEOUT_MS,
    });
    const baselineDurationMs = Date.now() - tBase0;
    const baseOut = `${baseRun.stdout || ''}\n${baseRun.stderr || ''}`;
    const basePass = Number((baseOut.match(/^# pass (\d+)$/m) || [])[1] ?? 0);
    const baseTests = Number((baseOut.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
    if (baseRun.status !== 0 || basePass !== 10 || baseTests !== 10) {
      throw new Error(`ISOLATED_BASELINE_FAILED:status=${baseRun.status}:pass=${basePass}:tests=${baseTests}:durMs=${baselineDurationMs}:err=${baseRun.error?.code ?? ''}`);
    }

    const results = [];
    for (const m of MUTATIONS) {
      const targetPath = path.join(tmpRoot, m.file);
      const original = fs.readFileSync(targetPath, 'utf8');
      const idx = original.indexOf(m.find);
      const secondIdx = idx >= 0 ? original.indexOf(m.find, idx + 1) : -1;
      if (idx < 0 || secondIdx >= 0) throw new Error(`MUTATION_ANCHOR_NOT_UNIQUE:${m.id}:idx=${idx}:second=${secondIdx}`);
      fs.writeFileSync(targetPath, original.slice(0, idx) + m.replace + original.slice(idx + m.find.length), 'utf8');
      const syn = spawnSync(process.execPath, ['--check', targetPath], { encoding: 'utf8', timeout: SYNTAX_TIMEOUT_MS });
      const t0 = Date.now();
      const run = spawnSync(process.execPath, ['--max-old-space-size=256', '--test', '--test-concurrency=1', `--test-name-pattern=${m.pattern}`, '--test-reporter=tap', testFile], {
        cwd: tmpRoot, encoding: 'utf8', timeout: TARGETED_TIMEOUT_MS,
      });
      const durationMs = Date.now() - t0;
      fs.writeFileSync(targetPath, original, 'utf8');
      const cls = classify(syn.status === 0, run);
      results.push({ id: m.id, file: m.file, pattern: m.pattern, expected: m.expected, syntaxOk: syn.status === 0, durationMs, testsExecutedCount: cls.testsCount, failCount: cls.failCount, detected: cls.detected, detectionKind: cls.kind, assertionCode: cls.code ?? null, detectedBy: cls.notOk ?? cls.detail });
    }

    const detectedBehavioral = results.filter(r => r.detected && r.detectionKind === 'BEHAVIORAL').length;
    const report = {
      format: 'RL_SV_CONFIRMATORY_OBSERVER_WATCHDOG_MUTATIONS_R1',
      runAt: new Date().toISOString(),
      baselineTimeoutMs: BASELINE_TIMEOUT_MS,
      syntaxTimeoutMs: SYNTAX_TIMEOUT_MS,
      targetedTimeoutMs: TARGETED_TIMEOUT_MS,
      baselineDurationMs,
      isolatedBaselinePassed: true,
      isolatedBaselineTests: baseTests,
      concurrency: 1,
      oldSpaceMiB: 256,
      mutationsTotal: results.length,
      mutationsDetectedBehavioral: detectedBehavioral,
      survivorsCount: results.filter(r => r.detectionKind === 'SURVIVED').length,
      syntaxErrorCount: results.filter(r => r.detectionKind === 'SYNTAX_ERROR' || r.detectionKind === 'SYNTAX_OR_LOAD_ERROR').length,
      timeoutCount: results.filter(r => r.detectionKind === 'TIMEOUT').length,
      infraErrorCount: results.filter(r => r.detectionKind === 'INFRA_ERROR' || r.detectionKind === 'ZERO_TESTS').length,
      minTestsExecuted: Math.min(...results.map(r => r.testsExecutedCount)),
      maxTestsExecuted: Math.max(...results.map(r => r.testsExecutedCount)),
      totalTestsExecuted: results.reduce((s, r) => s + r.testsExecutedCount, 0),
      allDetectedBehavioral: detectedBehavioral === results.length,
      unsupportedMutations: UNSUPPORTED_MUTATIONS,
      results,
    };
    fs.writeFileSync(path.join(HERE, 'mutations.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = runObserverWatchdogMutations();
  console.log(JSON.stringify({ baselineDurationMs: report.baselineDurationMs, mutationsTotal: report.mutationsTotal, mutationsDetectedBehavioral: report.mutationsDetectedBehavioral, allDetectedBehavioral: report.allDetectedBehavioral, unsupportedCount: report.unsupportedMutations.length }, null, 2));
  if (!report.allDetectedBehavioral) process.exit(1);
}
