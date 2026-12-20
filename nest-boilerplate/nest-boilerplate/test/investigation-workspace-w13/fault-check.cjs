'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const S = require('./common.cjs');

const output = path.join(S.audit, 'final');
fs.mkdirSync(output, { recursive: true });

const tests = [
  path.join(__dirname, 'runtime-integration.test.cjs'),
  path.join(__dirname, 'typed-launch.test.cjs'),
  path.join(__dirname, 'policy.test.cjs'),
  path.join(__dirname, 'inventory.test.cjs'),
  path.join(__dirname, 'adapter.test.cjs'),
  path.join(__dirname, 'w13-integration.test.cjs'),
  path.join(__dirname, '../investigation-webpack-bridge-v2/css-bridge-v2.test.cjs'),
  path.join(__dirname, '../investigation-webpack-bridge-v2/integration-v2.test.cjs'),
  path.join(__dirname, '../investigation-webpack-bridge-v1/policy.test.cjs'),
  path.join(__dirname, '../investigation-webpack-bridge-v1/runtime.test.cjs'),
];

const args = ['--max-old-space-size=192', '--test', ...tests];
const base = spawnSync(process.execPath, args, {
  windowsHide: true,
  encoding: 'utf8',
  timeout: 30000,
  maxBuffer: 2 * 1024 * 1024,
});
fs.writeFileSync(path.join(output, 'offline-tests.tap'), (base.stdout || '') + (base.stderr || ''));
if (base.status !== 0) {
  console.error('BASELINE_FAILED');
  console.error(base.stdout);
  console.error(base.stderr);
  process.exit(2);
}

const names = [
  'receipt',
  'redisOwner',
  'browserModel',
  'secretSnapshot',
  'nonzeroExit',
  'buildDocker',
  'buildBinding',
  'cleanupBinding',
  'manifestRetention',
  'controlBulk',
  'inventoryDigest',
  'inventoryTarget',
  'inventoryCount',
  'helperEvidence',
  'helperProjection',
  'authorityReceipt',
  'contextSource',
  'contextDeadline',
  'contextPath',
  'earlyLoad',
  'duplicateLoad',
  'nativeParent',
  'nativeEmpty',
  'workerArtifactCount',
  'bundlerMode',
  'workerMemoryFloor',
  'spawnHook',
  'spawnHeap',
  'spawnSourcePins',
  'v2Prepare',
  'snapshotNotPooled',
  'bindingNoV2',
  'validatorV1',
  'launcherLegacy',
  'poolNotBound',
  'deadlineAdjusted',
  'profileLegacyV1',
  'bindingNoCssV2',
  'buildFloorWeakened',
  'cssV2ErrorBreak',
  'unrequestedSigintAllowed',
  'sigtermAllowedAsSigint',
  'verifyForgetsShutdownEvent',
  'staticWorkerNoHeapReinject',
  'staticWorkerAnyForkMissingHeap',
];

const results = [];
for (const name of names) {
  const r = spawnSync(
    process.execPath,
    ['--max-old-space-size=192', '--require', path.join(__dirname, 'fault-preload.cjs'), '--test', ...tests],
    {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 30000,
      maxBuffer: 2 * 1024 * 1024,
      env: { ...S.safeEnvironment(), SF_IW13_FAULT: name },
    },
  );
  const text = (r.stdout || '') + (r.stderr || '');
  fs.writeFileSync(path.join(output, 'fault-' + name + '.tap'), text);
  results.push({
    name,
    detected: r.status === 1 && text.includes('FAULT_APPLIED:' + name) && text.includes('AssertionError'),
    status: r.status,
  });
}

fs.writeFileSync(
  path.join(output, 'fault-results-final.json'),
  JSON.stringify({ baselinePassed: true, total: results.length, detected: results.filter((r) => r.detected).length, results }, null, 2) + '\n',
);
console.log(JSON.stringify({ baselinePassed: true, total: results.length, detected: results.filter((r) => r.detected).length, undetected: results.filter((r) => !r.detected) }, null, 2));
if (results.some((r) => !r.detected)) process.exitCode = 2;
