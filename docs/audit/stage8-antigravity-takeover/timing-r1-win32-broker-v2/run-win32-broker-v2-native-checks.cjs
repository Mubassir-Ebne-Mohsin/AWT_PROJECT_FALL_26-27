"use strict";
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');

const repoRoot=path.resolve(__dirname,'../../../..');
const p=rel=>path.join(repoRoot,rel);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
const fsha=rel=>sha(fs.readFileSync(p(rel)));
const readJson=rel=>JSON.parse(fs.readFileSync(p(rel),'utf8'));

const outFile=p('docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-native-checks.json');
if(fs.existsSync(outFile)){
 throw new Error('EXCLUSIVE_AUDIT_EXISTS: '+outFile);
}

// 1. Verify V4 receipt + frozen V2 build provenance BEFORE running any test.
const provRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json';
const receiptRel='calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json';
const prov=readJson(provRel);
const receipt=readJson(receiptRel);
assert.equal(receipt.proposalSha256,'4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3');
assert.equal(receipt.brokerV2EngineeringApproved,true);
assert.equal(receipt.isolatedControlledNativeContainmentTestsApproved,true);
assert.equal(receipt.physicalTimingCampaignAuthorized,false);
assert.equal(receipt.attemptsAuthorized,0);
assert.equal(fsha(prov.source.file),prov.source.sha256,'V2 source hash mismatch before test');
assert.equal(fsha(prov.frozenBinary.file),prov.frozenBinary.sha256,'frozen V2 binary hash mismatch before test');

