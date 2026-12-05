import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  TIMING_SOURCE_ALLOWLIST_V4,
  physicalPreflightV4,
  runTimingCampaignV4,
  timingSourcesV4,
  verifyApprovedTimingPackageForHarnessV4,
} from '../lib/timing-r1-harness-v4.mjs';
import { verifyApprovedTimingPackageV4 } from '../lib/timing-r1-package-binding-v4.mjs';
import { Win32JobBrokerClientV2 } from '../lib/timing-r1-win32-broker-adapter-v2.mjs';
import { LEDGER_FILENAME } from '../lib/timing-r1-campaign-v3.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const p = (rel) => path.join(root, rel);
const readJson = (rel) => JSON.parse(fs.readFileSync(p(rel), 'utf8'));
const shaFile = (absPath) => crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');

const PACKAGE_REL = 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json';
const deferredReceipt = readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
const containmentReceipt = readJson('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json');

function makeActivatedInMemoryReceipt(overrides = {}) {
  const pkgPath = p(PACKAGE_REL);
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  return {
    ...deferredReceipt,
    measurementExecution: 'explicitly_authorized',
    attemptsAuthorized: 1,
    attemptConsumed: false,
    packageFile: PACKAGE_REL,
    packageSha256: shaFile(pkgPath),
    finalSourceInventorySha256: pkg.finalSourceInventorySha256,
    approvedRunId: pkg.proposedRunId,
    containmentProposalSha256: containmentReceipt.proposalSha256,
    ...overrides,
  };
}

async function withBrokerStartSentinel(fn) {
  const origStart = Win32JobBrokerClientV2.prototype.start;
  const origShutdown = Win32JobBrokerClientV2.prototype.shutdown;
  const origEof = Win32JobBrokerClientV2.prototype.destroyStdinForEof;
  let brokerStartCalls = 0;
  Win32JobBrokerClientV2.prototype.start = function sentinelStart() {
    brokerStartCalls++;
    throw new Error('SENTINEL_BROKER_START_REACHED');
  };
  Win32JobBrokerClientV2.prototype.shutdown = async function sentinelShutdown() {
    return { ok: false, inBudgetVerified: false, reason: 'SENTINEL_STUB' };
  };
  Win32JobBrokerClientV2.prototype.destroyStdinForEof = function sentinelEof() {};
  try {
    return await fn(() => brokerStartCalls);
  } finally {
    Win32JobBrokerClientV2.prototype.start = origStart;
    Win32JobBrokerClientV2.prototype.shutdown = origShutdown;
    Win32JobBrokerClientV2.prototype.destroyStdinForEof = origEof;
  }
}

function writeTempPackage(mutator) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-pkg-bind-'));
  const pkgCopy = JSON.parse(fs.readFileSync(p(PACKAGE_REL), 'utf8'));
  mutator(pkgCopy);
  const rel = path.relative(root, path.join(tmpDir, 'tampered-pkg.json'));
  const abs = path.join(tmpDir, 'tampered-pkg.json');
  fs.writeFileSync(abs, `${JSON.stringify(pkgCopy, null, 2)}\n`, 'utf8');
  return { tmpDir, abs, rel, sha256: shaFile(abs), pkg: pkgCopy };
}

test('positive-path sentinel: exact approved package/inventory/runId reaches broker.start on preflight and campaign without OS spawn', async () => {
  const receipt = makeActivatedInMemoryReceipt();
  const binding = verifyApprovedTimingPackageForHarnessV4({
    receipt,
    containmentReceipt,
    runId: receipt.approvedRunId,
    requireRunId: true,
  });
  assert.equal(binding.sourceCount, TIMING_SOURCE_ALLOWLIST_V4.length);
  assert.equal(binding.approvedRunId, receipt.approvedRunId);

  await withBrokerStartSentinel(async (getCalls) => {
    await assert.rejects(
      physicalPreflightV4(receipt, { containmentReceipt }),
      /SENTINEL_BROKER_START_REACHED/,
    );
    assert.equal(getCalls(), 1, 'preflight must reach broker.start only after passing full package binding');

    await assert.rejects(
      runTimingCampaignV4({ runId: receipt.approvedRunId, receipt, containmentReceipt }),
      /SENTINEL_BROKER_START_REACHED/,
    );
    assert.equal(getCalls(), 2, 'campaign must reach broker.start only after passing full package binding');
  });
});

