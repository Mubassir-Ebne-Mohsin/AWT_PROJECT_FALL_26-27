/**
 * Preregisters & verifies the OFF-02 / INV-02 M5 performance & accessibility protocol packet.
 * Source-only; zero Next.js/Chrome launches, zero host sampling, zero live timing claims.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dir, '../../..');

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
  'web/src/components/region-lab/regional-canvas.tsx',
  'web/src/components/region-lab/properties-panel.tsx',
  'web/src/components/region-lab/region-lab.tsx',
  'web/src/styles/region-lab.css',
  'web/tests/region-lab-m5-off02.test.cjs',
  'web/tests/browser/region-lab-m5-perf-a11y.spec.ts',
  'docs/audit/s9-m5-perf-a11y-prep-20261213/Run-M5PerfAndA11y.ps1',
  'docs/audit/s9-m5-perf-a11y-prep-20261213/verify-m5-protocol.mjs',
  'docs/audit/s9-m5-perf-a11y-prep-20261213/faults-off02.mjs',
];

const baselinePins = [
  { path: 'calibration/region-lab/protocol.v6.proposed.json', sha256: '1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0' },
  { path: 'docs/audit/s9-m4-workload-v20-20261213/runtime-qualification.proposed.json', sha256: '50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb' },
  { path: 'docs/audit/s9-m4-controlled-acceptance-v23-20261213/acceptance-campaign.proposed.json', sha256: 'e024c10304ae257406913a2d326264072b6fc57b296702a1d41373b9425e3837' },
];

function verifyProtocolObject(proto) {
  assert.equal(proto.format, 'S9_M5_PERF_A11Y_PROTOCOL_V1');
  assert.equal(proto.status, 'PREREGISTERED_REVIEW_ONLY_NOT_EXECUTED');
  assert.equal(proto.measuredOnTargetHardware, false);
  assert.equal(proto.sixtyFpsGuaranteed, false);
  assert.equal(proto.productionCalibrated, false);
  assert.equal(proto.hardware.ramGiB, 8);
  assert.equal(proto.hardware.minimumFreeRamMiB, 2048);
  assert.equal(proto.hardware.minimumLogicalCpus, 4);
  assert.equal(proto.hardware.acPowerRequired, true);
  assert.equal(proto.isolation.port, 3027);
  assert.equal(proto.isolation.nextJsHeapCapMiB, 768);
  assert.equal(proto.isolation.dockerAllowed, false);
  assert.equal(proto.isolation.playwrightWorkers, 1);
  assert.equal(proto.isolation.playwrightRetries, 0);
  assert.equal(proto.thresholds.representative.expectedNodes, 6);
  assert.equal(proto.thresholds.representative.expectedEdges, 3);
  assert.equal(proto.thresholds.maxSupported.expectedNodes, 36);
  assert.equal(proto.thresholds.maxSupported.expectedEdges, 120);
  assert.equal(proto.thresholds.maxSupported.maxSimulationRequestsDuringGesture, 0);
  assert.equal(proto.thresholds.maxSupported.maxWorkspaceRerendersDuringDrag, 0);
  assert.equal(proto.thresholds.wcagContrastMinRatioAA, 4.5);
  assert.equal(proto.uiStatesRequired.length, 7);
  assert.equal(proto.a11yViewports.length, 6);

  for (const b of baselinePins) {
    assert.equal(sha256File(path.join(repoRoot, b.path)), b.sha256, `Baseline hash drift: ${b.path}`);
  }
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

const args = process.argv.slice(2);
if (args[0] === '--verify-only' && args[1]) {
  const bytes = fs.readFileSync(args[1], 'utf8');
  const proto = JSON.parse(bytes);
  const res = verifyProtocolObject(proto);
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  console.log(JSON.stringify({ protocolSha256: sha, ...res }));
} else {
  const pins = pinnedRelativePaths.map((rel) => {
    const abs = path.join(repoRoot, rel);
    return { path: rel, bytes: fs.statSync(abs).size, sha256: sha256File(abs) };
  });

  const protocol = {
    format: 'S9_M5_PERF_A11Y_PROTOCOL_V1',
    protocolVersion: 'stage9-m5-perf-a11y-v1',
    status: 'PREREGISTERED_REVIEW_ONLY_NOT_EXECUTED',
    invocationId: 'INV-02',
    gatesCovered: ['M5-G1', 'M5-G2'],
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
  const bytes = JSON.stringify(protocol, null, 2) + '\n';
  fs.writeFileSync(outPath, bytes, 'utf8');
  const protocolSha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const ver = verifyProtocolObject(protocol);

  // Negative mutation checks on protocol object
  const negCases = [
    ['lower RAM floor', (x) => { x.hardware.minimumFreeRamMiB = 1024; }],
    ['allow Docker in Phase A', (x) => { x.isolation.dockerAllowed = true; }],
    ['enable Playwright retry', (x) => { x.isolation.playwrightRetries = 1; }],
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

  const summary = {
    scope: 'OFF02_M5_PROTOCOL_VERIFICATION',
    verifiedUtc: new Date().toISOString(),
    protocolSha256,
    ...ver,
    negativeMutationsRejected: negCases.length,
  };
  fs.writeFileSync(path.join(dir, 'protocol-verification.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(summary, null, 2));
}
