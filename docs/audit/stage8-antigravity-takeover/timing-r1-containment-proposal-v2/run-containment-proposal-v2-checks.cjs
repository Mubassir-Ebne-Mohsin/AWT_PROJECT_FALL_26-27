"use strict";
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');

const repoRoot=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../../../..');
const outFile=process.argv[3]?path.resolve(process.argv[3]):path.join(__dirname,'containment-proposal-v2-checks.json');
const p=rel=>path.join(repoRoot,rel);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
const readJson=rel=>JSON.parse(fs.readFileSync(p(rel),'utf8'));

if(fs.existsSync(outFile)){
 throw new Error('EXCLUSIVE_OUTPUT_EXISTS: pass a fresh non-existent output path: '+outFile);
}

const proposalRel='calibration/region-lab/timing-feasibility-r1-win32-containment-v2.proposed.json';
const proposalBytes=fs.readFileSync(p(proposalRel));
const proposalSha256=sha(proposalBytes);
const proposal=JSON.parse(proposalBytes.toString('utf8'));
const parentPacket=readJson('calibration/region-lab/timing-feasibility-r1.proposed.json');
const parentSha256=sha(fs.readFileSync(p('calibration/region-lab/timing-feasibility-r1.proposed.json')));

function validateProposalV2(doc){
 assert.equal(doc.format,'stressforge-timing-feasibility-containment-addendum-v2');
 assert.equal(doc.id,'timing-feasibility-r1-win32-containment-v2');
 assert.equal(doc.status,'proposed-not-approved-not-executable');
 assert.equal(doc.parent.sha256,parentSha256);
 assert.equal(doc.supersedesProposal.sha256,'7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739');
 assert.equal(doc.authorization.exactOwnerApprovalBeforeImplementationOrCompilation,true);
 assert.equal(doc.authorization.physicalTimingCampaignAuthorized,false);
 assert.equal(doc.authorization.requiresSeparateMeasurementAuthorizationAfterNativeReview,true);
 assert.equal(doc.authorization.attemptsAuthorized,0);
 assert.equal(doc.authorization.dependencyInstall,false);
 assert.equal(doc.authorization.modelOrThresholdChange,false);
 assert.equal(doc.authorization.commitPushDeploy,false);

 const c=doc.toolchain.selectedCompiler;
 assert.equal(c.executable,'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 assert.equal(c.sha256,sha(fs.readFileSync(c.executable)),'selected compiler SHA-256 mismatch');
 assert.ok(Array.isArray(c.supportedFlags)&&c.supportedFlags.length>=5);
 assert.equal(c.supportedFlags.includes('/deterministic'),false,'Framework csc.exe must NOT include /deterministic');
 assert.ok(c.forbiddenFlags.includes('/deterministic'));
 assert.equal(doc.toolchain.provenanceAndBuildDeterminism.reproducibleSourceAndCommandProvenance,true);
 assert.equal(doc.toolchain.provenanceAndBuildDeterminism.deterministicBinaryRebuilds,false,'Framework csc.exe cannot promise deterministic binary rebuilds');

 assert.equal(doc.processInventoryDelta.addedProcessCount,1);
 assert.equal(doc.brokerContract.arbitraryCommandEscapeHatch,false);
 assert.equal(doc.brokerContract.transport.maxControlRequestLineBytes,4096);
 assert.equal(doc.brokerContract.transport.maxControlResponseLineBytes,4096);
 assert.equal(doc.brokerContract.transport.maxChildOutputBytesPerJob,parentPacket.limits.powerQueryOutputBytes);
 assert.equal(doc.brokerContract.transport.maxConcurrentInFlightJobs,2);
 assert.equal(doc.brokerContract.workloadProfiles.powerQueryMode.rejectsAllTestProfilesAndFaultHooks,true);
 assert.equal(doc.brokerContract.workloadProfiles.controlledSelfTestMode.forbiddenInPreflightAndMeasure,true);
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.jobFlags.includes('JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE'));
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.explicitlyOmittedJobFlags.includes('JOB_OBJECT_LIMIT_BREAKAWAY_OK'));
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.explicitlyOmittedJobFlags.includes('JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK'));
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.createProcessFlags.includes('CREATE_SUSPENDED'));
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.createProcessFlags.includes('EXTENDED_STARTUPINFO_PRESENT'));

 for(const [k,v] of Object.entries(doc.unchangedParentLimits)){
  if(k==='rearmLimit')assert.equal(v,parentPacket.scheduler.rearmLimit,k);
  else assert.equal(v,parentPacket.limits[k],k);
 }
 assert.ok(Array.isArray(doc.requiredControlledNativeVerificationAfterApproval)&&doc.requiredControlledNativeVerificationAfterApproval.length>=8);
 return true;
}