test('Codex counterexample rejected before broker.start: wrong package/inventory hashes and unapproved runId', async () => {
  const badReceipt = makeActivatedInMemoryReceipt({
    packageSha256: '0'.repeat(64),
    finalSourceInventorySha256: '0'.repeat(64),
    approvedRunId: 'timing-r1-20261201-screen1',
  });
  await withBrokerStartSentinel(async (getCalls) => {
    await assert.rejects(
      runTimingCampaignV4({ runId: 'timing-r1-unapproved-run', receipt: badReceipt, containmentReceipt }),
      /APPROVED_PACKAGE_SHA_MISMATCH/,
    );
    await assert.rejects(
      physicalPreflightV4(badReceipt, { containmentReceipt }),
      /APPROVED_PACKAGE_SHA_MISMATCH/,
    );
    assert.equal(getCalls(), 0, 'broker.start must never be called on mismatched package');
  });
});

test('missing, traversal, or mismatched receipt binding fields fail closed before broker.start', async () => {
  const variants = [
    [{ packageFile: undefined }, /APPROVED_PACKAGE_FILE/],
    [{ packageFile: '../outside.json' }, /APPROVED_PACKAGE_FILE/],
    [{ packageFile: 'docs/audit/nonexistent-timing-package.json' }, /APPROVED_PACKAGE_MISSING/],
    [{ packageSha256: 'not-a-sha' }, /APPROVED_PACKAGE_SHA_SCHEMA/],
    [{ finalSourceInventorySha256: 'f'.repeat(64) }, /APPROVED_RECEIPT_INVENTORY_MISMATCH/],
    [{ approvedRunId: 'bad-run-id' }, /APPROVED_RUN_ID_SCHEMA/],
    [{ containmentProposalSha256: 'a'.repeat(64) }, /APPROVED_CONTAINMENT_SHA_MISMATCH/],
  ];
  await withBrokerStartSentinel(async (getCalls) => {
    for (const [override, pattern] of variants) {
      const receipt = makeActivatedInMemoryReceipt(override);
      await assert.rejects(
        runTimingCampaignV4({ runId: 'timing-r1-20261201-screen1', receipt, containmentReceipt }),
        pattern,
      );
      await assert.rejects(physicalPreflightV4(receipt, { containmentReceipt }), pattern);
    }
    assert.equal(getCalls(), 0, 'zero broker.start calls across all invalid receipt binding variants');
  });
});

test('wrong requested runId fails closed before broker.start even when package/inventory hashes match', async () => {
  const receipt = makeActivatedInMemoryReceipt();
  await withBrokerStartSentinel(async (getCalls) => {
    await assert.rejects(
      runTimingCampaignV4({ runId: 'timing-r1-unapproved-run', receipt, containmentReceipt }),
      /APPROVED_RUN_ID_MISMATCH/,
    );
    await assert.rejects(
      physicalPreflightV4(receipt, { containmentReceipt, runId: 'timing-r1-unapproved-run' }),
      /APPROVED_RUN_ID_MISMATCH/,
    );
    assert.equal(getCalls(), 0);
  });
});

test('single-file source drift between approved package and live disk fails closed before broker.start', () => {
  const receipt = makeActivatedInMemoryReceipt();
  const driftedSources = (r) => {
    const map = timingSourcesV4(r);
    map['calibration/region-lab/lib/timing-r1-integration-v4.mjs'] = '1'.repeat(64);
    return map;
  };
  assert.throws(
    () =>
      verifyApprovedTimingPackageV4({
        receipt,
        containmentReceipt,
        allowlist: TIMING_SOURCE_ALLOWLIST_V4,
        sources: driftedSources,
        runId: receipt.approvedRunId,
        requireRunId: true,
      }),
    /APPROVED_SOURCE_PIN_MISMATCH/,
  );
});

test('tampered package broker binary, plan hash, or relaxed limits fail closed even when receipt matches tampered package SHA', () => {
  const cases = [
    [
      (pkg) => {
        pkg.frozenBrokerAndRuntimeProvenance.brokerBinary.sha256 = 'e'.repeat(64);
      },
      /APPROVED_BROKER_BINARY_MISMATCH/,
    ],
    [
      (pkg) => {
        pkg.unchangedSchedule.plans[0].planSha256 = 'd'.repeat(64);
      },
      /APPROVED_PLAN_MISMATCH/,
    ],
    [
      (pkg) => {
        pkg.unchangedLimits.maxSendLatenessP99Ms = 6;
      },
      /APPROVED_LIMITS_MISMATCH/,
    ],
    [
      (pkg) => {
        pkg.proposedRunId = 'timing-r1-other-run';
      },
      /APPROVED_PACKAGE_RUN_ID_MISMATCH/,
    ],
  ];
  for (const [mutator, pattern] of cases) {
    const tmp = writeTempPackage(mutator);
    const localPkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-pkg-root-'));
    try {
      const subRel = 'tampered-package.json';
      fs.copyFileSync(tmp.abs, path.join(localPkgDir, subRel));
      // Mirror containment receipt inside localPkgDir so only the intended check trips
      const crRel = 'calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json';
      fs.mkdirSync(path.dirname(path.join(localPkgDir, crRel)), { recursive: true });
      fs.copyFileSync(p(crRel), path.join(localPkgDir, crRel));
      const receipt = makeActivatedInMemoryReceipt({
        packageFile: subRel,
        packageSha256: tmp.sha256,
      });
      assert.throws(
        () =>
          verifyApprovedTimingPackageV4({
            receipt,
            containmentReceipt,
            allowlist: TIMING_SOURCE_ALLOWLIST_V4,
            sources: () => timingSourcesV4(root),
            runId: receipt.approvedRunId,
            requireRunId: true,
            root: localPkgDir,
            outputRoot: path.join(localPkgDir, 'runs'),
          }),
        pattern,
      );
    } finally {
      fs.rmSync(tmp.tmpDir, { recursive: true, force: true });
      fs.rmSync(localPkgDir, { recursive: true, force: true });
    }
  }
});

