/**
 * Deliberate syntax-valid source-fault detection suite for OFF-02 (10 faults).
 * Mutates ONLY disposable temporary copies under os.tmpdir(); repository bytes remain 100% unchanged!
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dir, '../../..');
const webRoot = path.join(repoRoot, 'web');

function sha256(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

const tracked = [
  'web/src/lib/region-lab/result-linkage.ts',
  'web/src/lib/region-lab/m5-perf-fixtures.ts',
  'web/src/components/region-lab/regional-canvas.tsx',
  'web/src/components/region-lab/properties-panel.tsx',
];

const beforeHashes = Object.fromEntries(tracked.map((rel) => [rel, sha256(path.join(repoRoot, rel))]));

const baseline = spawnSync(process.execPath, ['--require', './web/tests/register.cjs', '--test', 'web/tests/region-lab-m5-off02.test.cjs'], {
  cwd: repoRoot,
  encoding: 'utf8',
});
if (baseline.status !== 0) {
  console.error(baseline.stdout, baseline.stderr);
  throw new Error('OFF02_FAULT_BASELINE_FAILED');
}

const mutations = [
  {
    id: 'FAULT-01_LABEL_BOTTLENECK_AS_RECORDED',
    file: 'web/src/lib/region-lab/result-linkage.ts',
    find: '      provenance: "derived",\n    };',
    replace: '      provenance: "recorded" as any,\n    };',
  },
  {
    id: 'FAULT-02_SELECT_CLIENT_AS_BOTTLENECK',
    file: 'web/src/lib/region-lab/result-linkage.ts',
    find: '      node.type !== "client" &&',
    replace: '      true &&',
  },
  {
    id: 'FAULT-03_ALLOW_MUTATION_WHEN_OFFLINE',
    file: 'web/src/lib/region-lab/result-linkage.ts',
    find: '      symbol: "OFFLINE",\n      nonColorText: true,\n      blocksMutation: true,',
    replace: '      symbol: "OFFLINE",\n      nonColorText: true,\n      blocksMutation: false,',
  },
  {
    id: 'FAULT-04_SKIP_FORBIDDEN_403_STATE',
    file: 'web/src/lib/region-lab/result-linkage.ts',
    find: '  if (input.httpStatus === 403 || /\\b403\\b|forbidden|access denied|permission denied/i.test(msg)) {',
    replace: '  if (false && input.httpStatus === 403) {',
  },
  {
    id: 'FAULT-05_STRIP_VERDICT_FAIL_TEXT',
    file: 'web/src/lib/region-lab/result-linkage.ts',
    find: '      symbol: "FAIL",',
    replace: '      symbol: "",',
  },
  {
    id: 'FAULT-06_RELAX_HARDWARE_RAM_FLOOR',
    file: 'web/src/lib/region-lab/m5-perf-fixtures.ts',
    find: '    minimumFreeRamMiB: 2048,',
    replace: '    minimumFreeRamMiB: 1024,',
  },
  {
    id: 'FAULT-07_ALLOW_SIM_CALL_DURING_DRAG',
    file: 'web/src/lib/region-lab/m5-perf-fixtures.ts',
    find: '    maxSimulationRequestsDuringGesture: 0,\n    maxWorkspaceRerendersDuringDrag: 0,\n  }),\n  a11yViewports:',
    replace: '    maxSimulationRequestsDuringGesture: 1,\n    maxWorkspaceRerendersDuringDrag: 0,\n  }),\n  a11yViewports:',
  },
  {
    id: 'FAULT-08_SHRINK_MAX_FIXTURE_NODES',
    file: 'web/src/lib/region-lab/m5-perf-fixtures.ts',
    find: '    for (let i = 1; i <= 10; i++) {',
    replace: '    for (let i = 1; i <= 8; i++) {',
  },
  {
    id: 'FAULT-09_REMOVE_CANVAS_MEMO',
    file: 'web/src/components/region-lab/regional-canvas.tsx',
    find: 'export const RegionalCanvas = memo(RegionalCanvasInner);',
    replace: 'export const RegionalCanvas = RegionalCanvasInner;',
  },
  {
    id: 'FAULT-10_REMOVE_ARIA_LIVE_ANNOUNCER',
    file: 'web/src/components/region-lab/regional-canvas.tsx',
    find: 'aria-live="polite"',
    replace: 'data-aria-live="off"',
  },
];

// Use a disposable temp shadow loader via NODE_OPTIONS --require patch or temp file overlay
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-off02-faults-'));
const results = [];
try {
  for (const m of mutations) {
    const absTarget = path.join(repoRoot, m.file);
    const original = fs.readFileSync(absTarget, 'utf8');
    if (!original.includes(m.find)) throw new Error('MUTATION_TARGET_NOT_FOUND:' + m.id);
    const mutated = original.replaceAll(m.find, m.replace);
    const mutatedPath = path.join(tempRoot, `${m.id}-${path.basename(m.file)}`);
    fs.writeFileSync(mutatedPath, mutated, 'utf8');

    const hookPath = path.join(tempRoot, `${m.id}-hook.cjs`);
    const hookSrc = `
const fs = require('node:fs');
const path = require('node:path');
const target = path.resolve(${JSON.stringify(absTarget)}).toLowerCase();
const replacement = ${JSON.stringify(mutatedPath)};
const origRead = fs.readFileSync;
fs.readFileSync = function(p, ...rest) {
  try {
    if (typeof p === 'string' && path.resolve(p).toLowerCase() === target) {
      return origRead.call(this, replacement, ...rest);
    }
  } catch {}
  return origRead.call(this, p, ...rest);
};
`;
    fs.writeFileSync(hookPath, hookSrc, 'utf8');

    const run = spawnSync(
      process.execPath,
      ['--require', hookPath, '--require', './web/tests/register.cjs', '--test', 'web/tests/region-lab-m5-off02.test.cjs'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    const detected = run.status !== 0;
    results.push({ id: m.id, file: m.file, exitCode: run.status, detected });
    if (!detected) throw new Error('MUTATION_ESCAPED:' + m.id);
  }
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

const afterHashes = Object.fromEntries(tracked.map((rel) => [rel, sha256(path.join(repoRoot, rel))]));
if (JSON.stringify(beforeHashes) !== JSON.stringify(afterHashes)) {
  throw new Error('REPO_MODIFIED_DURING_FAULT_CHECK');
}

const out = {
  scope: 'OFF02_DELIBERATE_SOURCE_FAULT_DETECTION',
  baselinePassed: true,
  repoBytesUnchanged: true,
  totalFaults: results.length,
  detectedFaults: results.filter((r) => r.detected).length,
  allDetected: results.every((r) => r.detected),
  results,
};
fs.writeFileSync(path.join(dir, 'faults.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(out, null, 2));
