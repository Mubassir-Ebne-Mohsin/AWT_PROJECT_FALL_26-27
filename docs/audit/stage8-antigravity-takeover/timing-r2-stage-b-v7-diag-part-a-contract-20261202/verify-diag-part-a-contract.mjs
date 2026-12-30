/**
 * Source-only contract, schema, outcome-taxonomy, and V7 preservation verifier
 * for the Part A Telemetry-Only Bounded Phase-1 Diagnostic Contract
 * (calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.proposed.json).
 *
 * Strictly zero native execution, zero compilation, zero edits to any of the
 * 33 pinned V7 files, frozen binaries, receipts, markers, or failure evidence.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  verifyLocalImportClosureR2,
} from '../../../../calibration/region-lab/lib/timing-r2-harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../../..');
const OUT_FILE = path.join(HERE, 'diag-part-a-contract-verification.json');

function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function relPath(absPath) {
  return path.relative(REPO_ROOT, absPath).replace(/\\/g, '/');
}

/**
 * Reference classifier implementing the exact non-speculative outcome taxonomy
 * defined in timing-feasibility-r2-stage-b-v7-diag-part-a.proposed.json.
 * Used purely to validate schema completeness and mutual exclusivity across
 * all 8 outcome classes (zero native spawns).
 */
function classifyPartADiagnosticOutcome(session) {
  if (
    !session ||
    session.protocolFault ||
    session.malformedFrame ||
    session.diagnosticLogBudgetExceeded ||
    session.missingRequiredTelemetry ||
    session.unresolvedContainers > 0 ||
    session.postTerminateCleanupFailed
  ) {
    return {
      classification: 'INVALID_OR_INCOMPLETE_DIAGNOSTIC',
      provesSpontaneousDrain: false,
      claimsV7FailureVanished: false,
      prescribesSpeculativeFix: false,
    };
  }
  if (session.abortedByHostPowerOverlapOrWatchdog) {
    return {
      classification: 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP',
      provesSpontaneousDrain: false,
      claimsV7FailureVanished: false,
      prescribesSpeculativeFix: false,
    };
  }
  const triggerSample = session.triggerSample ?? null;
  if (!triggerSample) {
    assert.equal(session.completedCleanSamples, 30);
    return {
      classification: 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES',
      provesSpontaneousDrain: false,
      claimsV7FailureVanished: false,
      prescribesSpeculativeFix: false,
    };
  }
  if (triggerSample.initialForce === true) {
    return {
      classification: 'PRE_CLEANUP_OR_INVALID_SAMPLE_BEFORE_VERIFY',
      provesSpontaneousDrain: false,
      claimsV7FailureVanished: false,
      prescribesSpeculativeFix: false,
    };
  }
  const raw = triggerSample.initialVerify?.rawReplyBeforeNormalization;
  const rootPid = triggerSample.rootPid;
  if (!raw || typeof raw !== 'object') {
    return {
      classification: 'INVALID_OR_INCOMPLETE_DIAGNOSTIC',
      provesSpontaneousDrain: false,
      claimsV7FailureVanished: false,
      prescribesSpeculativeFix: false,
    };
  }
  // Enforce win32Error honesty rule: if omitted on frozen Broker V4 wire, MUST be null + explicit provenance, NEVER 0
  if (!Object.prototype.hasOwnProperty.call(raw, 'win32Error')) {
    assert.equal(triggerSample.initialVerify.win32Error, null);
    assert.equal(triggerSample.initialVerify.win32ErrorProvenance, 'unavailable_in_frozen_broker_v4_wire');
  }
  if (raw.reason === 'JOB_QUERY_FAILED' && raw.verified === false && raw.descendantsChecked === false) {
    return {
      classification: 'H3_JOB_QUERY_FAILED_OBSERVED',
      provesSpontaneousDrain: false,
      claimsV7FailureVanished: false,
      prescribesSpeculativeFix: false,
    };
  }
  if (
    raw.ok === true &&
    raw.exited === false &&
    raw.verified === true &&
    raw.descendantsChecked === true &&
    raw.reason === 'OWNED_TREE_REMAINS'
  ) {
    if (
      raw.rootExited === true &&
      raw.assignedCount === 1 &&
      Array.isArray(raw.remainingPids) &&
      raw.remainingPids.length === 1 &&
      raw.remainingPids[0] === rootPid
    ) {
      return {
        classification: 'H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT',
        provesSpontaneousDrain: false, // immediate forced cleanup prevents proving spontaneous drain
        claimsV7FailureVanished: false,
        prescribesSpeculativeFix: false,
      };
    }
    if (
      (Number.isSafeInteger(raw.assignedCount) && raw.assignedCount > 1) ||
      (Array.isArray(raw.remainingPids) && raw.remainingPids.some((p) => p !== rootPid))
    ) {
      return {
        classification: 'H2_NON_ROOT_PROCESS_OBSERVED',
        provesSpontaneousDrain: false,
        claimsV7FailureVanished: false,
        prescribesSpeculativeFix: false,
      };
    }
  }
  return {
    classification: 'OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY',
    provesSpontaneousDrain: false,
    claimsV7FailureVanished: false,
    prescribesSpeculativeFix: false,
  };
}

