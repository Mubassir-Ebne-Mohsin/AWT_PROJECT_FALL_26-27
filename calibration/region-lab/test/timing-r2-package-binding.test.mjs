import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TIMING_R2_SHA, hashR2, makePlansR2, packetR2 } from '../lib/timing-r2-core.mjs';
import {
  BROKER_V3_BIN_REL,
  BROKER_V3_SRC_REL,
  POWER_HELPER_BIN_REL,
  POWER_HELPER_SRC_REL,
  R2_LEDGER_FILENAME,
  verifyApprovedTimingPackageR2,
} from '../lib/timing-r2-package-binding.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_A_R2,
  TIMING_STAGE_B_FROZEN_BINARIES_R2,
  physicalPreflightR2,
  runTimingCampaignR2,
} from '../lib/timing-r2-harness.mjs';

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * Builds an isolated temporary Stage C package fixture using synthetic placeholder binary bytes.
 * Zero real compilation, zero native execution, zero writes to workspace.
 */
function buildTempBindingFixture() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r2-binding-'));
  const outputRoot = path.join(tmpRoot, 'timing-feasibility-runs');
  fs.mkdirSync(outputRoot, { recursive: true });

  const allowlist = [...TIMING_SOURCE_ALLOWLIST_STAGE_A_R2, ...TIMING_STAGE_B_FROZEN_BINARIES_R2];
  const liveSources = {};
  for (const rel of allowlist) {
    const full = path.join(tmpRoot, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const content = Buffer.from(`synthetic-fixture:${rel}`, 'utf8');
    fs.writeFileSync(full, content);
    liveSources[rel] = sha(content);
  }
  const inventorySha = hashR2(liveSources);
  const spec = packetR2();
  const plans = makePlansR2();
  const approvedRunId = 'timing-r2-20261201-screen1';

  const pkg = {
    format: 'stressforge-timing-r2-final-measurement-package',
    proposalSha256: TIMING_R2_SHA,
    proposedRunId: approvedRunId,
    exclusiveConsumptionLedgerFile: `calibration/region-lab/timing-feasibility-runs/${R2_LEDGER_FILENAME}`,
    finalSourcePinCount: allowlist.length,
    finalSourcePins: { ...liveSources },
    finalSourceInventorySha256: inventorySha,
    frozenNativeProvenance: {
      brokerV3Binary: { file: BROKER_V3_BIN_REL, sha256: liveSources[BROKER_V3_BIN_REL] },
      powerHelperBinary: { file: POWER_HELPER_BIN_REL, sha256: liveSources[POWER_HELPER_BIN_REL] },
      brokerV3Source: { file: BROKER_V3_SRC_REL, sha256: liveSources[BROKER_V3_SRC_REL] },
      powerHelperSource: { file: POWER_HELPER_SRC_REL, sha256: liveSources[POWER_HELPER_SRC_REL] },
    },
    unchangedSchedule: {
      seed: spec.workload.seed,
      warmupMs: spec.workload.warmupMs,
      observationMs: spec.workload.observationMs,
      drainMs: spec.workload.drainMs,
      cooldownMs: spec.workload.cooldownMs,
      scheduledTotalMs: spec.workload.scheduledTotalMs,
      cadenceMs: spec.commonMonitoring.cadenceMs,
      freshnessLimitMs: spec.commonMonitoring.freshnessLimitMs,
      plans: plans.map((p) => ({
        position: p.cell.position,
        cellId: p.cell.cellId,
        mode: p.cell.mode,
        rps: p.cell.rps,
        seed: p.cell.seed,
        planSha256: p.sha256,
        scheduledRoots: p.roots.length,
      })),
    },
    unchangedLimits: spec.limits,
  };

  const packageRel = 'packages/timing-r2-final-package.json';
  const packageFull = path.join(tmpRoot, packageRel);
  fs.mkdirSync(path.dirname(packageFull), { recursive: true });
  const pkgBytes = Buffer.from(JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  fs.writeFileSync(packageFull, pkgBytes);

  const receipt = {
    format: 'stressforge-timing-feasibility-r2-receipt-v1',
    proposalSha256: TIMING_R2_SHA,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
    stageCPhysicalMeasurementAuthorized: true,
    measurementExecution: 'explicitly_authorized',
    attemptsAuthorized: 1,
    attemptConsumed: false,
    approvedRunId,
    packageFile: packageRel,
    packageSha256: sha(pkgBytes),
    finalSourceInventorySha256: inventorySha,
    brokerV3BinarySha256: liveSources[BROKER_V3_BIN_REL],
    powerHelperBinarySha256: liveSources[POWER_HELPER_BIN_REL],
  };

  const sources = (r) => {
    const out = {};
    for (const rel of allowlist) out[rel] = sha(fs.readFileSync(path.join(r, rel)));
    return out;
  };

  return {
    tmpRoot,
    outputRoot,
    allowlist,
    sources,
    pkg,
    packageRel,
    packageFull,
    receipt,
    approvedRunId,
    cleanup: () => fs.rmSync(tmpRoot, { recursive: true, force: true }),
  };
}

test('verifyApprovedTimingPackageR2 positive path reaches onStartBroker with pinned --helper-sha256 CLI args', async () => {
  const fx = buildTempBindingFixture();
  try {
    let brokerStartCalled = false;
    let receivedArgs = null;
    const res = await physicalPreflightR2(fx.receipt, {
      runId: fx.approvedRunId,
      root: fx.tmpRoot,
      outputRoot: fx.outputRoot,
      allowlist: fx.allowlist,
      sources: fx.sources,
      onStartBroker: ({ binding, cliArgs }) => {
        brokerStartCalled = true;
        receivedArgs = cliArgs;
        return { valid: true, cleanupComplete: true, binding };
      },
    });
    assert.equal(brokerStartCalled, true);
    assert.deepEqual(receivedArgs, [
      '--mode=power-status-v2',
      `--helper-sha256=${fx.receipt.powerHelperBinarySha256}`,
    ]);
    assert.equal(res.binding.approvedRunId, fx.approvedRunId);
  } finally {
    fx.cleanup();
  }
});

test('Pre-native R2 binding rejects deferred receipt, R1 reuse, V2 broker reuse, drift, wrong runId, and consumed R2 ledger BEFORE broker startup', async () => {
  const fx = buildTempBindingFixture();
  try {
    const deferred = JSON.parse(
      fs.readFileSync(new URL('../approval.timing-feasibility-r2.json', import.meta.url), 'utf8'),
    );
    let brokerCalled = false;
    const sentinel = () => {
      brokerCalled = true;
      throw new Error('BROKER_MUST_NOT_START');
    };

    // 1. Deferred Stage A receipt refused
    await assert.rejects(
      () =>
        runTimingCampaignR2({
          runId: fx.approvedRunId,
          receipt: deferred,
          root: fx.tmpRoot,
          outputRoot: fx.outputRoot,
          allowlist: fx.allowlist,
          sources: fx.sources,
          onStartBroker: sentinel,
        }),
      /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/,
    );

    // 2. Reused R1 proposal SHA refused
    await assert.rejects(
      () =>
        physicalPreflightR2(
          { ...fx.receipt, proposalSha256: 'd8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a' },
          {
            runId: fx.approvedRunId,
            root: fx.tmpRoot,
            outputRoot: fx.outputRoot,
            allowlist: fx.allowlist,
            sources: fx.sources,
            onStartBroker: sentinel,
          },
        ),
      /TIMING_R2_R1_RECEIPT_REUSE_FORBIDDEN/,
    );

    // 3. Reused frozen V2 broker SHA refused
    await assert.rejects(
      () =>
        physicalPreflightR2(
          { ...fx.receipt, brokerV3BinarySha256: '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f' },
          {
            runId: fx.approvedRunId,
            root: fx.tmpRoot,
            outputRoot: fx.outputRoot,
            allowlist: fx.allowlist,
            sources: fx.sources,
            onStartBroker: sentinel,
          },
        ),
      /TIMING_R2_APPROVED_BROKER_V3_SHA_SCHEMA/,
    );

    // 4. Wrong runId refused
    await assert.rejects(
      () =>
        runTimingCampaignR2({
          runId: 'timing-r2-different-run',
          receipt: fx.receipt,
          root: fx.tmpRoot,
          outputRoot: fx.outputRoot,
          allowlist: fx.allowlist,
          sources: fx.sources,
          onStartBroker: sentinel,
        }),
      /TIMING_R2_APPROVED_RUN_ID_MISMATCH/,
    );

    // 5. Tampered helper binary on disk refused
    const helperPath = path.join(fx.tmpRoot, POWER_HELPER_BIN_REL);
    const origBytes = fs.readFileSync(helperPath);
    fs.writeFileSync(helperPath, Buffer.from('tampered-helper-bytes', 'utf8'));
    assert.throws(
      () =>
        verifyApprovedTimingPackageR2({
          receipt: fx.receipt,
          allowlist: fx.allowlist,
          sources: fx.sources,
          runId: fx.approvedRunId,
          requireRunId: true,
          root: fx.tmpRoot,
          outputRoot: fx.outputRoot,
        }),
      /TIMING_R2_APPROVED_SOURCE_PIN_MISMATCH/,
    );
    fs.writeFileSync(helperPath, origBytes);

    // 6. Existing consumed R2 ledger refused
    const ledgerPath = path.join(fx.outputRoot, R2_LEDGER_FILENAME);
    fs.writeFileSync(ledgerPath, JSON.stringify({ runId: fx.approvedRunId, consumedAt: '2026-12-01T00:00:00Z' }));
    assert.throws(
      () =>
        verifyApprovedTimingPackageR2({
          receipt: fx.receipt,
          allowlist: fx.allowlist,
          sources: fx.sources,
          runId: fx.approvedRunId,
          requireRunId: true,
          root: fx.tmpRoot,
          outputRoot: fx.outputRoot,
        }),
      /TIMING_R2_ATTEMPT_ALREADY_CONSUMED/,
    );

    assert.equal(brokerCalled, false, 'Broker startup sentinel must NEVER be reached on any binding failure');
  } finally {
    fx.cleanup();
  }
});
