'use strict';
// Read-only preservation/validation: syntax of new sources, W7 sealed hashes + 48 compiler pins, R5 saved-run verifier,
// and the versioned verifier against the frozen W7 packet with the real pool and real recorder (injected constant free-memory
// reading: this correctness pass never samples host memory and is NOT a performance or RSS measurement).
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../../../..'),out=path.join(root,'docs/audit/ai-investigation-inventory-memory-v2-20261218');
const pool=require('./pooled-hash.cjs'),A=require('./attribution.cjs'),V=require('./verify.cjs'),R=require('./prepare.cjs');
async function main(){
 const result={scope:'READ_ONLY_PRESERVATION_AND_VERSIONED_VERIFIER_CORRECTNESS',hostMemoryMeasured:false,physicalRun:false,liveModelCalls:0};
 const syntax=fs.readdirSync(__dirname).filter(n=>n.endsWith('.cjs'));for(const n of syntax)new vm.Script(fs.readFileSync(path.join(__dirname,n),'utf8'),{filename:n});result.syntaxChecks=syntax.length;
 const w7=path.join(root,'docs/audit/ai-investigation-workspace-w7-20261218'),packet=JSON.parse(fs.readFileSync(path.join(w7,'packet.json'))),run=path.join(w7,'runs',packet.runId);
 const dig=f=>{const h=crypto.createHash('sha256');h.update(fs.readFileSync(f));return h.digest('hex');};
 const sealed=JSON.parse(fs.readFileSync(path.join(run,'build-saved-hashes.json')));for(const p of sealed.files)assert.equal(dig(path.join(root,p.path)),p.sha256,p.path);for(const p of packet.compilerBindingSources)assert.equal(dig(path.join(root,p.path)),p.sha256,p.path);
 result.w7SealedFilesVerified=sealed.files.length;result.w7CompilerSourcesVerified=packet.compilerBindingSources.length;
 const r5=spawnSync(process.execPath,[path.join(root,'nest-boilerplate/nest-boilerplate/test/investigation-qualification-i2-r5/check.cjs'),'--verify-run',path.join(root,'docs/audit/ai-investigation-browser-r5-20261217/runs/investigation-i2-9f0105f1bf5bac2712517e3c93ab3493')],{encoding:'utf8',cwd:path.join(root,'nest-boilerplate/nest-boilerplate'),timeout:120000});
 result.r5=r5.status===0?{exit:0,output:(r5.stdout||'').trim().slice(0,400)}:{exit:r5.status,output:(r5.stdout+r5.stderr).slice(0,400)};assert.equal(r5.status,0,'R5_VERIFY_FAILED');
 const rec=path.join(os.tmpdir(),'sf-v2-preserve-'+process.pid);fs.mkdirSync(rec,{recursive:true});
 const options={directory:rec,expectedDirectory:rec,assertOwned(){},requestStop(){},freeBytes:()=>4096*1048576};let verification;const started=performance.now();
 const out2=await R.prepareWithPool({recorderOptions:options,assertAuthorized:async()=>{},deadline:performance.now()+600000,now:()=>performance.now(),
  verifyPacket:async({recorder,pool:p})=>(verification=await V.verifyPacketV2({packetPath:path.join(w7,'packet.json'),root,recorder,pool:p,shape:{format:packet.format,runId:packet.runId,inventoryPath:packet.pinInventory.path}})),snapshot:async()=>({snapshotSkippedReadOnlyCheck:true})});
 const rows=fs.readFileSync(path.join(rec,fs.readdirSync(rec).find(n=>n.startsWith('memory-prepare-'))),'utf8').trim().split(/\r?\n/).map(JSON.parse);
 A.validateHelperRows(rows,{pid:process.pid,parentPid:process.ppid,expectedTargets:packet.pinInventory.count});fs.rmSync(rec,{recursive:true,force:true});
 const last=rows.at(-1).progress;result.versionedVerifier={verified:verification.verified,targets:verification.count,bindingFiles:verification.bindingFiles,elapsedMs:Math.round(performance.now()-started),evidenceRows:rows.length,final:{filesTarget:last.filesTarget,filesBinding:last.filesBinding,filesInventory:last.filesInventory,inventoryLines:last.inventoryLines,peakActiveHashes:last.peakActiveHashes,allocatedBuffers:last.allocatedBuffers,scratchBytes:last.scratchBytes,opened:last.opened,closed:last.closed,readCalls:last.readCalls,bytesRead:last.bytesRead},note:'Constant injected free-memory reading; no RSS/peak/savings claim. scratchBytes bounds the hash pool only, not process RSS.'};
 fs.writeFileSync(path.join(out,'preservation-result.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=2;});
