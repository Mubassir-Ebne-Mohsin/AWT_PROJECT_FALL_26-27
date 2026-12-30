import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {verifyDiagnosticPartAPackageAndReceiptR2,executeDiagnosticPartACliR2} from './timing-feasibility-r2-stage-b-v7-diag-part-a.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const packet='calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json';
const receipt='calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a.json';
const receiptSha='6e12c4d360117e3af314931504f9cd4f7d13d47bb0c8c20047898eeff4614efe';
const packetSha='0b9815a8bf457a52f51034ef95d0e0323668b49c801501be7e5f3e334c6ca11a';
const inventorySha='7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234';
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const mode=process.argv[2];
assert(['--verify-only','--check-only','--run'].includes(mode)&&process.argv.length===3,'Use --verify-only, --check-only or --run');
assert.equal(hash(path.join(root,packet)),packetSha,'Accepted packet changed');
assert.equal(hash(path.join(root,receipt)),receiptSha,'Activated receipt changed');
const verified=verifyDiagnosticPartAPackageAndReceiptR2({repoRoot:root,packetPath:path.join(root,packet)});
assert.equal(verified.closureInventorySha256,inventorySha);
assert(!fs.existsSync(verified.outputDir),'Diagnostic output already exists; do not rerun');
const host={availableMiB:Math.floor(os.freemem()/1048576),logicalCpus:os.cpus().length};
if(mode==='--verify-only'){
 console.log(JSON.stringify({status:'PINS_VERIFIED',sourcePins:36,frozenBinaries:2,receiptSha256:receiptSha,attemptConsumed:false,nativeExecuted:false}));
}else if(host.availableMiB<2048||host.logicalCpus<4){
 console.log(JSON.stringify({status:'HOST_BLOCKED_BEFORE_DIAGNOSTIC',...host,requiredMiB:2048,requiredCpus:4,attemptConsumed:false,nativeExecuted:false}));process.exitCode=2;
}else if(mode==='--check-only'){
 console.log(JSON.stringify({status:'READ_ONLY_RESOURCE_CHECK_PASSED',...host,attemptConsumed:false,nativeExecuted:false,note:'AC is checked separately by PowerShell and again by the unchanged diagnostic'}));
}else{
 console.log(JSON.stringify({status:'STARTING_ONE_AUTHORIZED_PHASE1_DIAGNOSTIC',...host,automaticRetry:false}));
 const result=await executeDiagnosticPartACliR2({repoRoot:root,argv:['--run-diagnostic',path.join(root,packet)]});
 console.log(JSON.stringify({allowed:result.allowed,exitCode:result.exitCode,error:result.error,summary:result.summary,evidence:verified.outputDir}));
 if(fs.existsSync(verified.outputDir)){
  const names=['diagnostic-execution-started.json','diagnostic-preflight-and-pins.json','phase1-diag-part-a-telemetry.json','diagnostic-summary.json'];
  const artifacts=names.map(name=>({file:name,exists:fs.existsSync(path.join(verified.outputDir,name)),sha256:fs.existsSync(path.join(verified.outputDir,name))?hash(path.join(verified.outputDir,name)):null}));
  fs.writeFileSync(path.join(verified.outputDir,'codex-artifact-manifest.json'),JSON.stringify({packetSha256:packetSha,receiptSha256:receiptSha,artifacts},null,2)+'\n',{flag:'wx'});
 }
 process.exitCode=result.exitCode??1;
}