function runTapSuite(testRel,expectedCount){
 const res=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',testRel],{cwd:repoRoot,encoding:'utf8'});
 const combined=(res.stdout??'')+(res.stderr??'');
 assert.equal(res.status,0,`suite failed (${testRel}):\n${combined}`);
 const mTests=combined.match(/# tests (\d+)/);
 const mPass=combined.match(/# pass (\d+)/);
 const mFail=combined.match(/# fail (\d+)/);
 assert.equal(Number(mTests?.[1]),expectedCount,`expected ${expectedCount} tests in ${testRel}`);
 assert.equal(Number(mPass?.[1]),expectedCount,`expected ${expectedCount} passes in ${testRel}`);
 assert.equal(Number(mFail?.[1]),0,`expected 0 failures in ${testRel}`);
 return {file:testRel,exitCode:0,expectedTotal:expectedCount,tests:expectedCount,pass:expectedCount,fail:0};
}

// 2. Run 18/18 synthetic regression suite AND 8/8 isolated controlled native V2 containment suite!
const synthTest='calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs';
const nativeTest='calibration/region-lab/test/timing-r1-win32-broker-v2-native.test.mjs';
const synthSummary=runTapSuite(synthTest,18);
const nativeSummary=runTapSuite(nativeTest,8);

// 3. Deliberate in-memory assertion-based fault checks (7 faults covering binary/source/V4 auth + Findings 1-4 + shutdown fix).
const adapterRel='calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs';
const adapterAbs=p(adapterRel);
const adapterOrig=fs.readFileSync(adapterAbs,'utf8');
const adapterUrl='file:///'+adapterAbs.replace(/\\/g,'/').replace(/ /g,'%20');

const faultSpecs=[
 {
  name:'frozen V2 binary hash verification removed',
  testFile:nativeTest,
  pattern:'1. V4 provenance freeze',
  from:"ensure(actualBinarySha===expectedBinarySha,'FROZEN_BROKER_V2_BINARY_HASH_MISMATCH');",
  to:'/* fault: binary hash check removed */',
 },
 {
  name:'frozen V2 source hash verification removed',
  testFile:nativeTest,
  pattern:'1. V4 provenance freeze',
  from:"ensure(actualSourceSha===expectedSourceSha,'FROZEN_BROKER_V2_SOURCE_HASH_MISMATCH');",
  to:'/* fault: source hash check removed */',
 },
 {
  name:'V4 approval receipt proposalSha256 check removed',
  testFile:nativeTest,
  pattern:'1. V4 provenance freeze',
  from:'receipt.proposalSha256===WIN32_CONTAINMENT_V4_PROPOSAL_SHA&&',
  to:'typeof receipt.proposalSha256==="string"&&',
 },
 {
  name:'Finding 1 fault: suspended launch gate removed',
  testFile:synthTest,
  pattern:'4. Finding 1: non-suspended broker launch reply',
  from:"if(res.state!=='suspended'){",
  to:"if(false&&res.state!=='suspended'){",
 },
 {
  name:'Finding 2 fault: fabricate rolledBack:true on unverified rollback',
  testFile:synthTest,
  pattern:'7. Finding 2: negative/missing exit proof',
  from:'const verifiedRollback=Boolean(termOk&&!verifyError&&!postExpired&&isVerifiedExitProof(proof));',
  to:'const verifiedRollback=true;',
 },
 {
  name:'Shutdown early-return fault: fabricate inBudgetVerified:!this.protocolFault on already-exited broker',
  testFile:synthTest,
  pattern:'17. Shutdown early-return fail-closed',
  from:'if(this.exited){\n   if(this.verifiedShutdownEvidence!==null){',
  to:'if(this.exited){\n   return {ok:true,alreadyExited:true,exited:true,exitCode:this.exitCode,inBudgetVerified:!this.protocolFault};\n   if(this.verifiedShutdownEvidence!==null){',
 },
 {
  name:'Finding 4 fault: disable 4096-byte unterminated receive frame cap',
  testFile:synthTest,
  pattern:'14. Finding 4: 8192-byte unterminated stream',
  from:'if(projected>MAX_CONTROL_LINE_BYTES+1){',
  to:'if(false&&projected>MAX_CONTROL_LINE_BYTES+1){',
 },
];

const hookCode=`import fs from 'node:fs';
import {registerHooks} from 'node:module';
const target=process.env.SF_FAULT_URL;
const filePath=process.env.SF_FAULT_FILE;
const from=process.env.SF_FAULT_FROM;
const to=process.env.SF_FAULT_TO;
registerHooks({
 load(url,context,next){
  if(url===target){
   const src=fs.readFileSync(filePath,'utf8').replace(from,to);
   return {format:'module',shortCircuit:true,source:src};
  }
  return next(url,context);
 }
});`;
const hookImport='data:text/javascript;base64,'+Buffer.from(hookCode,'utf8').toString('base64');

const faultResults=[];
for(const f of faultSpecs){
 assert.ok(adapterOrig.includes(f.from),`missing fault anchor: ${f.name}`);
 const res=cp.spawnSync(process.execPath,[
  '--import',hookImport,
  '--test',`--test-name-pattern=${f.pattern}`,f.testFile,
 ],{
  cwd:repoRoot,
  encoding:'utf8',
  env:{
   ...process.env,
   SF_FAULT_URL:adapterUrl,
   SF_FAULT_FILE:adapterAbs,
   SF_FAULT_FROM:f.from,
   SF_FAULT_TO:f.to,
  },
 });
 const out=(res.stdout??'')+(res.stderr??'')+(res.error?String(res.error):'');
 const caught=res.status===1&&out.includes('AssertionError');
 assert.equal(caught,true,`fault not caught with AssertionError: ${f.name}\n${out}`);
 faultResults.push({name:f.name,testFile:f.testFile,pattern:f.pattern,status:res.status,caught,assertionError:true});
}

// 4. Syntax check and scoped ESLint on all V2 ESM files.
const esmFiles=[adapterRel,synthTest,nativeTest];
const {Linter}=require(p('nest-boilerplate/nest-boilerplate/node_modules/eslint'));
const linter=new Linter();
const lintGlobals=Object.fromEntries([
 'Buffer','process','URL','TextDecoder','setTimeout','clearTimeout','setImmediate','queueMicrotask','console',
].map(k=>[k,'readonly']));
const checks=esmFiles.map(file=>({
 file,
 syntaxStatus:cp.spawnSync(process.execPath,['--check',file],{cwd:repoRoot,encoding:'utf8'}).status,
 lint:linter.verify(fs.readFileSync(p(file),'utf8'),[{
  files:['**/*.mjs'],
  languageOptions:{ecmaVersion:'latest',sourceType:'module',globals:lintGlobals},
  rules:{'no-unused-vars':['error',{argsIgnorePattern:'^_',caughtErrors:'none'}],'no-undef':'error','no-unreachable':'error','no-dupe-keys':'error'},
 }],{filename:file}),
}));
assert.ok(checks.every(c=>c.syntaxStatus===0&&c.lint.length===0),JSON.stringify(checks,null,2));

// 5. Post-test frozen binary integrity & full byte-for-byte preservation verification.
assert.equal(fsha(prov.source.file),prov.source.sha256,'post-test V2 source drift');
assert.equal(fsha(prov.frozenBinary.file),prov.frozenBinary.sha256,'post-test frozen V2 binary drift');

const pgBase='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
const pgReg=readJson(pgBase+'registration.json');
const pgMan=readJson(pgBase+'manifest.json');
let frozenDiag=0;
for(const [file,h] of Object.entries(pgReg.sources)){assert.equal(fsha(file),h,'frozen source drift: '+file);frozenDiag++;}
let savedPg=0;
for(const [file,h] of Object.entries(pgMan)){assert.equal(fsha(pgBase+file),h,'saved artifact drift: '+file);savedPg++;}

const priorAudits=[
 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-correction-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-correction-v2-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-core-engineering-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-host-sampler-checks.json',
];
let priorCand=0;
for(const auditRel of priorAudits){
 const data=readJson(auditRel);
 for(const [file,h] of Object.entries(data.candidateHashes)){assert.equal(fsha(file),h,'prior candidate drift: '+file);priorCand++;}
}
const occV2=readJson('docs/audit/occupied-cpu-review-v2/verification-results.json');
for(const [file,h] of Object.entries(occV2.createdHashes)){assert.equal(fsha(file),h,'occupied-cpu-v2 drift: '+file);priorCand++;}

const checkAuditGroup=(rel,expectedAuditSha,mapKey='candidateHashes')=>{
 assert.equal(fsha(rel),expectedAuditSha,'audit drift: '+rel);
 const data=readJson(rel);
 let count=0;
 for(const [file,h] of Object.entries(data[mapKey])){assert.equal(fsha(file),h,'file drift: '+file);count++;}
 return count;
};
const v1Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/timing-r1-harness-checks.json','91decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa');
const v2Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/timing-r1-harness-v2-checks.json','bffb545e063d6c1ef48272bc4241e2e744ba468ab293de8d2960f7f86ecaff19');
const v3Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/timing-r1-harness-v3-checks.json','c97f482326be5f0694ca1643b699430e62962115af7be5140e2fa66987e528ab');
const propV2Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v2/containment-proposal-v2-checks.json','0adb8b53deae558a295ef9b64c2a26f82e443d84425c9020f9fca5b2f1c1c177','submittedHashes');
const propV3Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v3/containment-proposal-v3-checks.json','acc419c35a5dc4901793cd27793e76ee996e69c065f687c8928f66c72f65a66c','submittedHashes');

const v3BrokerAuditRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/win32-broker-native-checks.json';
assert.equal(fsha(v3BrokerAuditRel),'6d4e1eed0c576e2a882905a61e07bb4386264ef72d1d5011631964117c1e004d','V3 broker native audit drift');
const v3BrokerAudit=readJson(v3BrokerAuditRel);
const v3BrokerFiles={
 ...v3BrokerAudit.submittedHashes,
 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/broker-build-provenance-attempt1-failed-test5.json':'d42791b2c2efd26ee5635865007b770d80d550db8a3abe42e44e16bc00150f1c',
 [v3BrokerAuditRel]:'6d4e1eed0c576e2a882905a61e07bb4386264ef72d1d5011631964117c1e004d',
};
let v3BrokerCount=0;
for(const [file,h] of Object.entries(v3BrokerFiles)){assert.equal(fsha(file),h,'frozen V3 broker drift: '+file);v3BrokerCount++;}
assert.equal(v3BrokerCount,10);

const unchangedV4AndPriorAudits={
 'calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json':'4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3',
 'docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL-V4.md':'86f7269b3b3e15c8d52695cef6d432fcaee38b2a5997c30524b6e2365336f087',
 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs':'145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8',
 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-checks.json':'987f947d96e725b04c2e47e2cfbbd640862fe40781b336a103c78f8b6794a0ed',
 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-shutdown-fix-checks.json':'b782a51f0645a806a26ffcd4fd5fd902c6746330b36c13dfcd1e5eb3c6018bfd',
};
let unchangedV4Count=0;
for(const [file,h] of Object.entries(unchangedV4AndPriorAudits)){assert.equal(fsha(file),h,'unchanged V4/prior audit drift: '+file);unchangedV4Count++;}

const timingReceipt=readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(timingReceipt.measurementExecution,'deferred_pending_separate_authorization');
assert.equal(timingReceipt.attemptsAuthorized,0);
assert.equal(timingReceipt.attemptConsumed,false);

const buildScriptRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/build-win32-broker-v2.cjs';
const runnerRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/run-win32-broker-v2-native-checks.cjs';
const submittedHashes={
 [receiptRel]:fsha(receiptRel),
 [prov.source.file]:fsha(prov.source.file),
 [prov.frozenBinary.file]:fsha(prov.frozenBinary.file),
 [provRel]:fsha(provRel),
 [buildScriptRel]:fsha(buildScriptRel),
 [adapterRel]:fsha(adapterRel),
 [synthTest]:fsha(synthTest),
 [nativeTest]:fsha(nativeTest),
 [runnerRel]:fsha(runnerRel),
};

const record={
 kind:'timing-r1-win32-broker-v2-isolated-native-containment-checks',
 generatedAt:new Date().toISOString(),
 containmentProposalV4Sha256:receipt.proposalSha256,
 parentPacketSha256:'d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a',
 authorization:{
  v4CompilationAndFreezeApproved:true,
  isolatedControlledNativeContainmentTestsApproved:true,
  physicalTimingCampaignAuthorized:false,
  timingAttemptsAuthorized:0,
  timingAttemptConsumed:false,
 },
 buildProvenance:{
  file:provRel,
  sha256:submittedHashes[provRel],
  compilerSha256:prov.compiler.sha256,
  sourceSha256:prov.source.sha256,
  frozenBinarySha256:prov.frozenBinary.sha256,
  frozenBinaryBytes:prov.frozenBinary.bytes,
 },
 syntheticSuite:synthSummary,
 nativeSuite:nativeSummary,
 faults:faultResults,
 syntaxAndLint:checks,
 preservation:{
  registeredDiagnosticSourcesVerified:frozenDiag,
  savedMeasuredArtifactsVerified:savedPg,
  priorCandidateFilesVerified:priorCand,
  v1CandidateFilesVerified:v1Count,
  v2CandidateFilesVerified:v2Count,
  v3CandidateFilesVerified:v3Count,
  proposalV2FilesVerified:propV2Count,
  proposalV3FilesVerified:propV3Count,
  frozenV3BrokerFilesVerified:v3BrokerCount,
  unchangedV4AndPriorAuditsVerified:unchangedV4Count,
 },
 submittedHashes,
 nativeV2OsContainmentPhysicallyVerifiedInIsolatedTests:true,
 physicalNineCellTimingCampaignExecuted:false,
 acceptance:false,
 productionCalibrated:false,
 stage8Complete:false,
};

fs.writeFileSync(outFile,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({
 syntheticSuite:synthSummary,
 nativeSuite:nativeSummary,
 faultsCaught:faultResults.length,
 syntaxAndLintClean:true,
 buildProvenance:record.buildProvenance,
 preservation:record.preservation,
 submittedHashes,
 auditSha256:sha(fs.readFileSync(outFile)),
 outFile,
},null,2));
