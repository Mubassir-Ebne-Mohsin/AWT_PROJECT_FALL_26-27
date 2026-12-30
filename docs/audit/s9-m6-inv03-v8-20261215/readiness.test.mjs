import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {verifyProtocolObject} from './verify-m6-protocol.mjs';
const dir=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(dir,'../../..'),p=JSON.parse(fs.readFileSync(path.join(dir,'m6-containment-protocol.proposed.json')));
test('complete qualified inactive V8 INV-03 source, frozen native binary, qualification and baseline inventory verifies without live work',()=>{const v=verifyProtocolObject(p);assert.equal(v.verified,true);assert.equal(v.nativeFrozen,true);assert.equal(v.nativeQualified,true);assert.equal(v.executionAuthorized,false);assert.equal(v.baselines,4);assert.ok(v.pins>470);});
for(const [name,change]of [
  ['native unfrozen',p=>p.nativeHostTree.frozen=false],
  ['native unqualified',p=>p.nativeHostTree.qualified=false],
  ['native binary hash tampered',p=>p.nativeHostTree.binarySha256='0'.repeat(64)],
  ['native qualification hash tampered',p=>p.nativeHostTree.qualificationSha256='0'.repeat(64)],
  ['native source hash tampered',p=>p.nativeHostTree.sourceSha256='0'.repeat(64)],
  ['cleanup budget',p=>p.rules.cleanupBudgetSeconds++],
  ['memory',p=>p.rules.memoryMaxBytes++],
  ['swap',p=>p.rules.swapMaxBytes=1],
  ['pids',p=>p.rules.pidsMax++],
  ['wall',p=>p.rules.wallMs++],
  ['RAM',p=>p.rules.availableMiB=1024],
  ['retry',p=>p.rules.automaticRetry=true],
  ['parent exit omitted',p=>p.rules.parentExitProofRequired=false],
  ['fake Redis',p=>p.rules.realRedisRevocation=false],
  ['fake DB outage',p=>p.rules.realOwnedDatabaseRestart=false],
  ['scope',p=>p.executionAuthorized=true],
  ['owner port',p=>p.rules.ports[0]=5001],
  ['source omitted',p=>p.pins.pop()],
  ['source hash',p=>p.pins[0].sha256='0'.repeat(64)],
  ['tool omitted',p=>p.toolPins.pop()],
  ['image changed',p=>p.images.node='node:latest']
])test('reject unsafe protocol mutation: '+name,()=>{const c=structuredClone(p);change(c);assert.throws(()=>verifyProtocolObject(c));});
test('no active receipt, attempt or run created during V8 preparation',()=>{for(const file of [p.receiptPath,p.attemptPath,path.join(dir,p.runId)])assert.equal(fs.existsSync(file),false);const r=JSON.parse(fs.readFileSync(path.join(dir,'approval.inactive.json')));assert.equal(r.status,'INACTIVE');assert.equal(r.attemptsAuthorized,0);assert.equal(r.ownerAuthorization,null);});
test('launcher enforces pre-consumption Docker Desktop Linux pipe guard, V5-F1..F3 fixes, rooted LoadFile resolution, deadlines, immutable receipt and review-only boundary',()=>{
  const s=fs.readFileSync(path.join(dir,'Run-M6BackendAndContainment.ps1'),'utf8');
  assert.ok(s.indexOf('if(-not $Execute)')<s.indexOf('Get-CimInstance'));
  const pipeIdx=s.indexOf('dockerDesktopLinuxEngine');
  assert.ok(pipeIdx>s.indexOf('if(-not $Execute)')&&pipeIdx<s.indexOf('--consume'),'Docker Linux pipe check must execute strictly after review-only gate and before attempt consumption');
  assert.ok(s.includes('--consume'));
  assert.ok(s.includes('Container ownership mismatch'));
  assert.ok(s.includes('$state.State.Pid -ne 0'));
  assert.ok(s.includes('db-outage-observed.json'));
  assert.ok(s.includes('HostTrees.ps1'));
  assert.ok(s.includes('Join-OwnedProcess'));
  assert.ok(s.includes('Wait-OwnedPostgresReady'));
  assert.ok(s.includes('Wait-OutageObserved'));
  assert.ok(s.includes('Assert-WorkloadBudget'));
  assert.ok(!s.includes('.WaitForExit(240000)'));
  assert.ok(!s.includes('catch{Start-Sleep -Seconds 1}'));
  const ht=fs.readFileSync(path.join(dir,'HostTrees.ps1'),'utf8');
  assert.ok(ht.includes('IsPathRooted($native.binaryPath)'));
  assert.ok(ht.includes('LoadFile($binPath)'));
  const native=fs.readFileSync(path.join(dir,'OwnedHostTree.cs'),'utf8');
  assert.ok(native.includes('0x08000000'));
  assert.ok(native.includes('Attribute(attrs,0x2000D'));
  assert.ok(native.includes('LimitFlags=0x2000'));
  assert.ok(native.includes('disposed||resumed||timedOut||Stopwatch.GetTimestamp()>=cutoff'));
  assert.ok(native.includes('!ValidRooted(output)'));
  assert.ok(native.includes('bytes.ToInt64()<=0'));
  assert.ok(s.includes('Start-FailureCleanup'));
  assert.ok(s.includes('unresolvedCreateIntents'));
  assert.ok(s.includes('[System.IO.FileMode]::CreateNew'));
  assert.equal(s.includes('Remove-Item'),false);
  assert.equal(s.includes('-v "${apiDir}\\node_modules'),false);
  assert.equal(s.includes('--privileged'),false);
});
test('frozen native build manifest and 8/8 qualification evidence match pinned binary SHA-256',()=>{
  const bm=JSON.parse(fs.readFileSync(path.join(root,p.nativeHostTree.buildManifestPath),'utf8'));
  assert.equal(bm.buildExitCode,0);
  assert.equal(bm.binarySha256,p.nativeHostTree.binarySha256);
  const nq=JSON.parse(fs.readFileSync(path.join(root,p.nativeHostTree.qualificationPath),'utf8'));
  assert.equal(nq.allPassed,true);
  assert.equal(nq.casesPassed,8);
  assert.equal(nq.casesTotal,8);
  assert.equal(nq.binarySha256,p.nativeHostTree.binarySha256);
});
test('isolated compiler cannot delete or overwrite existing directories',()=>{const s=fs.readFileSync(path.join(dir,'compile-isolated-dist.mjs'),'utf8');assert.ok(s.includes('out!==expected&&out!==path.join'));assert.ok(s.includes('||fs.existsSync(out)'));assert.ok(s.includes('ISOLATED_COMPILE_PATH_OR_REUSE'));assert.equal(s.includes('rmSync'),false);assert.ok(s.includes("'region-compute.worker'"));assert.ok(s.includes("target:'node22'"));});
test('release compute has no Docker socket or delegated host cgroup privilege',()=>{const s=fs.readFileSync(path.join(root,'deploy/compose.yml'),'utf8'),worker=s.slice(s.indexOf('  region-worker:'),s.indexOf('  migrate:'));assert.ok(worker.includes("REGION_LAB_WORKER_ISOLATED: 'true'"));assert.ok(worker.includes('mem_limit: 256m'));assert.ok(worker.includes('pids_limit: 32'));assert.equal(worker.includes('docker.sock'),false);assert.equal(worker.includes('privileged:'),false);});
