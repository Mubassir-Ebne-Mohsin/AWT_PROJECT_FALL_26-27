import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {performance} from 'node:perf_hooks';
import {loadWorkloadPermitV15,consumeWorkloadPermitV15,assertWorkloadPermitV15,verifyWorkloadPacketV15,hashV15} from './workload-authority-v15.mjs';
import {buildPrivateProfileV8} from './windows-private-profile-v8.mjs';
import {createPhysicalSpawnerV15} from './private-spawner-v15.mjs';import {runWorkloadCellV15} from './workload-session-v15.mjs';
import {createWorkloadHostGateV15,validateWorkloadHostCoverageV15} from './workload-host-gate-v15.mjs';import {queryWorkloadHostPowerV15} from './workload-host-power-v15.mjs';
import {assertWorkloadResultBindingV15,replayWorkloadCaptureV15,evaluateWorkloadCellV15,evaluateWorkloadSuiteV15} from './workload-evaluation-v15.mjs';
export const workloadParentClockV15=Object.freeze({now:()=>performance.now(),at(t,fn){const h=setTimeout(fn,Math.max(0,t-performance.now()));return()=>clearTimeout(h);}});
export async function runPhysicalWorkloadCampaignV15(config){
  if(process.platform!=='win32'||process.arch!=='x64'||process.version!=='v24.14.1')throw Error('PINNED_WINDOWS_NODE_REQUIRED');
  const token=consumeWorkloadPermitV15(loadWorkloadPermitV15(config)),s=assertWorkloadPermitV15(token),p=s.packet,rows=[],windows=[];let totalBytes=0,failure=null,pendingPower=null,activeAbort=null,index=-1;
  const saveBytes=(name,bytes)=>{if(bytes.length>16777216||totalBytes+bytes.length>268435456)throw Error('CAMPAIGN_ARTIFACT_BUDGET');totalBytes+=bytes.length;const fd=fs.openSync(path.join(p.outputRoot,name),'wx');try{fs.writeSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}};
  const save=(name,x)=>saveBytes(name,Buffer.from(JSON.stringify(x)+'\n'));
  saveBytes('receipt.json',Buffer.from(s.receiptBytes,'base64'));save('registration.json',{format:'S9_M4_WORKLOAD_V15_REGISTRATION',packet:p,packetSha256:s.packetSha256,receiptSha256:s.receiptSha256,mode:'PHYSICAL'});
  const gate=createWorkloadHostGateV15({clock:workloadParentClockV15,snapshot:()=>({availableMiB:os.freemem()/1048576,cpus:os.availableParallelism()}),onFailure:()=>activeAbort?.abort()});
  async function power(phase,caseIndex){if(pendingPower)await pendingPower;gate.assertResources();const operation=Promise.resolve().then(()=>{gate.assertResources();return queryWorkloadHostPowerV15(token,()=>gate.assertResources());});pendingPower=operation;try{gate.observePower({...await operation,phase,caseIndex});gate.assertResources();}catch(e){gate.fail('POWER:'+e.message);throw e;}finally{if(pendingPower===operation)pendingPower=null;}}
  const memoryTimer=setInterval(()=>gate.resource(),100),powerTimer=setInterval(()=>{if(!pendingPower)power('poll',index).catch(()=>{});},1000);
  try{
    for(index=0;index<p.cells.length;index++){
      gate.assertResources();await power('pre',index);gate.assertLaunch();activeAbort=new AbortController();
      const spawner=createPhysicalSpawnerV15({permit:token,index,clock:workloadParentClockV15,publishOwned(){},assertLaunch:()=>gate.assertLaunch()});
      const result=await runWorkloadCellV15({spawner,clock:workloadParentClockV15,cell:p.cells[index],assertLaunch:()=>gate.assertLaunch(),signal:activeAbort.signal,persist:async(phase,value)=>{save('cell-'+index+'-'+phase+'.json',value);return {durable:true};}});
      windows.push({startParentMs:result.startParentMs,endParentMs:result.endParentMs});activeAbort=null;let evaluation=evaluateWorkloadCellV15(p.cells[index],result,spawner.profile);
      try{replayWorkloadCaptureV15(result,spawner.profile,'PHYSICAL_CAPTURE_NOT_QUALIFIED');}catch(e){evaluation={...evaluation,sourceChecksPass:false,failures:[...evaluation.failures,'RAW_REPLAY:'+e.message]};}
      save('cell-'+index+'.json',{format:'S9_M4_WORKLOAD_V15_CELL_ARTIFACT',packetSha256:s.packetSha256,index,case:p.cells[index],evaluation,result});rows.push(evaluation);
      await power('post',index);gate.assertLaunch();if(!evaluation.sourceChecksPass)throw Error('CELL_FAILED:'+p.cells[index].id);
    }
  }catch(e){failure=e.message;gate.fail(failure);}
  finally{clearInterval(memoryTimer);clearInterval(powerTimer);if(pendingPower)try{await pendingPower;}catch(e){failure??=e.message;}gate.resource();}
  const host=gate.evidence();failure??=host.failure;const analysis=evaluateWorkloadSuiteV15(rows);
  if(!failure&&rows.length===14)try{validateWorkloadHostCoverageV15(host,windows);}catch(e){failure=e.message;}
  if(failure){analysis.runtimeQualified=false;analysis.failures.push(failure);}analysis.status=analysis.runtimeQualified?'RUNTIME_LOAD_QUALIFIED':'FAILED_OR_INCOMPLETE';analysis.casesExecuted=rows.length;analysis.rows=rows;analysis.windows=windows;
  save('host.json',host);save('analysis.json',analysis);
  const files=fs.readdirSync(p.outputRoot).filter(n=>n.endsWith('.json')).sort().map(name=>({name,sha256:hashV15(fs.readFileSync(path.join(p.outputRoot,name)))}));save('artifacts.json',{format:'S9_M4_WORKLOAD_V15_ARTIFACTS',packetSha256:s.packetSha256,files});return {directory:p.outputRoot,...analysis};
}
export function verifyWorkloadRunV15(directory){
  const read=n=>fs.readFileSync(path.join(directory,n)),manifest=JSON.parse(read('artifacts.json')),names=new Set();if(manifest.format!=='S9_M4_WORKLOAD_V15_ARTIFACTS')throw Error('WORKLOAD_MANIFEST');
  for(const x of manifest.files){if(!/^[a-z0-9-]+\.json$/.test(x.name)||names.has(x.name))throw Error('WORKLOAD_ARTIFACT_PATH');names.add(x.name);if(hashV15(read(x.name))!==x.sha256)throw Error('WORKLOAD_ARTIFACT_HASH');}
  for(const name of ['receipt.json','attempt.json','registration.json','host.json','analysis.json',...Array.from({length:14},(_,i)=>'case-'+i+'-intent.json')])if(!names.has(name))throw Error('WORKLOAD_MANIFEST_MISSING');
  const receipt=JSON.parse(read('receipt.json')),attempt=JSON.parse(read('attempt.json')),registration=JSON.parse(read('registration.json')),packet=registration.packet;verifyWorkloadPacketV15(packet);const packetHash=hashV15(JSON.stringify(packet,null,2)+'\n'),receiptHash=hashV15(read('receipt.json'));
  if(attempt.format!=='S9_M4_WORKLOAD_V15_ATTEMPT'||attempt.mode!=='PHYSICAL'||attempt.attempt!==1||attempt.attemptConsumed!==true||attempt.runId!==packet.runId||receipt.runId!==packet.runId||registration.format!=='S9_M4_WORKLOAD_V15_REGISTRATION'||registration.mode!=='PHYSICAL'||[receipt,attempt,registration,manifest].some(x=>x.packetSha256!==packetHash)||attempt.receiptSha256!==receiptHash||registration.receiptSha256!==receiptHash||receipt.status!=='ACTIVE'||receipt.mode!=='PHYSICAL'||receipt.format!=='S9_M4_WORKLOAD_V15_OWNER_RECEIPT'||receipt.qualificationRulesApproved!==true||receipt.rulesSha256!==hashV15(JSON.stringify(packet.rules))||receipt.attemptsAuthorized!==1||receipt.automaticRetry!==false||receipt.rebuild!==false||typeof receipt.ownerAuthorization!=='string'||receipt.ownerAuthorization.length<20)throw Error('WORKLOAD_RUN_LINEAGE');
  const rows=[],windows=[];
  for(let i=0;i<14;i++){
    const file='cell-'+i+'.json';if(!names.has(file))throw Error('MISSING_WORKLOAD_CELL');const artifact=JSON.parse(read(file)),r=artifact.result;if(artifact.format!=='S9_M4_WORKLOAD_V15_CELL_ARTIFACT'||artifact.packetSha256!==packetHash||artifact.index!==i||JSON.stringify(artifact.case)!==JSON.stringify(packet.cells[i]))throw Error('WORKLOAD_CELL_CONTEXT');
    const intent=JSON.parse(read(path.basename(packet.caseAttemptPaths[i]))),profile=buildPrivateProfileV8(packet.profiles[i]);if(intent.format!=='S9_M4_WORKLOAD_V15_CASE_INTENT'||intent.index!==i||intent.packetSha256!==packetHash||intent.runId!==profile.runId||intent.nonce!==profile.nonce||intent.profileSha256!==profile.profileSha256||intent.cellId!==packet.cells[i].id||intent.caseConsumed!==true)throw Error('WORKLOAD_CELL_INTENT');
    for(const phase of ['intent','terminal'])if(!names.has('cell-'+i+'-'+phase+'.json'))throw Error('WORKLOAD_JOURNAL_MISSING');
    assertWorkloadResultBindingV15(r,profile);const terminal=JSON.parse(read('cell-'+i+'-terminal.json')),terminalCopy={...r};delete terminalCopy.terminalPersisted;if(JSON.stringify(terminal)!==JSON.stringify(terminalCopy))throw Error('WORKLOAD_TERMINAL_JOURNAL');const journal=JSON.parse(read('cell-'+i+'-intent.json'));if(journal.context.runId!==profile.runId||journal.context.nonce!==profile.nonce||journal.cellId!==r.cellId||journal.start!==r.startParentMs||JSON.stringify(journal.nativeCutoffs)!==JSON.stringify(r.nativeCutoffs))throw Error('WORKLOAD_INTENT_JOURNAL');
    replayWorkloadCaptureV15(r,profile,'PHYSICAL_CAPTURE_NOT_QUALIFIED');const e=evaluateWorkloadCellV15(packet.cells[i],r,profile);if(!e.sourceChecksPass||JSON.stringify(e)!==JSON.stringify(artifact.evaluation))throw Error('WORKLOAD_CELL_ANALYSIS');rows.push(e);windows.push({startParentMs:r.startParentMs,endParentMs:r.endParentMs});
  }
  validateWorkloadHostCoverageV15(JSON.parse(read('host.json')),windows);const analysis=evaluateWorkloadSuiteV15(rows),saved=JSON.parse(read('analysis.json'));if(!analysis.runtimeQualified||saved.runtimeQualified!==true||saved.casesExecuted!==14||JSON.stringify(saved.rows)!==JSON.stringify(rows)||JSON.stringify(saved.pairs)!==JSON.stringify(analysis.pairs))throw Error('WORKLOAD_SUITE_ANALYSIS');return{verified:true,status:'RUNTIME_LOAD_QUALIFIED',runtimeQualified:true,acceptance:false,productionCalibrated:false};
}
