"use strict";
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');

const repoRoot=path.resolve(__dirname,'../../../..');
const p=rel=>path.join(repoRoot,rel);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');

const receiptRel='calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json';
const proposalRel='calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json';
const srcRel='calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs';
const outBinRel='calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe';
const provRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json';

const receipt=JSON.parse(fs.readFileSync(p(receiptRel),'utf8'));
assert.equal(receipt.proposalSha256,'4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3');
assert.equal(receipt.brokerV2EngineeringApproved,true);
assert.equal(receipt.isolatedControlledNativeContainmentTestsApproved,true);
assert.equal(receipt.physicalTimingCampaignAuthorized,false);
assert.equal(receipt.attemptsAuthorized,0);

const proposal=JSON.parse(fs.readFileSync(p(proposalRel),'utf8'));
assert.equal(sha(fs.readFileSync(p(proposalRel))),receipt.proposalSha256);

const compiler=proposal.toolchain.selectedCompiler;
assert.equal(sha(fs.readFileSync(compiler.executable)),compiler.sha256,'compiler SHA-256 mismatch');
assert.equal(sha(fs.readFileSync(p(srcRel))),'145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8','broker-v2.cs source SHA-256 mismatch');

// Verify frozen V3 binary untouched before build.
assert.equal(sha(fs.readFileSync(p('calibration/region-lab/native/timing-r1-win32-job-broker.exe'))),'04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871','frozen V3 binary drift');

if(fs.existsSync(p(outBinRel))||fs.existsSync(p(provRel))){
 throw new Error('FROZEN_V2_BINARY_OR_PROVENANCE_EXISTS: silent rebuild forbidden');
}

const winOutFlag='/out:'+compiler.outputFlag.slice('/out:'.length).replaceAll('/','\\');
const winSrcInput=compiler.sourceInput.replaceAll('/','\\');
const args=[...compiler.supportedFlags,winOutFlag,winSrcInput];
const res=cp.spawnSync(compiler.executable,args,{cwd:repoRoot,encoding:'utf8',windowsHide:true});
if(res.status!==0){
 console.error('COMPILE_FAILED status='+res.status);
 console.error((res.stdout??'')+(res.stderr??''));
 process.exit(res.status??1);
}

const sourceSha256=sha(fs.readFileSync(p(srcRel)));
const binaryBytes=fs.readFileSync(p(outBinRel));
const binarySha256=sha(binaryBytes);

const provenance={
 kind:'timing-r1-win32-job-broker-v2-build-provenance',
 builtAt:new Date().toISOString(),
 proposalSha256:receipt.proposalSha256,
 receiptFile:receiptRel,
 receiptSha256:sha(fs.readFileSync(p(receiptRel))),
 compiler:{
  executable:compiler.executable,
  version:compiler.version,
  sha256:compiler.sha256,
  args,
 },
 source:{
  file:srcRel,
  sha256:sourceSha256,
 },
 frozenBinary:{
  file:outBinRel,
  bytes:binaryBytes.length,
  sha256:binarySha256,
  deterministicBinaryRebuilds:false,
  reproducibleSourceAndCommandProvenance:true,
 },
 preservedPriorFrozenV3Binary:{
  file:'calibration/region-lab/native/timing-r1-win32-job-broker.exe',
  sha256:sha(fs.readFileSync(p('calibration/region-lab/native/timing-r1-win32-job-broker.exe'))),
 },
 buildOutput:{
  exitCode:res.status,
  stdout:res.stdout,
  stderr:res.stderr,
 },
};

fs.mkdirSync(path.dirname(p(provRel)),{recursive:true});
fs.writeFileSync(p(provRel),JSON.stringify(provenance,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(provenance,null,2));
