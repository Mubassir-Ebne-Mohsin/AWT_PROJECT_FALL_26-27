/** Offline unit + negative tests for additive TDH Schema V3 (real Windows Kernel-Process manifests & NT path aliases). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {encodeAcquisitionDto as enc, acquisitionHash as sha, compilePgCpu1AcquisitionPlan} from '../lib/pgcpu1-acquisition-plan-v1.mjs';
import {compileCoveragePolicyV2, COVERAGE_V2_SHA256} from '../lib/pgcpu1-coverage-policy-v2.mjs';
import {compileObserverCatalogV2, inspectObserverCatalogV2, compileTdhCatalogV3, normalizeNtDevicePathV3, decodeTdhFrameV4} from '../lib/pgcpu1-tdh-schema-v3.mjs';

const ROOT = process.cwd();
const REAL_MANIFEST_PATH = path.join(ROOT, 'docs/audit/region-lab-calibration-2026-11-28/pgcpu1-exposure-20261204/native-qual-diag-20261206/phase-c-tdh-manifest-real.json');

function u32Hex(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return [b.toString('hex')]; }
function u64Hex(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return [b.toString('hex')]; }
function utf16Hex(s) { return [Buffer.from(s + '\0', 'utf16le').toString('hex')]; }
function hexChunks(buf) { const out = []; for (let i = 0; i < buf.length; i += 1024) out.push(buf.subarray(i, i + 1024).toString('hex')); return out; }

function makeTestCatalogAndPolicy() {
 const metaStart = Buffer.from('real-meta-start-v4', 'utf8');
 const metaExit = Buffer.from('real-meta-exit-v2', 'utf8');
 const metaLoad = Buffer.from('real-meta-load-v0', 'utf8');
 const metaUnload = Buffer.from('real-meta-unload-v0', 'utf8');
 const buildSha256 = 'bccaa7b62eda69e2d2d6e54c2d10ccc760d94429a3f82ac949f0b55da5cc1dca';
 const provider = '22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716';
 const catalogObj = {
  format: 'pgcpu1-tdh-catalog-v3',
  buildSha256,
  pointerBytes: 8,
  clockType: 'QPC',
  volumeAliases: [
   {prefix: '\\Device\\HarddiskVolume3', replacement: 'C:'},
   {prefix: '\\SystemRoot', replacement: 'C:\\Windows'}
  ],
  ignoredEvents: [
   {provider, eventId: 15, version: 0, opcode: 0, reason: 'kernel-process-rundown-v0'},
   {provider, eventId: 15, version: 1, opcode: 0, reason: 'kernel-process-rundown-v1'},
   {provider, eventId: 15, version: 2, opcode: 0, reason: 'kernel-process-rundown-v2'},
   {provider, eventId: 27, version: 0, opcode: 0, reason: 'kernel-process-freeze-v0'}
  ],
  entries: [
   {
    provider, eventId: 1, version: 4, opcode: 1, kind: 'start',
    metadataSha256: sha(metaStart), metadataBytes: metaStart.length,
    parentBinding: 'lifetime-interval', epochBinding: 'event-birth', commandLinePresent: false,
    properties: [
     {field: 'pid', name: 'ProcessID', type: 'uint32'},
     {field: 'creationFileTime', name: 'CreateTime', type: 'uint64'},
     {field: 'parentPid', name: 'ParentProcessID', type: 'uint32'},
     {field: 'imagePath', name: 'ImageName', type: 'unicode'}
    ]
   },
   {
    provider, eventId: 2, version: 2, opcode: 2, kind: 'exit',
    metadataSha256: sha(metaExit), metadataBytes: metaExit.length,
    parentBinding: 'not-applicable', epochBinding: 'event-birth', commandLinePresent: false,
    properties: [
     {field: 'pid', name: 'ProcessID', type: 'uint32'},
     {field: 'creationFileTime', name: 'CreateTime', type: 'uint64'}
    ]
   },
   {
    provider, eventId: 5, version: 0, opcode: 0, kind: 'module',
    metadataSha256: sha(metaLoad), metadataBytes: metaLoad.length,
    parentBinding: 'not-applicable', epochBinding: 'active-pid-interval', commandLinePresent: false,
    properties: [
     {field: 'pid', name: 'ProcessID', type: 'uint32'},
     {field: 'imagePath', name: 'ImageName', type: 'unicode'}
    ]
   },
   {
    provider, eventId: 6, version: 0, opcode: 0, kind: 'unload',
    metadataSha256: sha(metaUnload), metadataBytes: metaUnload.length,
    parentBinding: 'not-applicable', epochBinding: 'active-pid-interval', commandLinePresent: false,
    properties: [
     {field: 'pid', name: 'ProcessID', type: 'uint32'},
     {field: 'imagePath', name: 'ImageName', type: 'unicode'}
    ]
   }
  ]
 };
 const catalogBytes = enc(catalogObj);
 const catalogSha256 = sha(catalogBytes);

 const proposalBytes = fs.readFileSync(path.join(ROOT, 'calibration/region-lab/pgcpu1-acquisition.v1.proposed.json'));
 const revisionBytes = fs.readFileSync(path.join(ROOT, 'calibration/region-lab/pgcpu1-preparation-coverage.v2.proposed.json'));
 const context = {runId: 'tdh-v3-test', cellId: 'cell-1', generation: 'gen-1', scopeToken: 'a'.repeat(32), sessionId: '11111111-2222-3333-4444-555555555555'};
 const dummyId = {pid: 500, creationFileTime: '134000000000000000', nonce: '1'.repeat(64), handleLeaseId: 'lease-1', containerId: 'job-1', imageSha256: '2'.repeat(64), imageFileId: 'vol:1'};
 const makeProf = (id, p, max) => ({id, path: p, sha256: '3'.repeat(64), bytes: 4096, imageFileId: 'vol:2', argumentsSha256: '4'.repeat(64), dependenciesSha256: '5'.repeat(64), maxInstances: max});
 const plan = compilePgCpu1AcquisitionPlan({
  proposalBytes,
  planBytes: enc({
   format: 'pgcpu1-acquisition-plan-v1', context,
   packageSha256: '6'.repeat(64), schemaSha256: catalogSha256,
   ownedRoot: 'C:\\sf-test', broker: dummyId,
   postgresImage: {path: 'C:\\pg\\postgres.exe', sha256: '7'.repeat(64), bytes: 4096, imageFileId: 'vol:3'},
   cluster: {key: 'k1', dataDir: 'C:\\sf-test\\k1\\data', markerSha256: '8'.repeat(64)},
   profiles: [
    makeProf('initdb', 'C:\\pg\\initdb.exe', 1),
    makeProf('pgctl-start', 'C:\\pg\\pg_ctl.exe', 1),
    makeProf('createdb', 'C:\\pg\\createdb.exe', 1),
    makeProf('power-helper', 'C:\\pg\\power.exe', 1024),
    makeProf('emergency-stop', 'C:\\sf-test\\k1\\emerg-pg_ctl.exe', 1),
    makeProf('safety-control', 'C:\\pg\\pg_ctl.exe', 1024)
   ]
  })
 });
 const policy = compileCoveragePolicyV2({
  revisionBytes, basePlan: plan,
  policyBytes: enc({
   format: 'pgcpu1-preparation-policy-v2',
   basePlanSha256: plan.planSha256,
   revisionSha256: COVERAGE_V2_SHA256,
   trafficStartQpc: '900000',
   buildSha256,
   catalogSha256,
   preparationRules: []
  })
 });
 return {catalogObj, catalogBytes, catalogSha256, policy, metaStart, metaExit, metaLoad, metaUnload, provider};
}

test('TDH V3 compiles real Windows 26300.9974 manifest catalog cleanly', () => {
 const real = JSON.parse(fs.readFileSync(REAL_MANIFEST_PATH, 'utf8').replace(/^\uFEFF/, ''));
 const provider = real.provider;
 const entries = real.entries.map(e => {
  const kind = e.eventId === 1 ? 'start' : e.eventId === 2 ? 'exit' : e.eventId === 5 ? 'module' : 'unload';
  const properties = kind === 'start'
   ? [{field: 'pid', name: 'ProcessID', type: 'uint32'}, {field: 'creationFileTime', name: 'CreateTime', type: 'uint64'}, {field: 'parentPid', name: 'ParentProcessID', type: 'uint32'}, {field: 'imagePath', name: 'ImageName', type: 'unicode'}]
   : kind === 'exit'
    ? [{field: 'pid', name: 'ProcessID', type: 'uint32'}, {field: 'creationFileTime', name: 'CreateTime', type: 'uint64'}]
    : [{field: 'pid', name: 'ProcessID', type: 'uint32'}, {field: 'imagePath', name: 'ImageName', type: 'unicode'}];
  return {
   provider, eventId: e.eventId, version: e.version, opcode: e.opcode, kind,
   metadataSha256: e.metadataSha256, metadataBytes: e.metadataBytes,
   parentBinding: kind === 'start' ? 'lifetime-interval' : 'not-applicable',
   epochBinding: (kind === 'start' || kind === 'exit') ? 'event-birth' : 'active-pid-interval',
   commandLinePresent: false,
   properties
  };
 });
 const catBytes = enc({
  format: 'pgcpu1-tdh-catalog-v3',
  buildSha256: real.buildSha256,
  pointerBytes: 8,
  clockType: 'QPC',
  volumeAliases: [
   {prefix: '\\Device\\HarddiskVolume3', replacement: 'C:'},
   {prefix: '\\SystemRoot', replacement: 'C:\\Windows'}
  ],
  ignoredEvents: [
   {provider, eventId: 15, version: 0, opcode: 0, reason: 'kernel-process-rundown-v0'},
   {provider, eventId: 15, version: 1, opcode: 0, reason: 'kernel-process-rundown-v1'},
   {provider, eventId: 15, version: 2, opcode: 0, reason: 'kernel-process-rundown-v2'},
   {provider, eventId: 27, version: 0, opcode: 0, reason: 'kernel-process-freeze-v0'}
  ],
  entries
 });
 const token = compileObserverCatalogV2({catalogBytes: catBytes, catalogSha256: sha(catBytes)});
 const inspected = inspectObserverCatalogV2(token);
 assert.equal(inspected.catalog.entries.length, 10);
 assert.equal(inspected.catalog.ignoredEvents.length, 4);
});

test('normalizeNtDevicePathV3 normalizes pinned aliases and refuses unknown NT devices', () => {
 const aliases = [
  {prefix: '\\Device\\HarddiskVolume3', replacement: 'C:'},
  {prefix: '\\SystemRoot', replacement: 'C:\\Windows'}
 ];
 assert.equal(normalizeNtDevicePathV3('\\Device\\HarddiskVolume3\\Program Files\\PostgreSQL\\17\\bin\\postgres.exe', aliases), 'C:\\Program Files\\PostgreSQL\\17\\bin\\postgres.exe');
 assert.equal(normalizeNtDevicePathV3('\\SystemRoot\\System32\\ntdll.dll', aliases), 'C:\\Windows\\System32\\ntdll.dll');
 assert.equal(normalizeNtDevicePathV3('C:\\Windows\\System32\\kernel32.dll', aliases), 'C:\\Windows\\System32\\kernel32.dll');
 assert.throws(() => normalizeNtDevicePathV3('\\Device\\HarddiskVolume9\\evil.dll', aliases), /V3_TDH_UNRESOLVED_NT_PATH/);
 assert.throws(() => normalizeNtDevicePathV3('\\??\\C:\\evil.dll', aliases), /V3_TDH_UNRESOLVED_NT_PATH/);
});

test('decodeTdhFrameV4 verifies first-frame metadata, cached dedup, active-pid-interval join, and rejects tampering', () => {
 const {catalogBytes, catalogSha256, policy, metaStart, metaLoad, provider} = makeTestCatalogAndPolicy();
 const catalog = compileTdhCatalogV3({policy, catalogBytes, catalogSha256});
 const cache = new Map();

 // 1. ProcessStart without CommandLine, with NT device path
 const fStart = {
  format: 'pgcpu1-tdh-unbound-frame-v4', catalogSha256, sequence: 1,
  header: {provider, eventId: 1, version: 4, opcode: 1, pointerBytes: 8, clockType: 'QPC', qpc: '1000', uncertaintyQpc: '0', osThreadId: 42},
  joinedCreationFileTime: '134000000000000001',
  metadataSha256: sha(metaStart), metadataBytes: metaStart.length, metadataHex: hexChunks(metaStart),
  propertiesHex: {ProcessID: u32Hex(101), CreateTime: u64Hex('134000000000000001'), ParentProcessID: u32Hex(500), ImageName: utf16Hex('\\Device\\HarddiskVolume3\\pg\\postgres.exe')}
 };
 const dStart = decodeTdhFrameV4({catalog, policy, frame: fStart, metadataCache: cache});
 assert.equal(dStart.kind, 'start');
 assert.equal(dStart.commandLinePresent, false);
 assert.equal(dStart.pid, 101);
 assert.equal(dStart.normalizedImagePath, 'C:\\pg\\postgres.exe');

 // 2. ImageLoad without CreateTime: uncached null metadataHex MUST fail closed
 const fLoadUncached = {
  format: 'pgcpu1-tdh-unbound-frame-v4', catalogSha256, sequence: 2,
  header: {provider, eventId: 5, version: 0, opcode: 0, pointerBytes: 8, clockType: 'QPC', qpc: '1010', uncertaintyQpc: '0', osThreadId: 42},
  joinedCreationFileTime: '134000000000000001',
  metadataSha256: sha(metaLoad), metadataBytes: metaLoad.length, metadataHex: null,
  propertiesHex: {ProcessID: u32Hex(101), ImageName: utf16Hex('\\SystemRoot\\System32\\ntdll.dll')}
 };
 assert.throws(() => decodeTdhFrameV4({catalog, policy, frame: fLoadUncached, metadataCache: cache}), /V3_TDH_METADATA_UNCACHED/);

 // 3. ImageLoad with full metadataHex on first occurrence passes & populates cache
 const fLoad1 = {...fLoadUncached, metadataHex: hexChunks(metaLoad)};
 const dLoad1 = decodeTdhFrameV4({catalog, policy, frame: fLoad1, metadataCache: cache});
 assert.equal(dLoad1.kind, 'module');
 assert.equal(dLoad1.epochBinding, 'active-pid-interval');
 assert.equal(dLoad1.creationFileTime, '134000000000000001');
 assert.equal(dLoad1.normalizedImagePath, 'C:\\Windows\\System32\\ntdll.dll');

 // 4. Second ImageLoad with metadataHex: null passes using verified cache
 const fLoad2 = {
  ...fLoadUncached, sequence: 3,
  header: {...fLoadUncached.header, qpc: '1020'},
  propertiesHex: {ProcessID: u32Hex(101), ImageName: utf16Hex('\\Device\\HarddiskVolume3\\Windows\\System32\\kernel32.dll')}
 };
 const dLoad2 = decodeTdhFrameV4({catalog, policy, frame: fLoad2, metadataCache: cache});
 assert.equal(dLoad2.normalizedImagePath, 'C:\\Windows\\System32\\kernel32.dll');

 // 5. Tampered metadataSha256 or mismatched joinedCreationFileTime MUST fail closed
 assert.throws(() => decodeTdhFrameV4({catalog, policy, frame: {...fLoad2, metadataSha256: '0'.repeat(64)}, metadataCache: cache}), /V3_TDH_METADATA_REF/);
 assert.throws(() => decodeTdhFrameV4({catalog, policy, frame: {...fStart, joinedCreationFileTime: '134000000000000099'}, metadataCache: cache}), /V3_TDH_JOINED_BIRTH_MISMATCH/);

 // 6. Unlisted eventId MUST fail closed
 assert.throws(() => decodeTdhFrameV4({catalog, policy, frame: {...fLoad2, header: {...fLoad2.header, eventId: 99}}, metadataCache: cache}), /V3_TDH_UNKNOWN_SCHEMA/);
});
