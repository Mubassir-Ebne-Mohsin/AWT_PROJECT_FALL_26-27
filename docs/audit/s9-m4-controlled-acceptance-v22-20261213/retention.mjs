/** Complete 14-cell slow-I/O retention and monitoring-coverage audit for V22 (injected, NOT physical). */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {harnessAcceptanceV22} from '../../../calibration/region-lab/acceptance-v22/fixture.mjs';
import {validateAcceptanceMonitoringJournalV22} from '../../../calibration/region-lab/acceptance-v22/campaign.mjs';
import {validateAcceptanceHostCoverageV22} from '../../../calibration/region-lab/acceptance-v22/host-gate.mjs';
import {acceptanceLimitsV22} from '../../../calibration/region-lab/acceptance-v22/contract.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const h = await harnessAcceptanceV22({slowTerminalMs: 1500, slowCaseMs: 1500, slowReplay: true});
const r = await h.drive(h.run());
assert.equal(r.injectedSourceChecksPass, true, JSON.stringify(r.failures));
assert.equal(r.casesExecuted, 14);
assert.equal(r.controlledExtensionAccepted, false);
assert.equal(r.acceptance, false);
assert.equal(r.productionCalibrated, false);
validateAcceptanceHostCoverageV22(r.host, r.windows);
assert.equal(h.activeIntervals(), 0);
assert.equal(h.openHandles.size, 0);
assert.equal(h.clock.pending(), 0);

const names = [...h.files.keys()].map(x => path.basename(x));
const writes = names.map(name => ({name, bytes: h.bytes(name).length}));
const rawFiles = [...h.rawStore.entries()].map(([index, x]) => ({name: `cell-${index}-raw.json`, bytes: x.bytes, sha256: x.sha256}));
const journal = JSON.parse(h.bytes('monitoring.json'));
validateAcceptanceMonitoringJournalV22({
  journal,
  registration: JSON.parse(h.bytes('registration.json')),
  host: r.host,
  cells: Array.from({length: 14}, (_, i) => JSON.parse(h.bytes(`cell-${i}.json`)).result),
  readBytes: h.bytes,
  expectedScope: 'INJECTED_TEST_NOT_PHYSICAL',
});

const parentBytes = writes.reduce((n, x) => n + x.bytes, 0);
const childRawBytes = rawFiles.reduce((n, x) => n + x.bytes, 0);
const totalBytes = parentBytes + childRawBytes;
const maximumFileBytes = Math.max(...writes.map(x => x.bytes), ...rawFiles.map(x => x.bytes));

const result = {
  scope: 'V22_INJECTED_RETENTION_NOT_PHYSICAL',
  cells: 14,
  sourceChecksPass: true,
  controlledExtensionAccepted: false,
  acceptance: false,
  productionCalibrated: false,
  slowTerminalMs: 1500,
  slowCaseMs: 1500,
  virtualElapsedMs: h.clock.now(),
  parentFileCount: writes.length,
  rawFileCount: rawFiles.length,
  fileCount: writes.length + rawFiles.length,
  parentBytes,
  childRawBytes,
  totalBytes,
  maximumFileBytes,
  journalBytes: h.bytes('monitoring.json').length,
  replayCount: journal.replays.length,
  hostResourceRows: r.host.resources.length,
  hostPowerRows: r.host.power.length,
  maximumResourceGapMs: Math.max(...r.host.resources.slice(1).map((x, i) => x.observedParentMs - r.host.resources[i].observedParentMs)),
  maximumPowerGapMs: Math.max(...r.host.power.slice(1).map((x, i) => x.endParentMs - r.host.power[i].endParentMs)),
  writes,
  rawFiles,
  actualWholeJobPeakKnown: false,
  parentRssBoundProven: false,
  physicalRun: false,
};

assert.ok(result.totalBytes < acceptanceLimitsV22.maxCampaignBytes);
assert.ok(result.maximumFileBytes < acceptanceLimitsV22.maxRawFileBytes);
assert.ok(result.fileCount < acceptanceLimitsV22.maxCampaignFiles);

fs.writeFileSync(path.join(dir, 'retention.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({...result, writes: undefined, rawFiles: undefined}));