// 1. Validate the revised proposal passes all contract checks.
assert.equal(validateProposalV2(proposal),true);

// 2. Source-free read-only compiler capability probe verifying every declared supportedFlag
//    is accepted by the installed Framework csc.exe (zero source files, zero output binary, zero compilation).
const compilerExe=proposal.toolchain.selectedCompiler.executable;
const supportedFlags=proposal.toolchain.selectedCompiler.supportedFlags;
const probe=cp.spawnSync(compilerExe,supportedFlags,{encoding:'utf8',windowsHide:true});
const probeOut=(probe.stdout+probe.stderr).trim();
assert.equal(probeOut.includes('CS2007'),false,'unexpected unrecognized option CS2007: '+probeOut);
assert.ok(probeOut.includes('CS2008'),'expected source-free CS2008 warning: '+probeOut);

// Confirm /deterministic still fails with CS2007 (proving negative capability check).
const negProbe=cp.spawnSync(compilerExe,['/nologo','/deterministic'],{encoding:'utf8',windowsHide:true});
const negOut=(negProbe.stdout+negProbe.stderr).trim();
assert.ok(negOut.includes('CS2007'),'expected CS2007 for /deterministic: '+negOut);

// 3. Five faulty proposal variants MUST be rejected with AssertionError (in-memory only).
const faultySpecs=[
 {name:'re-adds unsupported /deterministic flag',mutate:d=>{d.toolchain.selectedCompiler.supportedFlags.push('/deterministic');}},
 {name:'wrong compiler SHA-256',mutate:d=>{d.toolchain.selectedCompiler.sha256='0'.repeat(64);}},
 {name:'falsely promises deterministic binary rebuilds on Framework csc.exe',mutate:d=>{d.toolchain.provenanceAndBuildDeterminism.deterministicBinaryRebuilds=true;}},
 {name:'enables arbitrary command escape hatch',mutate:d=>{d.brokerContract.arbitraryCommandEscapeHatch=true;}},
 {name:'relaxes maxSendLatenessP99Ms or ownedCleanupMs',mutate:d=>{d.unchangedParentLimits.maxSendLatenessP99Ms=15;d.unchangedParentLimits.ownedCleanupMs=10000;}},
];
const faultyChecks=[];
for(const f of faultySpecs){
 const clone=structuredClone(proposal);
 f.mutate(clone);
 let caught=false,message=null;
 try{validateProposalV2(clone);}catch(error){caught=error.code==='ERR_ASSERTION';message=error.message;}
 assert.equal(caught,true,'faulty proposal must fail with AssertionError: '+f.name);
 faultyChecks.push({name:f.name,caught,message});
}

// 4. Preservation checks: 10 frozen diagnostic sources, 22 saved PG artifacts, 19 prior candidates,
//    9 V1 files + V1 audit, 9 V2 files + V2 audit, and 10 V3 files (including original proposal 7126...) + V3 audit.
const pgBase='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
const pgReg=readJson(pgBase+'registration.json');
const pgMan=readJson(pgBase+'manifest.json');
for(const [file,h] of Object.entries(pgReg.sources))assert.equal(sha(fs.readFileSync(p(file))),h,'frozen source drift: '+file);
for(const [file,h] of Object.entries(pgMan))assert.equal(sha(fs.readFileSync(p(pgBase+file))),h,'saved artifact drift: '+file);

