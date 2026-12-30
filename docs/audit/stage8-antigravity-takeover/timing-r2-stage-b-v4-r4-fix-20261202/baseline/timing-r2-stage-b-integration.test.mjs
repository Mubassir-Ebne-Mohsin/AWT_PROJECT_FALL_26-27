import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import test from 'node:test';
import { fileHash } from '../lib/timing-r1-native-v3.mjs';
import { repository } from '../lib/protocol.mjs';
import { TIMING_R2_SHA, hashR2 } from '../lib/timing-r2-core.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  verifyLocalImportClosureR2,
} from '../lib/timing-r2-harness.mjs';
import {
  BROKER_V3_SOURCE_SHA,
  MAX_CONTROL_LINE_BYTES_V3,
  POWER_HELPER_SOURCE_SHA,
  Win32JobBrokerClientV3,
} from '../lib/timing-r2-win32-broker-client-v3.mjs';
import {
  PINNED_CSC_SHA256,
  evaluateStageBMarginR2,
  runStageBPhase3ControlledSuiteR2,
  runStageBValidationR2,
} from '../lib/timing-r2-stage-b-runner.mjs';
import {
  PHASE3_ORDERED_CHECK_SPECS_R2,
  PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2,
  PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2,
  buildStageBPhase3NativeChecksR2,
} from '../lib/timing-r2-stage-b-fixtures.mjs';
import {
  executeStageBCliR2,
  verifyStageBPackageAndSourcesR2,
} from '../timing-feasibility-r2-stage-b.mjs';

const HELPER_BIN_SHA = '1'.repeat(64);
const BROKER_BIN_SHA = '2'.repeat(64);
const V1_BIN_SHA = '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871';
const V2_BIN_SHA = '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f';