function verifyContractPacketAndSchema() {
  const packetPath = path.join(
    REPO_ROOT,
    'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.proposed.json',
  );
  const packetSha = sha256File(packetPath);
  const packet = JSON.parse(fs.readFileSync(packetPath, 'utf8'));

  // 1. Strict non-executable / zero-Part-B / zero-rebuild contract assertions
  assert.equal(packet.status, 'proposed-not-approved-not-executable');
  assert.equal(packet.authorization.executable, false);
  assert.equal(packet.authorization.isApprovalReceipt, false);
  assert.equal(packet.authorization.diagnosticExecutionAuthorized, false);
  assert.equal(packet.authorization.stageBCompilationAndNativeAuthorized, false);
  assert.equal(packet.authorization.stageCPhysicalMeasurementAuthorized, false);
  assert.equal(packet.authorization.attemptsAuthorized, 0);
  assert.equal(packet.authorization.automaticRetry, false);
  assert.equal(packet.authorization.rebuildRequired, false);
  assert.equal(packet.authorization.partBDrainIncluded, false);
  assert.equal(packet.authorization.sourceImplementationAuthorizedYet, false);
  assert.equal(packet.authorization.r2ConsumptionLedgerMustRemainAbsent, true);
  assert.equal(packet.authorization.v7ActivatedReceiptMustRemainUntouched, true);
  assert.equal(packet.authorization.commitPushDeploy, false);

  // 2. Strict behavioral invariance
  const inv = packet.strictBehavioralInvariance;
  for (const key of [
    'noNewRetry',
    'noNewPollOrGraceInterval',
    'no50msDrain',
    'noChangedTerminationRule',
    'noChangedOwnedQueryTerminatedValidityRule',
    'noChangedCadence',
    'noChangedDeadlinesOrCleanupCutoff',
    'noChangedHostOrPowerGates',
    'noInPlaceModificationOfV7PinnedSources',
    'noRebuildOfFrozenV7Binaries',
    'timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence',
  ]) {
    assert.equal(inv[key], true, `Behavioral invariance flag must be true: ${key}`);
  }

  // 3. Bounded Phase-1-only execution contract
  const exec = packet.boundedExecutionContract;
  assert.equal(exec.sessionsMax, 1);
  assert.equal(exec.phaseScope, 'phase1_real_helper_sequential_cadence_only');
  assert.equal(exec.phases2And3Forbidden, true);
  assert.equal(exec.brokerMode, '--mode=power-status-v2');
  assert.equal(exec.fixturesUsed, false);
  assert.equal(exec.maxSamples, 30);
  assert.equal(exec.anchoredTickOffsetsMs.length, 30);
  assert.equal(exec.anchoredTickOffsetsMs[0], 0);
  assert.equal(exec.anchoredTickOffsetsMs[29], 29000);
  assert.equal(exec.cadenceIntervalMs, 1000);
  assert.equal(exec.phaseWatchdogMs, 60000);
  assert.equal(exec.sampleDeadlineMs, 5000);
  assert.equal(exec.immutableCleanupCutoffMs, 5000);
  assert.equal(exec.hostAndPowerGates.minPreflightAvailableMiB, 2048);
  assert.equal(exec.hostAndPowerGates.minDuringAvailableMiB, 1536);
  assert.equal(exec.hostAndPowerGates.minLogicalCpus, 4);
  assert.equal(exec.hostAndPowerGates.requiredAcPower, 'Online');
  assert.equal(exec.automaticRetry, false);

  // 4. win32Error honest-absence policy
  assert.equal(packet.reusedFrozenV7NativeBinaries.win32ErrorWirePolicy.frozenBrokerV4EmitsWin32Error, false);
  assert.equal(packet.reusedFrozenV7NativeBinaries.win32ErrorWirePolicy.valueWhenOmittedOnWire, null);
  assert.equal(
    packet.reusedFrozenV7NativeBinaries.win32ErrorWirePolicy.provenanceWhenOmittedOnWire,
    'unavailable_in_frozen_broker_v4_wire',
  );
  assert.equal(packet.reusedFrozenV7NativeBinaries.win32ErrorWirePolicy.neverCoerceMissingToZero, true);

  // 5. Required telemetry schema fields
  const schema = packet.telemetryCaptureSchema;
  for (const field of [
    'role',
    'generation',
    'scopeId',
    'jobId',
    'rootPid',
    'identityToken',
    'initialForce',
    'initialVerify',
    'forcedEscalation',
    'forcedTerminate',
    'postTerminateVerify',
    'cleanupOutcome',
    'instrumentationOverheadMs',
  ]) {
    assert.equal(schema.requiredPerSampleFields.includes(field), true, `Missing required sample field: ${field}`);
  }
  for (const vf of [
    'reqId',
    'sentAtMs',
    'receivedAtMs',
    'rawReplyBeforeNormalization',
    'win32Error',
    'win32ErrorProvenance',
    'derivedProof',
    'isVerifiedExitProof',
  ]) {
    assert.equal(schema.verifyCaptureFields.includes(vf), true, `Missing required verify field: ${vf}`);
  }

  // 6. Distinct receipt & exclusive output paths must currently NOT exist
  const diagReceiptPath = path.join(REPO_ROOT, packet.distinctOneShotReceiptAndExclusiveOutputs.distinctDiagnosticReceiptPath);
  const diagRunDirPath = path.join(REPO_ROOT, packet.distinctOneShotReceiptAndExclusiveOutputs.exclusiveOutputDirectory);
  assert.equal(fs.existsSync(diagReceiptPath), false, 'Distinct diagnostic receipt must NOT exist yet');
  assert.equal(fs.existsSync(diagRunDirPath), false, 'Exclusive diagnostic run directory must NOT exist yet');
  assert.equal(packet.distinctOneShotReceiptAndExclusiveOutputs.exclusiveWriteMode, 'wx');
  assert.notEqual(
    packet.distinctOneShotReceiptAndExclusiveOutputs.distinctDiagnosticReceiptPath,
    'calibration/region-lab/approval.timing-feasibility-r2.json',
  );

  // 7. Validate all 8 outcome taxonomy classes via synthetic fixtures (including win32Error:0 rejection check)
  const expectedClasses = Object.keys(packet.outcomeClassificationTaxonomy.classes);
  assert.equal(expectedClasses.length, 8);
  assert.equal(packet.outcomeClassificationTaxonomy.noSpeculativeFixPrescribed, true);

  const syntheticProbes = [
    {
      name: 'H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT',
      input: {
        unresolvedContainers: 0,
        triggerSample: {
          rootPid: 9105,
          initialForce: false,
          initialVerify: {
            win32Error: null,
            win32ErrorProvenance: 'unavailable_in_frozen_broker_v4_wire',
            rawReplyBeforeNormalization: {
              reqId: 16,
              ok: true,
              jobId: 'job-5',
              exited: false,
              verified: true,
              descendantsChecked: true,
              rootExited: true,
              assignedCount: 1,
              remainingPids: [9105],
              reason: 'OWNED_TREE_REMAINS',
            },
          },
        },
      },
    },
    {
      name: 'H2_NON_ROOT_PROCESS_OBSERVED',
      input: {
        unresolvedContainers: 0,
        triggerSample: {
          rootPid: 9105,
          initialForce: false,
          initialVerify: {
            win32Error: null,
            win32ErrorProvenance: 'unavailable_in_frozen_broker_v4_wire',
            rawReplyBeforeNormalization: {
              reqId: 16,
              ok: true,
              jobId: 'job-5',
              exited: false,
              verified: true,
              descendantsChecked: true,
              rootExited: true,
              assignedCount: 1,
              remainingPids: [99999],
              reason: 'OWNED_TREE_REMAINS',
            },
          },
        },
      },
    },
    {
      name: 'H3_JOB_QUERY_FAILED_OBSERVED',
      input: {
        unresolvedContainers: 0,
        triggerSample: {
          rootPid: 9105,
          initialForce: false,
          initialVerify: {
            win32Error: null,
            win32ErrorProvenance: 'unavailable_in_frozen_broker_v4_wire',
            rawReplyBeforeNormalization: {
              reqId: 16,
              ok: true,
              jobId: 'job-5',
              exited: false,
              verified: false,
              descendantsChecked: false,
              rootExited: false,
              remainingPids: [9105],
              reason: 'JOB_QUERY_FAILED',
            },
          },
        },
      },
    },
    {
      name: 'OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY',
      input: {
        unresolvedContainers: 0,
        triggerSample: {
          rootPid: 9105,
          initialForce: false,
          initialVerify: {
            win32Error: null,
            win32ErrorProvenance: 'unavailable_in_frozen_broker_v4_wire',
            rawReplyBeforeNormalization: {
              reqId: 16,
              ok: true,
              jobId: 'job-5',
              exited: false,
              verified: true,
              descendantsChecked: true,
              rootExited: false,
              assignedCount: 1,
              remainingPids: [9105],
              reason: 'OWNED_TREE_REMAINS',
            },
          },
        },
      },
    },
    {
      name: 'PRE_CLEANUP_OR_INVALID_SAMPLE_BEFORE_VERIFY',
      input: {
        unresolvedContainers: 0,
        triggerSample: {
          rootPid: 9105,
          initialForce: true,
          initialVerify: null,
        },
      },
    },
    {
      name: 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP',
      input: {
        unresolvedContainers: 0,
        abortedByHostPowerOverlapOrWatchdog: true,
      },
    },
    {
      name: 'INVALID_OR_INCOMPLETE_DIAGNOSTIC',
      input: {
        unresolvedContainers: 1,
      },
    },
    {
      name: 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES',
      input: {
        unresolvedContainers: 0,
        completedCleanSamples: 30,
        triggerSample: null,
      },
    },
  ];

  const probeResults = [];
  for (const probe of syntheticProbes) {
    const out = classifyPartADiagnosticOutcome(probe.input);
    assert.equal(out.classification, probe.name);
    assert.equal(out.provesSpontaneousDrain, false);
    assert.equal(out.claimsV7FailureVanished, false);
    assert.equal(out.prescribesSpeculativeFix, false);
    probeResults.push({ expected: probe.name, actual: out.classification, passed: true });
  }

  // Negative check: inventing win32Error: 0 when omitted on wire MUST be rejected
  assert.throws(() => {
    classifyPartADiagnosticOutcome({
      unresolvedContainers: 0,
      triggerSample: {
        rootPid: 9105,
        initialForce: false,
        initialVerify: {
          win32Error: 0,
          win32ErrorProvenance: 'unavailable_in_frozen_broker_v4_wire',
          rawReplyBeforeNormalization: {
            reqId: 16,
            ok: true,
            jobId: 'job-5',
            exited: false,
            verified: false,
            descendantsChecked: false,
            rootExited: false,
            remainingPids: [9105],
            reason: 'JOB_QUERY_FAILED',
          },
        },
      },
    });
  }, /AssertionError/);

  return {
    packetFile: relPath(packetPath),
    packetSha256: packetSha,
    contractChecksPassed: true,
    outcomeTaxonomyProbesPassed: `${probeResults.length}/${expectedClasses.length}`,
    inventedWin32ErrorZeroRejected: true,
    distinctDiagnosticReceiptAbsent: !fs.existsSync(diagReceiptPath),
    exclusiveDiagnosticRunDirAbsent: !fs.existsSync(diagRunDirPath),
    probeResults,
  };
}