test('conflicting readable ledger, corrupt ledger, and conflicting run directory fail closed before broker.start', async () => {
  const receipt = makeActivatedInMemoryReceipt();
  const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-ledger-conflict-'));
  try {
    // 1) Existing readable ledger
    const out1 = path.join(baseTmp, 'out1');
    fs.mkdirSync(out1, { recursive: true });
    fs.writeFileSync(path.join(out1, LEDGER_FILENAME), JSON.stringify({ runId: 'timing-r1-old' }), 'utf8');

    // 2) Corrupt/unreadable ledger
    const out2 = path.join(baseTmp, 'out2');
    fs.mkdirSync(out2, { recursive: true });
    fs.writeFileSync(path.join(out2, LEDGER_FILENAME), '{not-valid-json', 'utf8');

    // 3) Conflicting run directory without ledger
    const out3 = path.join(baseTmp, 'out3');
    fs.mkdirSync(path.join(out3, receipt.approvedRunId), { recursive: true });

    await withBrokerStartSentinel(async (getCalls) => {
      await assert.rejects(
        runTimingCampaignV4({ runId: receipt.approvedRunId, receipt, containmentReceipt, outputRoot: out1 }),
        /ATTEMPT_ALREADY_CONSUMED/,
      );
      await assert.rejects(
        physicalPreflightV4(receipt, { containmentReceipt, outputRoot: out1 }),
        /ATTEMPT_ALREADY_CONSUMED/,
      );
      await assert.rejects(
        runTimingCampaignV4({ runId: receipt.approvedRunId, receipt, containmentReceipt, outputRoot: out2 }),
        /ATTEMPT_ALREADY_CONSUMED/,
      );
      await assert.rejects(
        runTimingCampaignV4({ runId: receipt.approvedRunId, receipt, containmentReceipt, outputRoot: out3 }),
        /RUN_ALREADY_EXISTS/,
      );
      assert.equal(getCalls(), 0, 'zero broker.start calls when ledger or run directory conflicts');
    });
  } finally {
    fs.rmSync(baseTmp, { recursive: true, force: true });
  }
});

test('allowActiveRunLedger permits only this exact runId ledger during per-cell preflight and rejects foreign or corrupt ledgers', () => {
  const receipt = makeActivatedInMemoryReceipt();
  const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-active-ledger-'));
  try {
    const outSame = path.join(baseTmp, 'same');
    fs.mkdirSync(outSame, { recursive: true });
    fs.writeFileSync(path.join(outSame, LEDGER_FILENAME), JSON.stringify({ runId: receipt.approvedRunId }), 'utf8');
    const ok = verifyApprovedTimingPackageForHarnessV4({
      receipt,
      containmentReceipt,
      runId: receipt.approvedRunId,
      requireRunId: false,
      allowActiveRunLedger: true,
      outputRoot: outSame,
    });
    assert.equal(ok.approvedRunId, receipt.approvedRunId);

    const outOther = path.join(baseTmp, 'other');
    fs.mkdirSync(outOther, { recursive: true });
    fs.writeFileSync(path.join(outOther, LEDGER_FILENAME), JSON.stringify({ runId: 'timing-r1-different' }), 'utf8');
    assert.throws(
      () =>
        verifyApprovedTimingPackageForHarnessV4({
          receipt,
          containmentReceipt,
          runId: receipt.approvedRunId,
          requireRunId: false,
          allowActiveRunLedger: true,
          outputRoot: outOther,
        }),
      /ATTEMPT_LEDGER_CONFLICT/,
    );
  } finally {
    fs.rmSync(baseTmp, { recursive: true, force: true });
  }
});
