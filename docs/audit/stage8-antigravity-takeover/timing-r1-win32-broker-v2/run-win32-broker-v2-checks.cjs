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

const outFile=p('docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-checks.json');
if(fs.existsSync(outFile)){
 throw new Error('EXCLUSIVE_AUDIT_EXISTS: '+outFile);
}

// 1. Run all 16 corrective V2 regression tests (zero-process synthetic + static contract checks).
const testFile='calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs';
const suiteRun=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',testFile],{cwd:repoRoot,encoding:'utf8'});
const combined=(suiteRun.stdout??'')+(suiteRun.stderr??'');
assert.equal(suiteRun.status,0,combined);
const mTests=combined.match(/# tests (\d+)/);
const mPass=combined.match(/# pass (\d+)/);
const mFail=combined.match(/# fail (\d+)/);
assert.equal(Number(mTests?.[1]),16,'expected exact 16 corrective tests');
assert.equal(Number(mPass?.[1]),16,'expected 16 passing corrective tests');
assert.equal(Number(mFail?.[1]),0,'expected 0 failing corrective tests');

// 2. Deliberate in-memory assertion-based fault checks on adapter-v2.mjs (6 faults covering Findings 1-4 + V4 auth).
const adapterRel='calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs';
const adapterAbs=p(adapterRel);
const adapterOrig=fs.readFileSync(adapterAbs,'utf8');
const adapterUrl='file:///'+adapterAbs.replace(/\\/g,'/').replace(/ /g,'%20');

const adapterFaults=[
 {
  name:'Finding 1 fault: remove state!==suspended gate before onPreResume',
  pattern:'4. Finding 1: non-suspended broker launch reply',
  from:"if(res.state!=='suspended'){",
  to:"if(false&&res.state!=='suspended'){",
 },
 {
  name:'Finding 2 fault: fabricate rolledBack:true on unverified rollback',
  pattern:'7. Finding 2: negative/missing exit proof',
  from:'const verifiedRollback=Boolean(termOk&&!verifyError&&!postExpired&&isVerifiedExitProof(proof));',
  to:'const verifiedRollback=true;',
 },
 {
  name:'Finding 3 fault: ignore post-receipt cutoff expiry on verify',
  pattern:'10. Finding 3: near-cutoff terminate/verify',
  from:"if(post.cutoffExpired){\n   return {\n    ok:false,\n    exited:false,\n    verified:false,\n    descendantsChecked:false,\n    rootExited:false,\n    lateAfterCutoff:true,",
  to:"if(false&&post.cutoffExpired){\n   return {\n    ok:false,\n    exited:false,\n    verified:false,\n    descendantsChecked:false,\n    rootExited:false,\n    lateAfterCutoff:true,",
 },
 {
  name:'Finding 3 fault: shutdown uses fresh timeoutMs for exit wait instead of sharedEnd',
  pattern:'12. Finding 3: slow-exit shutdown shares ONE deadline',
  from:'const remExitMs=sharedEnd-now();',
  to:'const remExitMs=timeoutMs;',
 },
 {
  name:'Finding 4 fault: disable 4096-byte unterminated receive frame cap',
  pattern:'14. Finding 4: 8192-byte unterminated stream',
  from:'if(projected>MAX_CONTROL_LINE_BYTES+1){',
  to:'if(false&&projected>MAX_CONTROL_LINE_BYTES+1){',
 },
 {
  name:'Auth fault: allow V3 approval receipt on V2/V4 adapter',
  pattern:'1. V4 proposal contract',
  from:'receipt.proposalSha256===WIN32_CONTAINMENT_V4_PROPOSAL_SHA&&',
  to:'typeof receipt.proposalSha256==="string"&&',
 },
];

// Tiny in-memory ESM hook (passes mutation spec via env to avoid Windows CLI length limits; zero disk edits).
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
for(const f of adapterFaults){
 assert.ok(adapterOrig.includes(f.from),`missing fault anchor: ${f.name}`);
 const res=cp.spawnSync(process.execPath,[
  '--import',hookImport,
  '--test',`--test-name-pattern=${f.pattern}`,testFile,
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
 faultResults.push({name:f.name,pattern:f.pattern,status:res.status,caught,assertionError:true});
}

// 3. Faulty V4 proposal variant rejection checks (6 variants).
const proposalRel='calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json';
const validProposal=readJson(proposalRel);
function validateProposalV4(prop){
 assert.equal(prop.status,'proposed-not-approved-not-executable');
 assert.equal(prop.authorization.physicalTimingCampaignAuthorized,false);
 assert.equal(prop.authorization.attemptsAuthorized,0);
 assert.equal(prop.brokerContract.arbitraryCommandEscapeHatch,false);
 assert.equal(prop.brokerContract.transport.maxControlRequestLineBytes,4096);
 assert.equal(prop.brokerContract.transport.maxControlResponseLineBytes,4096);
 assert.equal(prop.brokerContract.transport.immediateOversizeRejection,true);
 assert.deepEqual(prop.brokerContract.allowedControlCommands,['hello','set-cleanup-cutoff','launch','resume','terminate','verify','shutdown']);
 assert.equal(prop.brokerContract.twoPhasePreResumeContract.launchReturnsState,'suspended');
 assert.equal(prop.brokerContract.twoPhasePreResumeContract.resumeThreadOnlyOnResumeCommand,true);
 assert.equal(prop.brokerContract.twoPhasePreResumeContract.rollbackRequiresVerifiedExitProof,true);
 assert.equal(prop.brokerContract.monotonicCleanupCutoffEnforcement.allowRelativeRemainingAtReceipt,false);
 assert.equal(prop.brokerContract.workloadProfiles.powerQueryMode.rejectsAllTestProfilesAndFaultHooks,true);
 assert.equal(prop.brokerContract.workloadProfiles.powerQueryMode.allowedProfiles.length,1);
 assert.equal(prop.brokerContract.workloadProfiles.powerQueryMode.allowedProfiles[0].id,'power_query_exact');
 assert.equal(prop.toolchain.selectedCompiler.supportedFlags.includes('/deterministic'),false);
 assert.equal(prop.unchangedParentLimits.maxSendLatenessP99Ms,5);
 assert.equal(prop.unchangedParentLimits.maxSendLatenessMs,50);
}
validateProposalV4(validProposal);

const proposalFaults=[
 {name:'V4 proposal removes resume command',mutate:o=>{o.brokerContract.allowedControlCommands=o.brokerContract.allowedControlCommands.filter(c=>c!=='resume');}},
 {name:'V4 proposal allows launch to return running',mutate:o=>{o.brokerContract.twoPhasePreResumeContract.launchReturnsState='running';}},
 {name:'V4 proposal disables rollback verified exit proof',mutate:o=>{o.brokerContract.twoPhasePreResumeContract.rollbackRequiresVerifiedExitProof=false;}},
 {name:'V4 proposal disables immediate oversize rejection',mutate:o=>{o.brokerContract.transport.immediateOversizeRejection=false;}},
 {name:'V4 proposal authorizes physical timing campaign',mutate:o=>{o.authorization.physicalTimingCampaignAuthorized=true;}},
 {name:'V4 proposal re-enables unsupported /deterministic flag',mutate:o=>{o.toolchain.selectedCompiler.supportedFlags.push('/deterministic');}},
];
const proposalFaultResults=[];
for(const pf of proposalFaults){
 const clone=structuredClone(validProposal);
 pf.mutate(clone);
 let caught=false;
 let message='';
 try{validateProposalV4(clone);}catch(err){
  caught=err?.name==='AssertionError';
  message=err.message;
 }
 assert.equal(caught,true,`proposal fault not caught: ${pf.name}`);
 proposalFaultResults.push({name:pf.name,caught,message});
}

// 4. Syntax check and scoped ESLint on new ESM files.
const esmFiles=[adapterRel,testFile];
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

// 5. Full byte-for-byte preservation verification (including ALL 10 frozen V3 Win32 broker files!).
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

// Verify ALL 10 frozen V3 Win32 broker files byte-for-byte!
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

// Verify deferred timing receipt remains untouched.
const timingReceipt=readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(timingReceipt.measurementExecution,'deferred_pending_separate_authorization');
assert.equal(timingReceipt.attemptsAuthorized,0);
assert.equal(timingReceipt.attemptConsumed,false);

// Verify V2 broker binary is NOT compiled yet before V4 owner approval.
assert.equal(fs.existsSync(p('calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe')),false);

const submittedFiles=[
 proposalRel,
 'docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL-V4.md',
 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs',
 adapterRel,
 testFile,
 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/run-win32-broker-v2-checks.cjs',
];
const submittedHashes=Object.fromEntries(submittedFiles.map(rel=>[rel,fsha(rel)]));

const record={
 kind:'timing-r1-win32-broker-v2-corrective-synthetic-checks',
 generatedAt:new Date().toISOString(),
 prospectiveProposalV4Sha256:submittedHashes[proposalRel],
 parentPacketSha256:'d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a',
 authorization:{
  v4ProtocolDeltaApproved:false,
  brokerV2Compiled:false,
  brokerV2NativeExecuted:false,
  physicalTimingCampaignAuthorized:false,
  timingAttemptsAuthorized:0,
  timingAttemptConsumed:false,
 },
 syntheticSuite:{
  file:testFile,
  exitCode:0,
  expectedTotal:16,
  tests:16,
  pass:16,
  fail:0,
 },
 adapterFaults:faultResults,
 proposalFaults:proposalFaultResults,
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
 },
 submittedHashes,
 nativeV2ContainmentPhysicallyVerified:false,
 physicalNineCellTimingCampaignExecuted:false,
 acceptance:false,
 productionCalibrated:false,
 stage8Complete:false,
};

fs.mkdirSync(path.dirname(outFile),{recursive:true});
fs.writeFileSync(outFile,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({
 syntheticSuite:record.syntheticSuite,
 adapterFaultsCaught:faultResults.length,
 proposalFaultsCaught:proposalFaultResults.length,
 syntaxAndLintClean:true,
 preservation:record.preservation,
 prospectiveProposalV4Sha256:record.prospectiveProposalV4Sha256,
 brokerV2SourceSha256:submittedHashes['calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs'],
 adapterV2Sha256:submittedHashes[adapterRel],
 testV2Sha256:submittedHashes[testFile],
 auditSha256:sha(fs.readFileSync(outFile)),
 outFile,
},null,2));
