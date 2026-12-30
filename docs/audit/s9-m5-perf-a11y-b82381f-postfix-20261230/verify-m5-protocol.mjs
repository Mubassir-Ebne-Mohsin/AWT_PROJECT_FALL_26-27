/**
 * Preregisters & verifies the INV-02 R3 (M5-G1 / automated M5-G2) protocol packet for post-fix candidate b82381f.
 * Preserves 100% of original M5 thresholds and safety gates. Source-only unless explicitly invoked via Run-M5PerfAndA11y.ps1 -Execute.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dir, '../../..');

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function sha256File(absPath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(absPath, 'r');
  try {
    const buf = Buffer.allocUnsafe(65536);
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

const pinnedRelativePaths = [
  'web/src/lib/region-lab/result-linkage.ts',
  'web/src/lib/region-lab/m5-perf-fixtures.ts',
  'web/src/lib/region-lab/frame-coalescer.ts',
  'web/src/lib/region-lab/run-comparison-helpers.ts',
  'web/src/components/region-lab/regional-canvas.tsx',
  'web/src/components/region-lab/region-topology-preview.tsx',
  'web/src/components/region-lab/properties-panel.tsx',
  'web/src/components/region-lab/region-lab.tsx',
  'web/src/components/shell/app-shell.tsx',
  'web/src/styles/region-lab.css',
  'web/next.config.ts',
  'web/tests/region-lab-m5-off02.test.cjs',
  'web/tests/region-lab-inspector-scroll.test.cjs',
  'web/tests/region-lab-run-compare-and-focus.test.cjs',
  'web/tests/browser/region-lab-m5-perf-a11y.spec.ts',
  'docs/audit/s9-m5-perf-a11y-b82381f-postfix-20261230/Run-M5PerfAndA11y.ps1',
  'docs/audit/s9-m5-perf-a11y-b82381f-postfix-20261230/verify-m5-protocol.mjs',
];

const baselinePins = [
  { path: 'calibration/region-lab/protocol.v6.proposed.json', sha256: '1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0' },
  { path: 'docs/audit/s9-m4-workload-v20-20261213/runtime-qualification.proposed.json', sha256: '50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb' },
  { path: 'docs/audit/s9-m4-controlled-acceptance-v23-20261213/acceptance-campaign.proposed.json', sha256: 'e024c10304ae257406913a2d326264072b6fc57b296702a1d41373b9425e3837' },
  { path: 'docs/audit/s9-m5-perf-a11y-prep-20261213/m5-perf-protocol.proposed.json', sha256: '21e8b1c65efe579a8e2e70ccbb62c96cd39a33b732fe8d3036761f5359f86267' },
  { path: 'docs/audit/s9-m5-perf-a11y-b82381f-20261230/m5-perf-protocol.proposed.json', sha256: 'c767d9bf64d3181e91d66e777013a205cccaf84f640b918fef8a2eafa7a81c6f' },
];

function verifyProtocolObject(proto) {
  assert.equal(proto.format, 'S9_M5_PERF_A11Y_PROTOCOL_V2');
  assert.equal(proto.protocolVersion, 'stage9-m5-perf-a11y-b82381f-postfix-v3');
  assert.equal(proto.invocationId, 'INV-02-R3');
  assert.equal(proto.runId, 's9-m5-perf-a11y-b82381f-postfix-run1');
  assert.equal(proto.candidateHead, 'b82381f74887ecc60695718ff40384135273ac40');
  assert.equal(proto.status, 'PREREGISTERED_REVIEW_ONLY_NOT_EXECUTED');
  assert.equal(proto.executionAuthorized, false);
  assert.equal(proto.automaticRetry, false);
  assert.equal(proto.serverMode, 'compiled-production-audit-build');
  assert.equal(proto.measuredOnTargetHardware, false);
  assert.equal(proto.sixtyFpsGuaranteed, false);
  assert.equal(proto.productionCalibrated, false);
  assert.equal(proto.hardware.ramGiB, 8);
  assert.equal(proto.hardware.minimumFreeRamMiB, 2048);
  assert.equal(proto.hardware.minimumLogicalCpus, 4);
  assert.equal(proto.hardware.acPowerRequired, true);
  assert.equal(proto.isolation.port, 3027);
  assert.deepEqual(proto.isolation.forbiddenOwnerPorts, [3000, 5001]);
  assert.equal(proto.isolation.nextJsHeapCapMiB, 768);
  assert.equal(proto.isolation.dockerAllowed, false);
  assert.equal(proto.isolation.playwrightWorkers, 1);
  assert.equal(proto.isolation.playwrightRetries, 0);
  assert.equal(proto.thresholds.representative.expectedNodes, 6);
  assert.equal(proto.thresholds.representative.expectedEdges, 3);
  assert.equal(proto.thresholds.representative.frameDeltaP50MaxMs, 20.0);
  assert.equal(proto.thresholds.representative.frameDeltaP95MaxMs, 33.4);
  assert.equal(proto.thresholds.representative.inputToPaintP95MaxMs, 40.0);
  assert.equal(proto.thresholds.maxSupported.expectedNodes, 36);
  assert.equal(proto.thresholds.maxSupported.expectedEdges, 120);
  assert.equal(proto.thresholds.maxSupported.frameDeltaP50MaxMs, 25.0);
  assert.equal(proto.thresholds.maxSupported.frameDeltaP95MaxMs, 50.0);
  assert.equal(proto.thresholds.maxSupported.inputToPaintP95MaxMs, 60.0);
  assert.equal(proto.thresholds.maxSupported.maxSimulationRequestsDuringGesture, 0);
  assert.equal(proto.thresholds.maxSupported.maxWorkspaceRerendersDuringDrag, 0);
  assert.equal(proto.thresholds.wcagContrastMinRatioAA, 4.5);
  assert.equal(proto.uiStatesRequired.length, 7);
  assert.equal(proto.a11yViewports.length, 6);

  assert.equal(proto.baselines.length, baselinePins.length);
  for (const b of baselinePins) {
    assert.equal(sha256File(path.join(repoRoot, b.path)), b.sha256, `Baseline hash drift: ${b.path}`);
  }
  assert.equal(proto.pins.length, pinnedRelativePaths.length);
  for (const pin of proto.pins) {
    const abs = path.join(repoRoot, pin.path);
    assert.equal(sha256File(abs), pin.sha256, `Source pin drift: ${pin.path}`);
  }
  return {
    verified: true,
    format: proto.format,
    pinsVerified: proto.pins.length,
    baselinesVerified: baselinePins.length,
    measuredOnTargetHardware: false,
    executionAuthorized: false,
  };
}

function verifyActiveReceipt(protocolFile, receiptFile) {
  const protoBytes = fs.readFileSync(protocolFile);
  const proto = JSON.parse(protoBytes.toString('utf8'));
  const protoSha = sha256Bytes(protoBytes);
  verifyProtocolObject(proto);

  const recBytes = fs.readFileSync(receiptFile);
  const rec = JSON.parse(recBytes.toString('utf8'));
  const recSha = sha256Bytes(recBytes);
  assert.equal(rec.status, 'ACTIVE', 'RECEIPT_NOT_ACTIVE');
  assert.equal(rec.invocationId, 'INV-02-R3');
  assert.equal(rec.protocolSha256, protoSha);
  assert.equal(rec.runId, proto.runId);
  assert.equal(rec.attemptsAuthorized, 1);
  assert.ok(typeof rec.ownerAuthorization === 'string' && rec.ownerAuthorization.length > 40);

  const pktDir = path.dirname(path.resolve(protocolFile));
  assert.equal(path.resolve(receiptFile), path.resolve(pktDir, 'approval.active.json'));
  assert.equal(fs.existsSync(path.join(pktDir, 'invocation-consumed.json')), false, 'ATTEMPT_ALREADY_CONSUMED');
  assert.equal(fs.existsSync(path.join(pktDir, proto.runId)), false, 'RUN_DIR_ALREADY_EXISTS');
  return { proto, protoSha, recSha };
}

const args = process.argv.slice(2);
if (args[0] === '--verify-only' && args[1]) {
  const bytes = fs.readFileSync(args[1]);
  const proto = JSON.parse(bytes.toString('utf8'));
  const res = verifyProtocolObject(proto);
  console.log(JSON.stringify({ protocolSha256: sha256Bytes(bytes), ...res }));
} else if (args[0] === '--check-approval' && args[1] && args[2]) {
  const { protoSha } = verifyActiveReceipt(args[1], args[2]);
  console.log(JSON.stringify({ protocolSha256: protoSha, activeReceiptVerified: true, attemptConsumed: false }));
} else if (args[0] === '--consume' && args[1] && args[2]) {
  const { proto, protoSha, recSha } = verifyActiveReceipt(args[1], args[2]);
  const markerPath = path.join(path.dirname(path.resolve(args[1])), 'invocation-consumed.json');
  fs.writeFileSync(markerPath, JSON.stringify({
    protocolSha256: protoSha,
    receiptSha256: recSha,
    runId: proto.runId,
    consumed: true,
    consumedUtc: new Date().toISOString(),
  }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ attemptConsumed: true, runId: proto.runId }));
} else {
  const pins = pinnedRelativePaths.map((rel) => {
    const abs = path.join(repoRoot, rel);
    return { path: rel, bytes: fs.statSync(abs).size, sha256: sha256File(abs) };
  });

  const protocol = {
    format: 'S9_M5_PERF_A11Y_PROTOCOL_V2',
    protocolVersion: 'stage9-m5-perf-a11y-b82381f-postfix-v3',
    invocationId: 'INV-02-R3',
    runId: 's9-m5-perf-a11y-b82381f-postfix-run1',
    candidateHead: 'b82381f74887ecc60695718ff40384135273ac40',
    reasonForRequalification: 'Commit 436ff61 and post-MAN-01 workspace UI fixes modified regional-canvas.tsx, properties-panel.tsx, region-lab.tsx, app-shell.tsx, region-lab.css, and added run-comparison-helpers.ts after INV-02 run5.',
    status: 'PREREGISTERED_REVIEW_ONLY_NOT_EXECUTED',
    executionAuthorized: false,
    automaticRetry: false,
    serverMode: 'compiled-production-audit-build',
    gatesCovered: ['M5-G1', 'M5-G2 (automated only; MAN-01 remains human)'],
    measuredOnTargetHardware: false,
    sixtyFpsGuaranteed: false,
    productionCalibrated: false,
    hardware: {
      ramGiB: 8,
      minimumFreeRamMiB: 2048,
      minimumLogicalCpus: 4,
      acPowerRequired: true,
      viewport: { width: 1440, height: 900 },
    },
    isolation: {
      port: 3027,
      forbiddenOwnerPorts: [3000, 5001],
      nextJsHeapCapMiB: 768,
      dockerAllowed: false,
      playwrightWorkers: 1,
      playwrightRetries: 0,
    },
    thresholds: {
      representative: {
        fixtureId: 'm5-representative-v2',
        expectedNodes: 6,
        expectedEdges: 3,
        dragSteps: 48,
        panSteps: 48,
        frameDeltaP50MaxMs: 20.0,
        frameDeltaP95MaxMs: 33.4,
        inputToPaintP95MaxMs: 40.0,
        maxUndoActionsPerDrag: 1,
        maxSimulationRequestsDuringGesture: 0,
        maxWorkspaceRerendersDuringDrag: 0,
      },
      maxSupported: {
        fixtureId: 'm5-max-36n-120e-v2',
        expectedNodes: 36,
        expectedEdges: 120,
        dragSteps: 48,
        panSteps: 48,
        frameDeltaP50MaxMs: 25.0,
        frameDeltaP95MaxMs: 50.0,
        inputToPaintP95MaxMs: 60.0,
        maxUndoActionsPerDrag: 1,
        maxSimulationRequestsDuringGesture: 0,
        maxWorkspaceRerendersDuringDrag: 0,
      },
      wcagContrastMinRatioAA: 4.5,
    },
    a11yViewports: [
      { name: 'desktop-dark', width: 1440, height: 900, theme: 'dark' },
      { name: 'desktop-light', width: 1440, height: 900, theme: 'light' },
      { name: 'tablet-dark', width: 768, height: 1024, theme: 'dark' },
      { name: 'tablet-light', width: 768, height: 1024, theme: 'light' },
      { name: 'mobile-dark', width: 390, height: 844, theme: 'dark' },
      { name: 'mobile-light', width: 390, height: 844, theme: 'light' },
    ],
    uiStatesRequired: ['empty', 'loading', 'offline', 'forbidden', 'failed', 'cancelled', 'stale'],
    baselines: baselinePins,
    pins,
  };

  const outPath = path.join(dir, 'm5-perf-protocol.proposed.json');
  const bytes = Buffer.from(JSON.stringify(protocol, null, 2) + '\n', 'utf8');
  fs.writeFileSync(outPath, bytes, { flag: 'wx' });
  const protocolSha256 = sha256Bytes(bytes);

  const inactPath = path.join(dir, 'approval.inactive.json');
  const inactBytes = Buffer.from(JSON.stringify({
    status: 'INACTIVE',
    invocationId: 'INV-02-R3',
    protocolSha256,
    runId: protocol.runId,
    attemptsAuthorized: 0,
    ownerAuthorization: null,
  }, null, 2) + '\n', 'utf8');
  fs.writeFileSync(inactPath, inactBytes, { flag: 'wx' });
  const inactiveReceiptSha256 = sha256Bytes(inactBytes);

  const ver = verifyProtocolObject(protocol);

  const negCases = [
    ['lower RAM floor', (x) => { x.hardware.minimumFreeRamMiB = 1024; }],
    ['allow Docker', (x) => { x.isolation.dockerAllowed = true; }],
    ['enable Playwright retry', (x) => { x.isolation.playwrightRetries = 1; }],
    ['enable automaticRetry', (x) => { x.automaticRetry = true; }],
    ['weaken 36-node fixture', (x) => { x.thresholds.maxSupported.expectedNodes = 12; }],
    ['allow simulation during drag', (x) => { x.thresholds.maxSupported.maxSimulationRequestsDuringGesture = 1; }],
    ['allow workspace rerender during drag', (x) => { x.thresholds.maxSupported.maxWorkspaceRerendersDuringDrag = 5; }],
    ['claim premature measurement', (x) => { x.measuredOnTargetHardware = true; }],
    ['lower WCAG AA ratio', (x) => { x.thresholds.wcagContrastMinRatioAA = 3.0; }],
  ];
  for (const [label, mutate] of negCases) {
    const bad = structuredClone(protocol);
    mutate(bad);
    assert.throws(() => verifyProtocolObject(bad), `Protocol mutation escaped: ${label}`);
  }
  assert.throws(() => verifyActiveReceipt(outPath, inactPath), /RECEIPT_NOT_ACTIVE/);

  const summary = {
    scope: 'INV02_R3_M5_PROTOCOL_VERIFICATION',
    verifiedUtc: new Date().toISOString(),
    protocolSha256,
    inactiveReceiptSha256,
    runId: protocol.runId,
    ...ver,
    negativeMutationsRejected: negCases.length + 1,
  };
  fs.writeFileSync(path.join(dir, 'protocol-verification.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(summary, null, 2));
}