function createManualVirtualClock(initialMs = 10000) {
  let currentMs = initialMs;
  let nextId = 1;
  const timers = new Map();

  const flushMicrotasks = async (n = 8) => {
    for (let i = 0; i < n; i++) await Promise.resolve();
  };

  const advanceTo = async (targetMs) => {
    while (true) {
      await flushMicrotasks();
      let soonest = null;
      for (const entry of timers.values()) {
        if (entry.fireAt <= targetMs) {
          if (!soonest || entry.fireAt < soonest.fireAt || (entry.fireAt === soonest.fireAt && entry.id < soonest.id)) {
            soonest = entry;
          }
        }
      }
      if (!soonest) break;
      timers.delete(soonest.id);
      if (soonest.fireAt > currentMs) currentMs = soonest.fireAt;
      soonest.fn();
    }
    if (targetMs > currentMs) currentMs = targetMs;
    await flushMicrotasks();
  };

  return {
    now: () => currentMs,
    advance: (deltaMs) => {
      currentMs += deltaMs;
    },
    advanceTo,
    flushMicrotasks,
    setTimer: (fn, ms) => {
      const id = nextId++;
      const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
      timers.set(id, { id, fireAt: currentMs + delay, fn });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
    get activeTimerCount() {
      return timers.size;
    },
  };
}

function createVirtualClock(initialMs = 10000) {
  let currentMs = initialMs;
  let nextId = 1;
  const timers = new Map();
  let scheduled = false;

  const scheduleStep = () => {
    if (scheduled || timers.size === 0) return;
    scheduled = true;
    setImmediate(() => {
      scheduled = false;
      if (timers.size === 0) return;
      let soonest = null;
      for (const entry of timers.values()) {
        if (!soonest || entry.fireAt < soonest.fireAt || (entry.fireAt === soonest.fireAt && entry.id < soonest.id)) {
          soonest = entry;
        }
      }
      if (!soonest) return;
      timers.delete(soonest.id);
      if (soonest.fireAt > currentMs) currentMs = soonest.fireAt;
      soonest.fn();
      if (timers.size > 0) scheduleStep();
    });
  };

  return {
    now: () => currentMs,
    advance: (deltaMs) => {
      currentMs += deltaMs;
    },
    setTimer: (fn, ms) => {
      const id = nextId++;
      const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
      timers.set(id, { id, fireAt: currentMs + delay, fn });
      scheduleStep();
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
    get activeTimerCount() {
      return timers.size;
    },
  };
}

/**
 * Exact wire-protocol synthetic transport matching pinned timing-r2-win32-job-broker-v3.cs.
 * Zero native spawning; emits real UTF-8 newline-delimited JSON Buffers through Win32JobBrokerClientV3.
 */
function createCSharpExactSyntheticBrokerTransport({
  mode,
  pinnedHelperSha256,
  actualHelperSha256 = HELPER_BIN_SHA,
  vc,
  sampleDurationMs = 15,
  hangProfile = null,
  failShutdownWithUnresolvedJobId = null,
  delayShutdownMs = 0,
}) {
  const child = new EventEmitter();
  child.pid = 70000 + Math.floor(Math.random() * 10000);
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();

  let exited = false;
  let helloDone = false;
  let sessionId = null;
  let jobSeq = 0;
  let pidSeq = 80000;
  const activeJobs = new Map();
  let rx = '';

  const emitLine = (obj) => {
    if (exited) return;
    child.stdout.emit('data', Buffer.from(JSON.stringify(obj) + '\n', 'utf8'));
  };

  const closeChild = (code) => {
    if (exited) return;
    exited = true;
    queueMicrotask(() => child.emit('close', code, null));
  };

  const handleLine = (line) => {
    if (exited) return;
    if (Buffer.byteLength(line, 'utf8') > MAX_CONTROL_LINE_BYTES_V3) {
      emitLine({ ok: false, reason: 'CONTROL_LINE_TOO_LARGE', fatal: true });
      activeJobs.clear();
      closeChild(1);
      return;
    }
    const msg = JSON.parse(line);
    const reqId = msg.reqId;

    if (msg.type === 'hello') {
      helloDone = true;
      sessionId = msg.sessionId;
      emitLine({
        reqId,
        ok: true,
        type: 'hello-ack',
        protocolVersion: 4,
        brokerVersion: 3,
        mode,
        pinnedHelperSha256,
        sessionId,
        brokerPid: child.pid,
        brokerHelloTick: 100000,
        brokerTickFrequency: 10000000,
      });
      return;
    }

    if (!helloDone) {
      emitLine({ reqId, ok: false, reason: 'HELLO_REQUIRED' });
      return;
    }

    if (msg.type === 'set-cleanup-cutoff') {
      emitLine({ reqId, ok: true, cutoffLocked: true });
      return;
    }

    if (msg.type === 'launch') {
      if ('executable' in msg || 'command' in msg || 'args' in msg) {
        emitLine({ reqId, ok: false, reason: 'ARBITRARY_COMMAND_FORBIDDEN' });
        return;
      }
      if ('simulateAssignFailure' in msg && mode !== 'controlled-self-test-v2') {
        emitLine({ reqId, ok: false, reason: 'FAULT_HOOK_FORBIDDEN_IN_MODE' });
        return;
      }
      if (mode === 'power-status-v2') {
        if (msg.profile !== 'power_status_v2_exact') {
          emitLine({ reqId, ok: false, reason: 'WORKLOAD_NOT_ALLOWED' });
          return;
        }
        if (pinnedHelperSha256 !== actualHelperSha256) {
          emitLine({ reqId, ok: false, reason: 'HELPER_BINARY_SHA256_MISMATCH' });
          return;
        }
      } else if (mode === 'controlled-self-test-v2') {
        const allowed = new Set([
          'test_power_status_v2_exact',
          'test_helper_unexpected_args',
          'test_helper_nonzero_exit_and_malformed_output',
          'test_helper_oversize_output',
          'test_helper_offline_parsing_fixture',
          'test_helper_unknown_parsing_fixture',
          'test_spawn_grandchild_and_exit_root',
          'test_breakaway_attempt',
          'test_slow_exit_for_cutoff',
        ]);
        if (!allowed.has(msg.profile)) {
          emitLine({ reqId, ok: false, reason: 'WORKLOAD_NOT_ALLOWED' });
          return;
        }
        if (activeJobs.size >= 2) {
          emitLine({ reqId, ok: false, reason: 'BROKER_INFLIGHT_JOB_CAP' });
          return;
        }
      }

      const pid = ++pidSeq;
      if (msg.simulateAssignFailure === true) {
        emitLine({
          reqId,
          ok: false,
          rolledBack: true,
          verified: true,
          rootExited: true,
          remainingPids: [],
          pid,
          reason: 'ASSIGN_TO_JOB_FAILED_ROLLED_BACK',
        });
        return;
      }

      const jobId = `job-${++jobSeq}`;
      activeJobs.set(jobId, {
        jobId,
        scopeId: msg.scopeId,
        profile: msg.profile,
        pid,
        suspended: true,
        exited: false,
      });
      emitLine({
        reqId,
        ok: true,
        state: 'suspended',
        jobId,
        scopeId: msg.scopeId,
        pid,
        identityToken: `${sessionId}:${jobId}:${pid}`,
        preExecutionBound: true,
        survivesWorkerTermination: true,
      });
      return;
    }

    if (msg.type === 'resume') {
      const job = activeJobs.get(msg.jobId);
      if (!job || !job.suspended) {
        emitLine({ reqId, ok: false, reason: 'UNKNOWN_OR_CLOSED_JOB' });
        return;
      }
      job.suspended = false;
      emitLine({ reqId, ok: true, state: 'running', jobId: job.jobId, pid: job.pid });

      if (hangProfile && job.profile === hangProfile) {
        // Intentionally never emits job-exited to test watchdog abort + cleanup join!
        return;
      }
      if (job.profile === 'test_slow_exit_for_cutoff') {
        // Stays running until terminate/EOF/fatal frame
        return;
      }

      const deliverProfileExit = () => {
        if (exited || job.exited) return;
        job.exited = true;
        let exitCode = 0;
        let stdout = 'Online\n';
        let stderr = '';
        let outputBytes = Buffer.byteLength(stdout, 'utf8');
        let outputBudgetExceeded = false;

        if (job.profile === 'test_helper_unexpected_args') {
          exitCode = 2;
          stdout = '';
          outputBytes = 0;
        } else if (job.profile === 'test_helper_nonzero_exit_and_malformed_output') {
          exitCode = 1;
          stdout = 'INVALID_TOKEN\n';
          stderr = 'ERR_DIAG\n';
          outputBytes = Buffer.byteLength(stdout + stderr, 'utf8');
        } else if (job.profile === 'test_helper_oversize_output') {
          exitCode = 0;
          stdout = 'A'.repeat(1024);
          outputBytes = 1024;
          outputBudgetExceeded = true;
        } else if (job.profile === 'test_helper_offline_parsing_fixture') {
          stdout = 'Offline\n';
          outputBytes = 8;
        } else if (job.profile === 'test_helper_unknown_parsing_fixture') {
          stdout = 'Unknown\n';
          outputBytes = 8;
        } else if (job.profile === 'test_spawn_grandchild_and_exit_root') {
          stdout = 'GRANDCHILD_PID=42424\n';
          outputBytes = Buffer.byteLength(stdout, 'utf8');
        } else if (job.profile === 'test_breakaway_attempt') {
          stdout = 'BREAKAWAY_OK=0;BREAKAWAY_ERR=5;CONTAINED_PID=42425\n';
          outputBytes = Buffer.byteLength(stdout, 'utf8');
        }

        emitLine({
          type: 'job-exited',
          jobId: job.jobId,
          scopeId: job.scopeId,
          pid: job.pid,
          exitCode,
          stdout,
          stderr,
          outputBytes,
          outputBudgetExceeded,
        });
      };

      if (sampleDurationMs > 0) {
        vc.setTimer(deliverProfileExit, sampleDurationMs);
      } else {
        queueMicrotask(deliverProfileExit);
      }
      return;
    }

    if (msg.type === 'terminate') {
      const job = activeJobs.get(msg.jobId);
      if (job && !job.exited) {
        job.exited = true;
        emitLine({
          type: 'job-exited',
          jobId: job.jobId,
          scopeId: job.scopeId,
          pid: job.pid,
          exitCode: 1,
          stdout: '',
          stderr: '',
          outputBytes: 0,
          outputBudgetExceeded: false,
        });
      }
      emitLine({ reqId, ok: true, jobId: msg.jobId, terminated: true });
      return;
    }

    if (msg.type === 'verify') {
      activeJobs.delete(msg.jobId);
      emitLine({
        reqId,
        ok: true,
        jobId: msg.jobId,
        exited: true,
        verified: true,
        descendantsChecked: true,
        rootExited: true,
        assignedCount: 0,
        remainingPids: [],
        reason: null,
      });
      return;
    }

    if (msg.type === 'shutdown') {
      const finishShutdown = () => {
        if (failShutdownWithUnresolvedJobId && activeJobs.size > 0) {
          emitLine({
            reqId,
            ok: false,
            shutdown: true,
            expiredBeforeOrDuringShutdown: false,
            inBudgetVerified: false,
            allVerifiedEmpty: false,
            unresolvedCount: activeJobs.size,
          });
          closeChild(1);
          return;
        }
        activeJobs.clear();
        emitLine({
          reqId,
          ok: true,
          shutdown: true,
          expiredBeforeOrDuringShutdown: false,
          inBudgetVerified: true,
          allVerifiedEmpty: true,
          unresolvedCount: 0,
        });
        closeChild(0);
      };
      if (delayShutdownMs > 0 && activeJobs.size > 0) {
        vc.setTimer(finishShutdown, delayShutdownMs);
      } else {
        finishShutdown();
      }
    }
  };

  child.stdin = {
    write: (data) => {
      if (exited) return;
      rx += Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
      let nl;
      while ((nl = rx.indexOf('\n')) !== -1) {
        const line = rx.slice(0, nl).replace(/\r$/, '');
        rx = rx.slice(nl + 1);
        handleLine(line);
      }
    },
    end: () => {
      if (!exited) {
        activeJobs.clear();
        closeChild(0);
      }
    },
    destroy: () => {
      if (!exited) {
        activeJobs.clear();
        closeChild(0);
      }
    },
  };

  return child;
}

function buildLiveStageBPacketFixture() {
  const pins = {};
  for (const rel of TIMING_SOURCE_ALLOWLIST_STAGE_B_R2) {
    pins[rel] = fileHash(path.resolve(repository, rel));
  }
  const inventorySha = hashR2(pins);
  const outDir = 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v3-synthetic-test';
  const packet = {
    format: 'stressforge-timing-feasibility-r2-stage-b-proposal-v3',
    id: 'timing-feasibility-r2-stage-b-v3-synthetic',
    authorization: {
      stageBCompilationAndNativeAuthorized: false,
      stageCPhysicalCampaignAuthorized: false,
      attemptsAuthorized: 0,
      r2ConsumptionLedgerMustRemainAbsent: true,
    },
    parentsAndAcceptedStageAProvenance: {
      preservedPriorFrozenBinaries: {
        v1: { file: 'calibration/region-lab/native/timing-r1-win32-job-broker.exe', sha256: V1_BIN_SHA },
        v2: { file: 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe', sha256: V2_BIN_SHA },
      },
    },
    pinnedStageBExecutableHarness: {
      stageBSourceClosureCount: Object.keys(pins).length,
      stageBSourceClosureInventorySha256: inventorySha,
      stageBSourceClosurePins: pins,
    },
    buildAndFreezeSpec: {
      compiler: {
        executable: 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
        version: '4.8.9037.0',
        sha256: PINNED_CSC_SHA256,
        requiredFlags: ['/nologo', '/target:exe', '/optimize+', '/warnaserror+'],
      },
      oneBuildFreezePolicy: {
        perTargetBuildWatchdogMs: 30000,
      },
      orderedBuildTargets: [
        {
          id: 'build_power_status_helper',
          sourceFile: 'calibration/region-lab/native/timing-r2-win32-power-status.cs',
          sourceSha256: POWER_HELPER_SOURCE_SHA,
          outputBinaryFile: 'calibration/region-lab/native/timing-r2-win32-power-status.exe',
          exactCommandArgs: [
            '/nologo',
            '/target:exe',
            '/optimize+',
            '/warnaserror+',
            '/out:calibration/region-lab/native/timing-r2-win32-power-status.exe',
            'calibration/region-lab/native/timing-r2-win32-power-status.cs',
          ],
          exclusiveProvenanceFile: `${outDir}/power-status-helper-build-provenance.json`,
        },
        {
          id: 'build_job_broker_v3',
          sourceFile: 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs',
          sourceSha256: BROKER_V3_SOURCE_SHA,
          outputBinaryFile: 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe',
          exactCommandArgs: [
            '/nologo',
            '/target:exe',
            '/optimize+',
            '/warnaserror+',
            '/out:calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe',
            'calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs',
          ],
          exclusiveProvenanceFile: `${outDir}/broker-v3-build-provenance.json`,
        },
      ],
    },
    hostGatesAndResourceBudgets: {
      maxStageBWallClockBudgetMs: 180000,
      maxSinglePhaseWatchdogMs: 60000,
      exclusiveOutputDirectory: outDir,
      exclusiveSummaryFile: `${outDir}/stage-b-validation-summary.json`,
    },
    isolatedNativeValidationPlan: {
      orderedPhases: [
        {
          phase: 1,
          id: 'phase1_real_helper_sequential_cadence',
          exclusiveResultFile: `${outDir}/phase1-sequential-real-helper.json`,
        },
        {
          phase: 2,
          id: 'phase2_real_helper_dual_sampler_concurrent',
          exclusiveResultFile: `${outDir}/phase2-dual-sampler-real-helper.json`,
        },
        {
          phase: 3,
          id: 'phase3_controlled_fixtures_and_containment_suite',
          totalExpectedChildLaunches: PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2,
          totalExpectedPreLaunchRejectedRpcs: PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2,
          orderedChecks: PHASE3_ORDERED_CHECK_SPECS_R2.map((c) => ({ ...c })),
          exclusiveResultFile: `${outDir}/phase3-controlled-fixtures-and-containment.json`,
        },
      ],
    },
    decisionAndStoppingRules: {
      numericalSufficientMarginCriterion: {
        requiredPhase3PassCount: 10,
        requiredPhase3TotalCount: 10,
        phase1SessionFirstSample0: { operator: '<=', limitMs: 600 },
        phase1SessionSubsequentWarmMax: { operator: '<=', limitMs: 400 },
        phase1SessionSubsequentWarmP95: { operator: '<=', limitMs: 250 },
        phase2DualSamplerMax: { operator: '<=', limitMs: 500 },
        passClassification: 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN',
        failMarginClassification: 'MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE',
      },
    },
  };
  const packetText = `${JSON.stringify(packet, null, 2)}\n`;
  const packetSha256 = hashR2(packetText);
  return { packet, packetText, packetSha256, outDir };
}

function makeVirtualFsHarness({ packetRel, packetText, packetSha256, ledgerExists = false }) {
  const virtualFiles = new Map();
  const written = new Map();
  const packetFull = path.resolve(repository, packetRel);
  const helperBinFull = path.resolve(repository, 'calibration/region-lab/native/timing-r2-win32-power-status.exe');
  const brokerBinFull = path.resolve(repository, 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe');
  const cscFull = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
  const r2LedgerFull = path.resolve(
    repository,
    'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  );

  virtualFiles.set(packetFull, { text: packetText, sha: packetSha256 });
  virtualFiles.set(cscFull, { text: '', sha: PINNED_CSC_SHA256 });
  if (ledgerExists) {
    virtualFiles.set(r2LedgerFull, { text: '{"consumed":true}', sha: '9'.repeat(64) });
  }

  return {
    virtualFiles,
    written,
    helperBinFull,
    brokerBinFull,
    existsFn: (fullPath) => {
      const resolved = path.resolve(fullPath);
      if (resolved === path.resolve(cscFull)) return true;
      if (resolved === r2LedgerFull) return virtualFiles.has(r2LedgerFull);
      if (resolved === helperBinFull || resolved === brokerBinFull) return virtualFiles.has(resolved);
      if (virtualFiles.has(resolved) || written.has(resolved)) return true;
      return path.relative(repository, resolved).startsWith('calibration');
    },
    hashFn: (fullPath) => {
      const resolved = path.resolve(fullPath);
      if (resolved === path.resolve(cscFull)) return PINNED_CSC_SHA256;
      if (virtualFiles.has(resolved)) return virtualFiles.get(resolved).sha;
      return fileHash(resolved);
    },
    readFileFn: (fullPath) => {
      const resolved = path.resolve(fullPath);
      if (virtualFiles.has(resolved)) return virtualFiles.get(resolved).text;
      throw new Error(`UNEXPECTED_READ:${resolved}`);
    },
    writeExclusiveFn: (fullPath, text) => {
      const resolved = path.resolve(fullPath);
      if (written.has(resolved)) throw new Error(`EEXIST:${resolved}`);
      written.set(resolved, text);
    },
  };
}

test('R3-1: Wired Stage B CLI routes authorized run through Builds #1-#2 and Phases 1-3 with all 10 real native fixture adapters and exact 13 launches / 6 rejected RPCs', async () => {
  const vc = createVirtualClock(10000);
  const packetRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v3.synthetic.json';
  const { packetText, packetSha256, outDir } = buildLiveStageBPacketFixture();
  const vfs = makeVirtualFsHarness({ packetRel, packetText, packetSha256 });

  const receipt = {
    proposalSha256: TIMING_R2_SHA,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
    stageCPhysicalMeasurementAuthorized: false,
    stageBPacketSha256: packetSha256,
  };

  const compilerCalls = [];
  const logs = [];
  const res = await executeStageBCliR2({
    argv: ['--build-and-validate', packetRel],
    root: repository,
    readReceipt: () => receipt,
    hashFn: vfs.hashFn,
    existsFn: vfs.existsFn,
    readFileFn: vfs.readFileFn,
    writeExclusiveFn: vfs.writeExclusiveFn,
    spawnCompiler: (exe, args) => {
      compilerCalls.push({ exe, args });
      if (args.some((a) => a.includes('timing-r2-win32-power-status.exe'))) {
        vfs.virtualFiles.set(vfs.helperBinFull, { text: 'MZ_HELPER', sha: HELPER_BIN_SHA });
      } else if (args.some((a) => a.includes('timing-r2-win32-job-broker-v3.exe'))) {
        vfs.virtualFiles.set(vfs.brokerBinFull, { text: 'MZ_BROKER', sha: BROKER_BIN_SHA });
      }
      return { status: 0, stdout: '', stderr: '' };
    },
    createBrokerClient: ({ mode, receipt: r, expectedHelperBinarySha256 }) =>
      new Win32JobBrokerClientV3({
        receipt: r,
        mode,
        expectedHelperBinarySha256,
        now: vc.now,
        timeOrigin: 1_700_000_000_000,
        setTimer: vc.setTimer,
        clearTimer: vc.clearTimer,
        syntheticTransport: true,
        transportFactory: () =>
          createCSharpExactSyntheticBrokerTransport({
            mode,
            pinnedHelperSha256: expectedHelperBinarySha256,
            actualHelperSha256: HELPER_BIN_SHA,
            vc,
            sampleDurationMs: 12,
          }),
      }),
    readMemory: () => ({ availableMiB: 4096, logicalCpus: 4 }),
    now: vc.now,
    timeOrigin: 1_700_000_000_000,
    setTimer: vc.setTimer,
    clearTimer: vc.clearTimer,
    nowIso: () => '2026-12-01T18:00:00.000Z',
    logFn: (line) => logs.push(line),
  });

  assert.equal(res.exitCode, 0, JSON.stringify({ output: res.output, decision: res.summary?.decision, p3: res.summary?.phase3?.abortedReason }));
  assert.equal(compilerCalls.length, 2);
  assert.equal(res.summary.decision.classification, 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN');
  assert.equal(res.summary.decision.passed, true);
  assert.equal(res.summary.stageCAuthorized, false);
  assert.equal(res.summary.stage8Complete, false);
  assert.equal(res.summary.r2LedgerAbsentVerified, true);

  assert.equal(res.summary.phase1.completedCount, 30);
  assert.equal(res.summary.phase2.completedCount, 30);
  assert.equal(res.summary.phase3.passedCount, 10);
  assert.equal(res.summary.phase3.executedCount, 10);
  assert.equal(res.summary.phase3.countsVerified, true);
  assert.equal(res.summary.phase3.totalExpectedChildLaunches, 13);
  assert.equal(res.summary.phase3.totalActualChildLaunches, 13);
  assert.equal(res.summary.phase3.totalExpectedPreLaunchRejectedRpcs, 6);
  assert.equal(res.summary.phase3.totalActualPreLaunchRejectedRpcs, 6);
  assert.equal(res.summary.phase3.unresolvedContainers, 0);
  assert.equal(vc.activeTimerCount, 0);

  // Verify all 6 exclusive evidence artifacts were written (2 build provenances + 3 phases + 1 summary).
  const expectedArtifacts = [
    `${outDir}/power-status-helper-build-provenance.json`,
    `${outDir}/broker-v3-build-provenance.json`,
    `${outDir}/phase1-sequential-real-helper.json`,
    `${outDir}/phase2-dual-sampler-real-helper.json`,
    `${outDir}/phase3-controlled-fixtures-and-containment.json`,
    `${outDir}/stage-b-validation-summary.json`,
  ];
  for (const rel of expectedArtifacts) {
    assert.equal(vfs.written.has(path.resolve(repository, rel)), true, `Expected exclusive artifact: ${rel}`);
  }
});

test('R3-2: Stage B CLI fails closed BEFORE any build/broker start on deferred auth, packet hash mismatch, source pin drift, missing closure pin, or present R2 ledger', async () => {
  const packetRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v3.synthetic.json';
  const { packet, packetText, packetSha256 } = buildLiveStageBPacketFixture();

  // Direct guard test on verifyStageBPackageAndSourcesR2 itself (independent of downstream orchestrator auth):
  {
    const vfs = makeVirtualFsHarness({ packetRel, packetText, packetSha256 });
    assert.throws(
      () =>
        verifyStageBPackageAndSourcesR2({
          receipt: {
            proposalSha256: TIMING_R2_SHA,
            stageAEngineeringAuthorized: true,
            stageBCompilationAndNativeAuthorized: false,
            stageBPacketSha256: packetSha256,
          },
          packetPath: packetRel,
          root: repository,
          hashFn: vfs.hashFn,
          existsFn: vfs.existsFn,
          readFileFn: vfs.readFileFn,
        }),
      /TIMING_R2_STAGE_B_NOT_AUTHORIZED/,
      'verifyStageBPackageAndSourcesR2 itself must reject deferred Stage B receipt',
    );
  }

  const cases = [
    {
      name: 'deferred receipt',
      receipt: { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: false, stageBPacketSha256: packetSha256 },
      expectedError: 'TIMING_R2_STAGE_B_NOT_AUTHORIZED',
    },
    {
      name: 'packet hash mismatch',
      receipt: { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: true, stageBPacketSha256: 'f'.repeat(64) },
      expectedError: 'TIMING_R2_STAGE_B_PACKET_RECEIPT_MISMATCH',
    },
    {
      name: 'pinned source drift',
      receipt: { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: true, stageBPacketSha256: packetSha256 },
      overrideHashFor: 'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
      expectedError: 'TIMING_R2_STAGE_B_PINNED_SOURCE_HASH_MISMATCH_',
    },
    {
      name: 'missing required allowlist source in packet pins',
      mutatePacket: (p) => {
        delete p.pinnedStageBExecutableHarness.stageBSourceClosurePins['calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs'];
        p.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256 = hashR2(p.pinnedStageBExecutableHarness.stageBSourceClosurePins);
      },
      expectedError: 'TIMING_R2_STAGE_B_REQUIRED_SOURCE_UNPINNED_',
    },
    {
      name: 'pre-existing R2 ledger',
      ledgerExists: true,
      receipt: { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: true, stageBPacketSha256: packetSha256 },
      expectedError: 'TIMING_R2_STAGE_B_R2_LEDGER_MUST_BE_ABSENT',
    },
    {
      name: 'unsupported CLI args',
      argv: ['--measure'],
      receipt: { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: true, stageBPacketSha256: packetSha256 },
      expectedError: 'TIMING_R2_STAGE_B_UNSUPPORTED_CLI_ARGS',
    },
  ];

  for (const c of cases) {
    const pClone = structuredClone(packet);
    if (c.mutatePacket) c.mutatePacket(pClone);
    const pText = `${JSON.stringify(pClone, null, 2)}\n`;
    const pSha = hashR2(pText);
    const vfs = makeVirtualFsHarness({
      packetRel,
      packetText: pText,
      packetSha256: pSha,
      ledgerExists: Boolean(c.ledgerExists),
    });
    const receipt = c.receipt ?? {
      proposalSha256: TIMING_R2_SHA,
      stageAEngineeringAuthorized: true,
      stageBCompilationAndNativeAuthorized: true,
      stageBPacketSha256: pSha,
    };

    let compilerCalls = 0;
    let brokerCalls = 0;
    const res = await executeStageBCliR2({
      argv: c.argv ?? ['--build-and-validate', packetRel],
      root: repository,
      readReceipt: () => receipt,
      hashFn: (fullPath) => {
        if (c.overrideHashFor && path.resolve(fullPath) === path.resolve(repository, c.overrideHashFor)) {
          return 'd'.repeat(64);
        }
        return vfs.hashFn(fullPath);
      },
      existsFn: vfs.existsFn,
      readFileFn: vfs.readFileFn,
      writeExclusiveFn: vfs.writeExclusiveFn,
      spawnCompiler: () => {
        compilerCalls++;
        return { status: 0, stdout: '', stderr: '' };
      },
      createBrokerClient: () => {
        brokerCalls++;
        throw new Error('SHOULD_NOT_CREATE_BROKER');
      },
      logFn: () => {},
    });

    assert.equal(res.exitCode, 2, `Case "${c.name}" must fail closed with exitCode 2`);
    assert.equal(res.output.allowed, false);
    assert.ok(res.output.error.startsWith(c.expectedError), `Case "${c.name}": expected ${c.expectedError}, got ${res.output.error}`);
    assert.equal(compilerCalls, 0, `Case "${c.name}" must never invoke compiler`);
    assert.equal(brokerCalls, 0, `Case "${c.name}" must never invoke broker`);
  }
});

test('R3-3: Partial evidence is preserved on Build #1 failure, Phase 2 host-gate block, and unexpected Phase 2 exception', async () => {
  // 1. Build #1 failure still persists failed build provenance (with compiler stderr/exitCode) AND failed summary!
  {
    const packetRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v3.synthetic.json';
    const { packetText, packetSha256, outDir } = buildLiveStageBPacketFixture();
    const vfs = makeVirtualFsHarness({ packetRel, packetText, packetSha256 });
    const receipt = {
      proposalSha256: TIMING_R2_SHA,
      stageAEngineeringAuthorized: true,
      stageBCompilationAndNativeAuthorized: true,
      stageBPacketSha256: packetSha256,
    };

    let compilerCalls = 0;
    let brokerCalls = 0;
    const res = await executeStageBCliR2({
      argv: ['--build-and-validate', packetRel],
      root: repository,
      readReceipt: () => receipt,
      hashFn: vfs.hashFn,
      existsFn: vfs.existsFn,
      readFileFn: vfs.readFileFn,
      writeExclusiveFn: vfs.writeExclusiveFn,
      spawnCompiler: () => {
        compilerCalls++;
        return { status: 1, stdout: '', stderr: 'error CS0103: synthetic compile error' };
      },
      createBrokerClient: () => {
        brokerCalls++;
        throw new Error('SHOULD_NOT_START_BROKER');
      },
      logFn: () => {},
    });

    assert.equal(res.exitCode, 2);
    assert.equal(compilerCalls, 1, 'Build #2 must NOT execute after Build #1 fails');
    assert.equal(brokerCalls, 0, 'Phases 1-3 must NOT start after Build #1 fails');

    const provPath = path.resolve(repository, `${outDir}/power-status-helper-build-provenance.json`);
    assert.equal(vfs.written.has(provPath), true, 'Failed Build #1 provenance MUST be persisted');
    const prov = JSON.parse(vfs.written.get(provPath));
    assert.equal(prov.buildPassed, false);
    assert.equal(prov.failureReason, 'BUILD_FAILED_build_power_status_helper');
    assert.equal(prov.buildOutput.exitCode, 1);
    assert.match(prov.buildOutput.stderr, /CS0103/);

    const sumPath = path.resolve(repository, `${outDir}/stage-b-validation-summary.json`);
    assert.equal(vfs.written.has(sumPath), true, 'Failed-build summary MUST be persisted');
    const sum = JSON.parse(vfs.written.get(sumPath));
    assert.equal(sum.buildFailed, true);
    assert.equal(sum.decision.classification, 'FAILED_NO_GO');
    assert.equal(sum.stageCAuthorized, false);
  }

  // 2. Phase 2 host-gate block still persists Phase 1 + Phase 2 evidence and HOST_GATE_BLOCKED summary; Phase 3 never runs
  {
    const { packet, packetSha256, outDir } = buildLiveStageBPacketFixture();
    const receipt = {
      proposalSha256: TIMING_R2_SHA,
      stageAEngineeringAuthorized: true,
      stageBCompilationAndNativeAuthorized: true,
      stageBPacketSha256: packetSha256,
    };
    const written = new Map();
    let phase3Called = false;

    const summary = await runStageBValidationR2({
      packet,
      packetSha256,
      receipt,
      root: repository,
      existsFn: () => false,
      writeExclusiveFn: (p, t) => written.set(path.resolve(p), t),
      runBuild: async () => ({ helperBinarySha256: HELPER_BIN_SHA, brokerV3BinarySha256: BROKER_BIN_SHA }),
      runPhase1: async () => ({
        phase: 1,
        completedCount: 30,
        overlaps: 0,
        operationalFailures: 0,
        unresolvedContainers: 0,
        hostGateBlocked: false,
      }),
      runPhase2: async () => ({
        phase: 2,
        completedCount: 0,
        overlaps: 0,
        operationalFailures: 0,
        unresolvedContainers: 0,
        hostGateBlocked: true,
      }),
      runPhase3: async () => {
        phase3Called = true;
        return { phase: 3 };
      },
    });

    assert.equal(phase3Called, false, 'Phase 3 must not run after Phase 2 host-gate block');
    assert.equal(summary.decision.classification, 'HOST_GATE_BLOCKED');
    assert.equal(written.has(path.resolve(repository, `${outDir}/phase1-sequential-real-helper.json`)), true);
    assert.equal(written.has(path.resolve(repository, `${outDir}/phase2-dual-sampler-real-helper.json`)), true);
    assert.equal(written.has(path.resolve(repository, `${outDir}/stage-b-validation-summary.json`)), true);
  }

  // 3. Unexpected throw in Phase 2 still writes Phase 1 evidence AND partial summary before rethrowing
  {
    const { packet, packetSha256, outDir } = buildLiveStageBPacketFixture();
    const receipt = {
      proposalSha256: TIMING_R2_SHA,
      stageAEngineeringAuthorized: true,
      stageBCompilationAndNativeAuthorized: true,
      stageBPacketSha256: packetSha256,
    };
    const written = new Map();
    let phase3Called = false;

    let caught = null;
    try {
      await runStageBValidationR2({
        packet,
        packetSha256,
        receipt,
        root: repository,
        existsFn: () => false,
        writeExclusiveFn: (p, t) => written.set(path.resolve(p), t),
        runBuild: async () => ({ helperBinarySha256: HELPER_BIN_SHA, brokerV3BinarySha256: BROKER_BIN_SHA }),
        runPhase1: async () => ({
          phase: 1,
          completedCount: 30,
          overlaps: 0,
          operationalFailures: 0,
          unresolvedContainers: 0,
          hostGateBlocked: false,
        }),
        runPhase2: async () => {
          throw new Error('TIMING_R2_SYNTHETIC_PHASE2_CRASH');
        },
        runPhase3: async () => {
          phase3Called = true;
          return { phase: 3 };
        },
      });
    } catch (err) {
      caught = err;
    }

    assert.ok(caught, 'Unexpected Phase 2 throw must still propagate');
    assert.equal(caught.message, 'TIMING_R2_SYNTHETIC_PHASE2_CRASH');
    assert.equal(phase3Called, false, 'Phase 3 must not run after Phase 2 crash');
    assert.equal(written.has(path.resolve(repository, `${outDir}/phase1-sequential-real-helper.json`)), true);
    const sumPath = path.resolve(repository, `${outDir}/stage-b-validation-summary.json`);
    assert.equal(written.has(sumPath), true, 'Partial summary MUST be written on unexpected phase crash');
    const sum = JSON.parse(written.get(sumPath));
    assert.equal(sum.decision.classification, 'FAILED_NO_GO');
    assert.equal(sum.unexpectedPhaseError, 'TIMING_R2_SYNTHETIC_PHASE2_CRASH');
    assert.equal(sum.phase1.completedCount, 30);
    assert.equal(sum.phase3, null);
  }
});

test('R4-1: Phase 3 strictly enforces observed launch/rejection counts, check order/identity, and stops immediately on first failure', async () => {
  const mkBaseChecks = (overrideFn = null) =>
    PHASE3_ORDERED_CHECK_SPECS_R2.map((spec, idx) => ({
      ...spec,
      run: async () => {
        if (overrideFn) return overrideFn(spec, idx);
        return {
          passed: true,
          observedReason: 'OK',
          actualChildLaunches: spec.expectedChildLaunches,
          actualPreLaunchRejectedRpcs: spec.expectedPreLaunchRejectedRpcs,
          unresolvedContainers: 0,
          cleanupComplete: true,
        };
      },
    }));

  // 1. Missing actualChildLaunches -> NEVER substitutes expectedChildLaunches; fails & stops at Check 1!
  {
    const ran = [];
    const checks = mkBaseChecks((spec) => {
      ran.push(spec.order);
      return {
        passed: true,
        observedReason: 'OK',
        // omitted actualChildLaunches!
        actualPreLaunchRejectedRpcs: spec.expectedPreLaunchRejectedRpcs,
        unresolvedContainers: 0,
      };
    });
    const p3 = await runStageBPhase3ControlledSuiteR2({
      checks,
      expectedOrderedChecks: PHASE3_ORDERED_CHECK_SPECS_R2,
      expectedTotalChildLaunches: 13,
      expectedTotalPreLaunchRejectedRpcs: 6,
    });
    assert.equal(p3.operationalAbort, true);
    assert.equal(p3.countsVerified, false);
    assert.equal(p3.executedCount, 1, 'Must stop immediately at Check 1 when actualChildLaunches is missing');
    assert.deepEqual(ran, [1]);
    assert.equal(p3.results[0].actualChildLaunches, null);
    assert.match(p3.results[0].observedReason, /ACTUAL_CHILD_LAUNCH_COUNT_MISMATCH/);
  }

  // 2. Wrong actualPreLaunchRejectedRpcs (4 instead of 5 on Check 1) -> fails & stops at Check 1!
  {
    const ran = [];
    const checks = mkBaseChecks((spec) => {
      ran.push(spec.order);
      return {
        passed: true,
        observedReason: 'OK',
        actualChildLaunches: spec.expectedChildLaunches,
        actualPreLaunchRejectedRpcs: spec.order === 1 ? 4 : spec.expectedPreLaunchRejectedRpcs,
        unresolvedContainers: 0,
      };
    });
    const p3 = await runStageBPhase3ControlledSuiteR2({
      checks,
      expectedOrderedChecks: PHASE3_ORDERED_CHECK_SPECS_R2,
      expectedTotalChildLaunches: 13,
      expectedTotalPreLaunchRejectedRpcs: 6,
    });
    assert.equal(p3.operationalAbort, true);
    assert.equal(p3.countsVerified, false);
    assert.equal(p3.executedCount, 1);
    assert.deepEqual(ran, [1]);
    assert.match(p3.results[0].observedReason, /ACTUAL_REJECTED_RPC_COUNT_MISMATCH/);
  }

  // 3. Wrong actualChildLaunches on Check 3 (0 instead of 1) -> fails & stops at Check 3 (Checks 4..10 never run)
  {
    const ran = [];
    const checks = mkBaseChecks((spec) => {
      ran.push(spec.order);
      return {
        passed: true,
        observedReason: 'OK',
        actualChildLaunches: spec.order === 3 ? 0 : spec.expectedChildLaunches,
        actualPreLaunchRejectedRpcs: spec.expectedPreLaunchRejectedRpcs,
        unresolvedContainers: 0,
      };
    });
    const p3 = await runStageBPhase3ControlledSuiteR2({
      checks,
      expectedOrderedChecks: PHASE3_ORDERED_CHECK_SPECS_R2,
      expectedTotalChildLaunches: 13,
      expectedTotalPreLaunchRejectedRpcs: 6,
    });
    assert.equal(p3.operationalAbort, true);
    assert.equal(p3.countsVerified, false);
    assert.equal(p3.executedCount, 3);
    assert.equal(p3.passedCount, 2);
    assert.deepEqual(ran, [1, 2, 3]);
    assert.match(p3.results[2].observedReason, /ACTUAL_CHILD_LAUNCH_COUNT_MISMATCH/);

    const marginEval = evaluateStageBMarginR2({
      phase1: { completedCount: 30, overlaps: 0, operationalFailures: 0, unresolvedContainers: 0, sessionFirstSample0: { completeLifecycleMs: 10 }, sessionSubsequentWarmStats: { maxMs: 10, p95NearestRankMs: 10 } },
      phase2: { completedCount: 30, overlaps: 0, operationalFailures: 0, unresolvedContainers: 0, combinedStats: { maxMs: 10 } },
      phase3: p3,
      criteria: buildLiveStageBPacketFixture().packet.decisionAndStoppingRules.numericalSufficientMarginCriterion,
    });
    assert.equal(marginEval.classification, 'FAILED_NO_GO');
  }

  // 4. Swapped check identity vs expectedOrderedChecks -> throws BEFORE running any check!
  {
    const badChecks = mkBaseChecks();
    badChecks[0].id = 'wrong_check_id';
    await assert.rejects(
      () =>
        runStageBPhase3ControlledSuiteR2({
          checks: badChecks,
          expectedOrderedChecks: PHASE3_ORDERED_CHECK_SPECS_R2,
        }),
      /TIMING_R2_PHASE3_CHECK_ORDER_OR_IDENTITY_MISMATCH_1/,
    );
  }
});

test('R4-2: Real Phase 3 native fixture adapters return authentic affirmative AND negative abort cleanup proofs under shared 5000ms cutoff', async () => {
  const { packet, packetSha256 } = buildLiveStageBPacketFixture();
  const receipt = {
    proposalSha256: TIMING_R2_SHA,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
    stageBPacketSha256: packetSha256,
  };

  // Subcase A: Hung Check 3 (test_helper_unexpected_args) aborted at total 180000ms -> delayed clean broker shutdown succeeds in-budget
  {
    const vc = createManualVirtualClock(10000);
    const written = new Map();
    let check3ReadyResolve;
    const check3Ready = new Promise((r) => {
      check3ReadyResolve = r;
    });
    const runPromise = runStageBValidationR2({
      packet,
      packetSha256,
      receipt,
      root: repository,
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      existsFn: () => false,
      writeExclusiveFn: (p, t) => written.set(path.resolve(p), t),
      runBuild: async () => ({ helperBinarySha256: HELPER_BIN_SHA, brokerV3BinarySha256: BROKER_BIN_SHA }),
      runPhase1: async () => {
        vc.advance(60000);
        return { phase: 1, completedCount: 30, overlaps: 0, operationalFailures: 0, unresolvedContainers: 0, hostGateBlocked: false };
      },
      runPhase2: async () => {
        vc.advance(119500); // now = 189500 -> 500ms remaining before 190000 total deadline!
        return { phase: 2, completedCount: 30, overlaps: 0, operationalFailures: 0, unresolvedContainers: 0, hostGateBlocked: false };
      },
      runPhase3: ({ totalDeadlineAt, abortSignal, sharedCleanupDeadlineAt }) => {
        const checks = buildStageBPhase3NativeChecksR2({
          receipt,
          helperBinarySha256: HELPER_BIN_SHA,
          now: vc.now,
          timeOrigin: 1_700_000_000_000,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          createBrokerClient: ({ mode, receipt: r, expectedHelperBinarySha256 }) => {
            if (mode === 'controlled-self-test-v2') check3ReadyResolve();
            return new Win32JobBrokerClientV3({
              receipt: r,
              mode,
              expectedHelperBinarySha256,
              now: vc.now,
              timeOrigin: 1_700_000_000_000,
              setTimer: vc.setTimer,
              clearTimer: vc.clearTimer,
              syntheticTransport: true,
              transportFactory: () =>
                createCSharpExactSyntheticBrokerTransport({
                  mode,
                  pinnedHelperSha256: expectedHelperBinarySha256,
                  actualHelperSha256: HELPER_BIN_SHA,
                  vc,
                  sampleDurationMs: 5,
                  hangProfile: 'test_helper_unexpected_args',
                  delayShutdownMs: 200,
                }),
            });
          },
        });
        return runStageBPhase3ControlledSuiteR2({
          checks,
          expectedOrderedChecks: PHASE3_ORDERED_CHECK_SPECS_R2,
          expectedTotalChildLaunches: 13,
          expectedTotalPreLaunchRejectedRpcs: 6,
          now: vc.now,
          timeOrigin: 1_700_000_000_000,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          phaseWatchdogMs: 60000,
          totalDeadlineAt,
          abortSignal,
          sharedCleanupDeadlineAt,
        });
      },
    });

    // Wait deterministically for Check 3 to open its controlled-self-test-v2 broker and launch its hanging job
    await check3Ready;
    await vc.flushMicrotasks(40);
    // Cross total 180000ms deadline (at 190000) -> triggers abort + 200ms delayed shutdown
    await vc.advanceTo(190000);
    const sumKey = [...written.keys()].find((k) => k.endsWith('stage-b-validation-summary.json'));
    assert.equal(
      written.size,
      2,
      `Summary MUST NOT be written before Check 3 broker shutdown completes at 190200; sum=${sumKey ? written.get(sumKey) : 'none'}`,
    );
    await vc.advanceTo(190250);
    const summary = await runPromise;

    assert.equal(summary.totalWatchdogExceeded, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.phase3.executedCount, 3, 'Checks 1 & 2 pass, Check 3 hangs & aborts');
    assert.equal(summary.phase3.passedCount, 2);
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, true);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 0);
    assert.equal(summary.cleanupCoordination.cleanupComplete, true);
    assert.equal(vc.activeTimerCount, 0);
  }

  // Subcase B: Hung Check 3 whose broker shutdown FAILS with unresolved job -> authentic negative proof (NEVER fabricated true!)
  {
    const vc = createManualVirtualClock(10000);
    const written = new Map();
    let check3ReadyResolve;
    const check3Ready = new Promise((r) => {
      check3ReadyResolve = r;
    });
    const runPromise = runStageBValidationR2({
      packet,
      packetSha256,
      receipt,
      root: repository,
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      existsFn: () => false,
      writeExclusiveFn: (p, t) => written.set(path.resolve(p), t),
      runBuild: async () => ({ helperBinarySha256: HELPER_BIN_SHA, brokerV3BinarySha256: BROKER_BIN_SHA }),
      runPhase1: async () => {
        vc.advance(60000);
        return { phase: 1, completedCount: 30, overlaps: 0, operationalFailures: 0, unresolvedContainers: 0, hostGateBlocked: false };
      },
      runPhase2: async () => {
        vc.advance(119500);
        return { phase: 2, completedCount: 30, overlaps: 0, operationalFailures: 0, unresolvedContainers: 0, hostGateBlocked: false };
      },
      runPhase3: ({ totalDeadlineAt, abortSignal, sharedCleanupDeadlineAt }) => {
        const checks = buildStageBPhase3NativeChecksR2({
          receipt,
          helperBinarySha256: HELPER_BIN_SHA,
          now: vc.now,
          timeOrigin: 1_700_000_000_000,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          createBrokerClient: ({ mode, receipt: r, expectedHelperBinarySha256 }) => {
            if (mode === 'controlled-self-test-v2') check3ReadyResolve();
            return new Win32JobBrokerClientV3({
              receipt: r,
              mode,
              expectedHelperBinarySha256,
              now: vc.now,
              timeOrigin: 1_700_000_000_000,
              setTimer: vc.setTimer,
              clearTimer: vc.clearTimer,
              syntheticTransport: true,
              transportFactory: () =>
                createCSharpExactSyntheticBrokerTransport({
                  mode,
                  pinnedHelperSha256: expectedHelperBinarySha256,
                  actualHelperSha256: HELPER_BIN_SHA,
                  vc,
                  sampleDurationMs: 5,
                  hangProfile: 'test_helper_unexpected_args',
                  failShutdownWithUnresolvedJobId: 'job-1',
                  delayShutdownMs: 50,
                }),
            });
          },
        });
        return runStageBPhase3ControlledSuiteR2({
          checks,
          expectedOrderedChecks: PHASE3_ORDERED_CHECK_SPECS_R2,
          expectedTotalChildLaunches: 13,
          expectedTotalPreLaunchRejectedRpcs: 6,
          now: vc.now,
          timeOrigin: 1_700_000_000_000,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          phaseWatchdogMs: 60000,
          totalDeadlineAt,
          abortSignal,
          sharedCleanupDeadlineAt,
        });
      },
    });

    await check3Ready;
    await vc.flushMicrotasks(40);
    await vc.advanceTo(190100);
    const summary = await runPromise;

    assert.equal(summary.totalWatchdogExceeded, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, false, 'Failed broker shutdown MUST report cleanupComplete=false');
    assert.ok(summary.phase3.cleanupProof.unresolvedContainers >= 1);
    assert.ok(summary.phase3.cleanupProof.unresolvedIds.includes('job-1'));
    assert.equal(summary.cleanupCoordination.cleanupComplete, false);
    assert.ok(summary.cleanupCoordination.unresolvedContainers >= 1);
    assert.equal(vc.activeTimerCount, 0);
  }
});

test('R3-4: Stage B source closure covers all 30 files with zero missing local ESM imports', () => {
  const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2, repository);
  assert.equal(closure.verified, true);
  assert.equal(closure.missing.length, 0);
  assert.equal(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.length, 30);
});
