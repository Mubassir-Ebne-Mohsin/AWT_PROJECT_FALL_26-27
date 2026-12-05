"use strict";
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');

const repoRoot=path.resolve(__dirname,'../../../..');
const p=rel=>path.join(repoRoot,rel);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');

const receipt=JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json'),'utf8'));
assert.equal(receipt.proposalSha256,'8eac28cce4f9d980f0ef9f68fa323a813c470b4642be56de9237c2897ae45be3');
assert.equal(receipt.brokerEngineeringApproved,true);

const proposal=JSON.parse(fs.readFileSync(p('calibration/region-lab/timing-feasibility-r1-win32-containment-v3.proposed.json'),'utf8'));
assert.equal(sha(fs.readFileSync(p('calibration/region-lab/timing-feasibility-r1-win32-containment-v3.proposed.json'))),receipt.proposalSha256);

const compiler=proposal.toolchain.selectedCompiler;
assert.equal(sha(fs.readFileSync(compiler.executable)),compiler.sha256,'compiler SHA-256 mismatch');

const outBinRel='calibration/region-lab/native/timing-r1-win32-job-broker.exe';
const srcRel='calibration/region-lab/native/timing-r1-win32-job-broker.cs';
const provRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/broker-build-provenance.json';

if(fs.existsSync(p(outBinRel))||fs.existsSync(p(provRel))){
 throw new Error('FROZEN_BINARY_OR_PROVENANCE_EXISTS: silent rebuild forbidden');
}

const winOutFlag='/out:'+compiler.outputFlag.slice('/out:'.length).replaceAll('/','\\');
const winSrcInput=compiler.sourceInput.replaceAll('/','\\');
const args=[...compiler.supportedFlags,winOutFlag,winSrcInput];
const res=cp.spawnSync(compiler.executable,args,{cwd:repoRoot,encoding:'utf8',windowsHide:true});
if(res.status!==0){
 console.error('COMPILE_FAILED status='+res.status);
 console.error(res.stdout+res.stderr);
 process.exit(res.status??1);
}

const sourceSha256=sha(fs.readFileSync(p(srcRel)));
const binaryBytes=fs.readFileSync(p(outBinRel));
const binarySha256=sha(binaryBytes);

const provenance={
 kind:'timing-r1-win32-job-broker-build-provenance',
 builtAt:new Date().toISOString(),
 proposalSha256:receipt.proposalSha256,
 receiptFile:'calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json',
 receiptSha256:sha(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json'))),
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
 buildOutput:{
  exitCode:res.status,
  stdout:res.stdout,
  stderr:res.stderr,
 },
};

fs.mkdirSync(path.dirname(p(provRel)),{recursive:true});
fs.writeFileSync(p(provRel),JSON.stringify(provenance,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(provenance,null,2));