function verifyFullPreservation() {
  const packet = JSON.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.proposed.json'),
      'utf8',
    ),
  );
  const v7Packet = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json'), 'utf8'),
  );

  // 1. Exact 33/33 V7 pins match BOTH live disk AND original V7 packet
  const diagPins = packet.preservedV7BaselinePins.stageBV7SourceClosurePins;
  const origPins = v7Packet.pinnedStageBExecutableHarness.stageBSourceClosurePins;
  assert.deepEqual(diagPins, origPins, 'Proposed diagnostic packet 33 V7 pins must match V7 packet byte-for-byte');
  const pinEntries = Object.entries(diagPins);
  assert.equal(pinEntries.length, 33);
  for (const [fileRel, expectedSha] of pinEntries) {
    assert.equal(sha256File(path.join(REPO_ROOT, fileRel)), expectedSha, `V7 source drift: ${fileRel}`);
  }
  const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2, REPO_ROOT);
  assert.equal(closure.verified, true);
  assert.equal(closure.missing.length, 0);

  // 2. Reused frozen V7 binaries + provenance intact
  const helperBin = packet.reusedFrozenV7NativeBinaries.powerStatusHelperExe;
  const brokerBin = packet.reusedFrozenV7NativeBinaries.jobBrokerV4Exe;
  assert.equal(sha256File(path.join(REPO_ROOT, helperBin.file)), helperBin.sha256);
  assert.equal(sha256File(path.join(REPO_ROOT, helperBin.sourceFile)), helperBin.sourceSha256);
  assert.equal(sha256File(path.join(REPO_ROOT, helperBin.buildProvenanceFile)), helperBin.buildProvenanceSha256);
  assert.equal(sha256File(path.join(REPO_ROOT, brokerBin.file)), brokerBin.sha256);
  assert.equal(sha256File(path.join(REPO_ROOT, brokerBin.sourceFile)), brokerBin.sourceSha256);
  assert.equal(sha256File(path.join(REPO_ROOT, brokerBin.buildProvenanceFile)), brokerBin.buildProvenanceSha256);

  // 3. Review basis + preserved V7 baseline pins
  for (const [label, spec] of Object.entries(packet.reviewBasis)) {
    if (spec && typeof spec === 'object' && spec.file && spec.sha256) {
      assert.equal(sha256File(path.join(REPO_ROOT, spec.file)), spec.sha256, `Review basis drift (${label}): ${spec.file}`);
    }
  }
  for (const key of [
    'stageBV7Packet',
    'v7ActivatedReceipt',
    'v7ArchivedDeferredReceipt',
    'v7ExecutionStartMarker',
    'v7FailedPhase1Evidence',
    'v7FailedSummaryEvidence',
  ]) {
    const entry = packet.preservedV7BaselinePins[key];
    assert.equal(sha256File(path.join(REPO_ROOT, entry.file)), entry.sha256, `V7 baseline drift (${key}): ${entry.file}`);
  }

  // 4. All 13 saved V7 run/launcher files in Codex verified-result.json
  const codexVerified = JSON.parse(
    fs.readFileSync(
      path.join(
        REPO_ROOT,
        'docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v7-native-result-review-20261202/verified-result.json',
      ),
      'utf8',
    ),
  );
  assert.equal(codexVerified.files.length, 13);
  for (const f of codexVerified.files) {
    assert.equal(sha256File(path.join(REPO_ROOT, f.file)), f.sha256, `Saved V7 evidence drift: ${f.file}`);
  }

  // 5. Absent R2 consumption ledger
  const r2LedgerPath = path.join(REPO_ROOT, packet.preservedV7BaselinePins.r2ConsumptionLedgerMustBeAbsent);
  assert.equal(fs.existsSync(r2LedgerPath), false, 'R2 consumption ledger must remain absent');

  // 6. Prior frozen Broker V1/V2, 13/13 consumed screen1 manifest, R1 ledger, 44/44 frozen V4 pins
  assert.equal(
    sha256File(path.join(REPO_ROOT, 'calibration/region-lab/native/timing-r1-win32-job-broker.exe')),
    '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
  );
  assert.equal(
    sha256File(path.join(REPO_ROOT, 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe')),
    '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
  );
  assert.equal(
    sha256File(path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json')),
    '09f2c813a29aaf1f6bbc7146ad66877e55b65d729f96ade73665538782adfe13',
  );

  const screen1Dir = path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1');
  const screen1Manifest = JSON.parse(fs.readFileSync(path.join(screen1Dir, 'manifest.json'), 'utf8'));
  const screen1Entries = Object.entries(screen1Manifest);
  assert.equal(screen1Entries.length, 13);
  for (const [f, sha] of screen1Entries) {
    assert.equal(sha256File(path.join(screen1Dir, f)), sha, `screen1 drift: ${f}`);
  }

  const v4Pkg = JSON.parse(
    fs.readFileSync(
      path.join(
        REPO_ROOT,
        'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json',
      ),
      'utf8',
    ),
  );
  const v4Entries = Object.entries(v4Pkg.finalSourcePins);
  assert.equal(v4Entries.length, 44);
  for (const [f, sha] of v4Entries) {
    assert.equal(sha256File(path.join(REPO_ROOT, f)), sha, `V4 pin drift: ${f}`);
  }

  return {
    v7SourcePinsMatched: `${pinEntries.length}/33`,
    v7LocalImportClosureCount: closure.closureCount,
    v7MissingLocalImports: closure.missing.length,
    reusedFrozenV7BinariesIntact: '2/2',
    savedV7RunAndLauncherFilesIntact: `${codexVerified.files.length}/13`,
    v7ActivatedReceiptIntact: true,
    r2ConsumptionLedgerAbsent: true,
    consumedScreen1ManifestIntact: `${screen1Entries.length}/13`,
    frozenV4PinsIntact: `${v4Entries.length}/44`,
  };
}

function main() {
  const contractAudit = verifyContractPacketAndSchema();
  const preservationAudit = verifyFullPreservation();
  const scriptSha = sha256File(fileURLToPath(import.meta.url));

  const report = {
    kind: 'timing-r2-stage-b-v7-diag-part-a-contract-verification',
    generatedAt: new Date().toISOString(),
    scope:
      'Source-only verification of Part A telemetry-only bounded Phase-1 diagnostic contract, schema, non-speculative outcome taxonomy, proposed non-executable packet, and full V7 preservation. Zero Part B 50ms drain, zero pinned edits, zero rebuild, zero native execution, zero receipt activation/reset.',
    partBDrainIncluded: false,
    rebuildExecuted: false,
    nativeCodeExecuted: false,
    stage8Complete: false,
    latestFullReportedSimulatorAccuracy: '29 passed, 9 failed, 4 inconclusive of 42',
    scriptFile: relPath(fileURLToPath(import.meta.url)),
    scriptSha256: scriptSha,
    contractAudit,
    preservationAudit,
    overallVerificationPassed: true,
  };

  fs.writeFileSync(OUT_FILE, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  const outSha = sha256File(OUT_FILE);
  console.log(
    JSON.stringify(
      {
        overallVerificationPassed: report.overallVerificationPassed,
        packetSha256: contractAudit.packetSha256,
        outcomeTaxonomyProbesPassed: contractAudit.outcomeTaxonomyProbesPassed,
        inventedWin32ErrorZeroRejected: contractAudit.inventedWin32ErrorZeroRejected,
        v7SourcePinsMatched: preservationAudit.v7SourcePinsMatched,
        reusedFrozenV7BinariesIntact: preservationAudit.reusedFrozenV7BinariesIntact,
        savedV7RunAndLauncherFilesIntact: preservationAudit.savedV7RunAndLauncherFilesIntact,
        consumedScreen1ManifestIntact: preservationAudit.consumedScreen1ManifestIntact,
        frozenV4PinsIntact: preservationAudit.frozenV4PinsIntact,
        r2ConsumptionLedgerAbsent: preservationAudit.r2ConsumptionLedgerAbsent,
        scriptSha256: scriptSha,
        verificationFile: relPath(OUT_FILE),
        verificationSha256: outSha,
      },
      null,
      2,
    ),
  );
}

main();
