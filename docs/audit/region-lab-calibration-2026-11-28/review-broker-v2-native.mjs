import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import cp from 'node:child_process';
import assert from 'node:assert/strict';
const repo=process.argv[2],output=process.argv[3];
const p=f=>path.join(repo,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(p(f),'utf8'));
const base='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/';
const auditFile=base+'win32-broker-v2-native-checks.json';
assert.equal(sha(fs.readFileSync(p(auditFile))),'f650c91951fc9f3e927fc7da1babeb2488d06004618d153a34d2a789f111cc97');
const audit=read(auditFile);
for(const [f,h] of Object.entries(audit.submittedHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const prov=read(base+'broker-v2-build-provenance.json');
assert.equal(sha(fs.readFileSync(prov.compiler.executable)),prov.compiler.sha256);
assert.equal(sha(fs.readFileSync(p(prov.source.file))),prov.source.sha256);
assert.equal(sha(fs.readFileSync(p(prov.frozenBinary.file))),prov.frozenBinary.sha256);
assert.equal(fs.statSync(p(prov.frozenBinary.file)).size,42496);
const prior=read('docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/win32-broker-native-checks.json');
for(const [f,h] of Object.entries(prior.submittedHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const pg='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
for(const [f,h] of Object.entries(read(pg+'registration.json').sources))assert.equal(sha(fs.readFileSync(p(f))),h,f);
for(const [f,h] of Object.entries(read(pg+'manifest.json')))assert.equal(sha(fs.readFileSync(p(pg+f))),h,f);
const synthetic=cp.spawnSync(process.execPath,['--test','--test-reporter=tap','calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs'],{cwd:repo,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:1024*1024});
assert.equal(synthetic.status,0,synthetic.stdout+synthetic.stderr);assert.match(synthetic.stdout,/# tests 18\r?\n/);assert.match(synthetic.stdout,/# pass 18\r?\n/);assert.match(synthetic.stdout,/# fail 0\r?\n/);
const testFile='calibration/region-lab/test/timing-r1-win32-broker-v2-native.test.mjs';
const testSource=fs.readFileSync(p(testFile),'utf8');
assert.ok(testSource.includes('cleanupDeadlineParentMs:performance.now()+120'));
assert.ok(testSource.includes('await sleep(140);'));
const adapter=fs.readFileSync(p('calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs'),'utf8');
assert.ok(adapter.indexOf('if(budget.cutoffExpired||this.protocolFault){')<adapter.indexOf("reply=await this.sendRequest({type:'shutdown'}"));
const receipt=read('calibration/region-lab/approval.timing-feasibility-r1.json');assert.equal(receipt.attemptsAuthorized,0);assert.equal(receipt.attemptConsumed,false);
const result={date:'2026-11-30',kind:'codex-frozen-broker-v2-native-checkpoint-review',
 submittedAuditSha256:sha(fs.readFileSync(p(auditFile))),submittedHashesVerified:Object.keys(audit.submittedHashes).length,
 binarySha256:prov.frozenBinary.sha256,binaryBytes:42496,compilerSourceBinaryAndReceiptProvenanceChecked:true,
 priorFrozenBrokerHashesVerified:Object.keys(prior.submittedHashes).length,frozenDiagnosticSourcesVerified:10,pgArtifactsVerified:22,
 independentSyntheticReplay:{tests:18,pass:18,fail:0,status:synthetic.status,output:synthetic.stdout,stderr:synthetic.stderr},
 nativeSuite:'8 passing tests and 7 faults submitted; not independently replayed because rerun cannot fill missing branch coverage',
 remainingCoverageGap:{testFile,testCase:'5B',cutoffOffsetMs:120,waitBeforeShutdownMs:140,adapterEarlyExpiryPathSkipsShutdownRpc:true,
  missing:'Native HandleShutdown entered with small positive remaining budget and multiple live jobs; distinguish from adapter-expired EOF cleanup'},
 decision:'focused_native_positive_remaining_budget_test_before_integration',
 reviewerCompiled:false,reviewerExecutedBroker:false,physicalCampaignExecuted:false,stage8Complete:false};
fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({submittedHashesVerified:result.submittedHashesVerified,syntheticPass:18,binarySha256:result.binarySha256,decision:result.decision}));
