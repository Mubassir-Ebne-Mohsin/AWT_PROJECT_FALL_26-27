import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const packetRel='calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3-run2.proposed.json';
const packetSha='307193ef99b388708b6da59b7545986410f3a462ae0b6ae5ff14f99f49e7e6f7';
const receiptRel='calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a-run2.json';
const expectedActiveReceiptSha='f64eda7db422407a6a5609ebf84fd3368fcc654790f1948622898f05741e0623';
const inventorySha='7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234';
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const mode=process.argv[2];
assert(['--verify-only','--check-only','--run'].includes(mode)&&process.argv.length===3,'Use --verify-only, --check-only or --run');
assert.equal(hash(path.join(root,packetRel)),packetSha,'RUN2_PACKET_CHANGED');
const packet=JSON.parse(fs.readFileSync(path.join(root,packetRel),'utf8'));
for(const [rel,pin] of Object.entries(packet.diagnosticClosure.fullSourceClosurePins))assert.equal(hash(path.join(root,rel)),pin,'RUN2_SOURCE_CHANGED:'+rel);
for(const key of ['powerStatusHelperExe','jobBrokerV4Exe']){const b=packet.reusedFrozenV7NativeBinaries[key];assert.equal(hash(path.join(root,b.file)),b.sha256,'RUN2_BINARY_CHANGED:'+key);}
for(const [rel,pin] of Object.entries(packet.priorConsumedDiagnostic.filesMustRemainUnchanged))assert.equal(hash(path.join(root,rel)),pin,'RUN2_PRIOR_EVIDENCE_CHANGED:'+rel);
const receiptPath=path.join(root,receiptRel),activeExists=fs.existsSync(receiptPath);
const spec=packet.distinctOneShotReceiptAndExclusiveOutputs;
assert.equal(spec.distinctDiagnosticReceiptPath,receiptRel);
assert(!fs.existsSync(path.join(root,spec.exclusiveOutputDirectory)),'RUN2_OUTPUT_ALREADY_EXISTS_DO_NOT_RERUN');
const candidate={...spec.requiredDiagnosticReceiptSchema,diagnosticPacketSha256:packetSha,authorizedBy:'project owner',authorizationScope:'Exactly one run2 Phase-1-only diagnostic with the accepted frozen runtime; no retries, rebuild, Part B drain or full Stage B'};
const candidateText=JSON.stringify(candidate,null,2)+'\n';
assert.equal(crypto.createHash('sha256').update(candidateText).digest('hex'),expectedActiveReceiptSha,'RUN2_ACTIVATION_TEMPLATE_CHANGED');
if(activeExists)assert.equal(hash(receiptPath),expectedActiveReceiptSha,'RUN2_ACTIVE_RECEIPT_CHANGED');
const {verifyDiagnosticPartAPackageAndReceiptR2,executeDiagnosticPartACliR2}=await import('./timing-feasibility-r2-stage-b-v7-diag-part-a.mjs');
const verified=verifyDiagnosticPartAPackageAndReceiptR2({repoRoot:root,packetPath:path.join(root,packetRel),...(activeExists?{}:{receiptOverride:candidate})});
assert.equal(verified.closureInventorySha256,inventorySha);
const host={availableMiB:Math.floor(os.freemem()/1048576),logicalCpus:os.cpus().length};
if(mode==='--verify-only'){
 console.log(JSON.stringify({status:'RUN2_PINS_VERIFIED',sourcePins:36,frozenBinaries:2,priorEvidencePins:8,activeReceipt:activeExists,attemptConsumed:false,nativeExecuted:false}));
}else if(mode==='--run'&&!activeExists){
 console.log(JSON.stringify({status:'RUN2_OWNER_AUTHORIZATION_REQUIRED',attemptConsumed:false,nativeExecuted:false}));process.exitCode=2;
}else if(host.availableMiB<2048||host.logicalCpus<4){
 console.log(JSON.stringify({status:'HOST_BLOCKED_BEFORE_DIAGNOSTIC',...host,requiredMiB:2048,requiredCpus:4,attemptConsumed:false,nativeExecuted:false}));process.exitCode=2;
}else if(mode==='--check-only'){
 console.log(JSON.stringify({status:'RUN2_RESOURCE_CHECK_PASSED',...host,activeReceipt:activeExists,attemptConsumed:false,nativeExecuted:false}));
}else{
 console.log(JSON.stringify({status:'STARTING_ONE_AUTHORIZED_RUN2_DIAGNOSTIC',...host,automaticRetry:false}));
 const result=await executeDiagnosticPartACliR2({repoRoot:root,argv:['--run-diagnostic',path.join(root,packetRel)]});
 console.log(JSON.stringify({allowed:result.allowed,exitCode:result.exitCode,error:result.error,summary:result.summary,evidence:verified.outputDir}));
 if(fs.existsSync(verified.outputDir)){
  const names=['diagnostic-execution-started.json','diagnostic-preflight-and-pins.json','phase1-diag-part-a-telemetry.json','diagnostic-summary.json'];
  const artifacts=names.map(name=>({file:name,exists:fs.existsSync(path.join(verified.outputDir,name)),sha256:fs.existsSync(path.join(verified.outputDir,name))?hash(path.join(verified.outputDir,name)):null}));
  fs.writeFileSync(path.join(verified.outputDir,'codex-artifact-manifest.json'),JSON.stringify({packetSha256:packetSha,receiptSha256:expectedActiveReceiptSha,artifacts},null,2)+'\n',{flag:'wx'});
 }
 process.exitCode=result.exitCode??1;
}