const priorAudits=[
 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-correction-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-correction-v2-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-core-engineering-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-host-sampler-checks.json',
];
let priorCandidateFilesVerified=0;
for(const auditRel of priorAudits){
 const data=readJson(auditRel);
 for(const [file,h] of Object.entries(data.candidateHashes)){
  assert.equal(sha(fs.readFileSync(p(file))),h,'prior candidate drift: '+file);
  priorCandidateFilesVerified++;
 }
}
const occV2=readJson('docs/audit/occupied-cpu-review-v2/verification-results.json');
for(const [file,h] of Object.entries(occV2.createdHashes)){
 assert.equal(sha(fs.readFileSync(p(file))),h,'occupied-cpu-v2 drift: '+file);
 priorCandidateFilesVerified++;
}

const checkAuditGroup=(rel,expectedAuditSha)=>{
 assert.equal(sha(fs.readFileSync(p(rel))),expectedAuditSha,'audit drift: '+rel);
 const data=readJson(rel);
 let count=0;
 for(const [file,h] of Object.entries(data.candidateHashes)){
  assert.equal(sha(fs.readFileSync(p(file))),h,'candidate drift: '+file);
  count++;
 }
 return count;
};
const v1Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/timing-r1-harness-checks.json','91decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa');
const v2Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/timing-r1-harness-v2-checks.json','bffb545e063d6c1ef48272bc4241e2e744ba468ab293de8d2960f7f86ecaff19');
const v3Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/timing-r1-harness-v3-checks.json','c97f482326be5f0694ca1643b699430e62962115af7be5140e2fa66987e528ab');

const receipt=readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(receipt.attemptsAuthorized,0);
assert.equal(receipt.attemptConsumed,false);
assert.equal(receipt.measurementExecution,'deferred_pending_separate_authorization');

// Confirm no broker source or compiled executable exists yet (nothing compiled or activated).
assert.equal(fs.existsSync(p('calibration/region-lab/native/timing-r1-win32-job-broker.exe')),false,'broker binary must NOT be compiled before approval');

const guideRel='docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL-V2.md';
const runnerRel=path.relative(repoRoot,__filename).replaceAll('\\','/');
const result={
 kind:'timing-r1-win32-containment-proposal-v2-checks',
 generatedAt:new Date().toISOString(),
 parentPacketSha256:parentSha256,
 proposal:{
  file:proposalRel,
  sha256:proposalSha256,
  status:proposal.status,
  supersedesSha256:proposal.supersedesProposal.sha256,
 },
 compilerProbe:{
  executable:compilerExe,
  compilerSha256:proposal.toolchain.selectedCompiler.sha256,
  supportedFlags,
  supportedFlagsProbeOutput:probeOut,
  negativeDeterministicProbeOutput:negOut,
  sourceFilesSupplied:false,
  binaryOutputRequested:false,
  compilationPerformed:false,
  brokerCompiled:false,
  brokerExecuted:false,
 },
 contractCheckPassed:true,
 faultyProposalVariantsRejected:faultyChecks,
 preservation:{
  registeredDiagnosticSourcesVerified:Object.keys(pgReg.sources).length,
  savedMeasuredArtifactsVerified:Object.keys(pgMan).length,
  priorCandidateFilesVerified,
  v1CandidateFilesVerified:v1Count,
  v2CandidateFilesVerified:v2Count,
  v3CandidateFilesVerified:v3Count,
  originalProposalSha256Preserved:'7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739',
 },
 submittedHashes:{
  [proposalRel]:proposalSha256,
  [guideRel]:sha(fs.readFileSync(p(guideRel))),
  [runnerRel]:sha(fs.readFileSync(__filename)),
 },
 authorization:{
  engineering:receipt.engineering,
  measurementExecution:receipt.measurementExecution,
  attemptsAuthorized:receipt.attemptsAuthorized,
  attemptConsumed:receipt.attemptConsumed,
 },
 physicalProbeExecuted:false,
 stage8Complete:false,
};

fs.mkdirSync(path.dirname(outFile),{recursive:true});
fs.writeFileSync(outFile,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({
 proposal:result.proposal,
 compilerProbePassed:true,
 faultyVariantsCaught:faultyChecks.length,
 preservation:result.preservation,
 outFile,
 brokerCompiled:false,
 physicalProbeExecuted:false,
 stage8Complete:false,
},null,2));
