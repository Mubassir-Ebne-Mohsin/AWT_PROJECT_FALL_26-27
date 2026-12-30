/** Receipt-gated real runtime and shared injected supervisor. Import/verification cannot start processes. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {performance} from 'node:perf_hooks';import {spawn} from 'node:child_process';
import {loadBootstrapPermitV10,consumeBootstrapPermitV10,assertConsumedBootstrapV10,readPinnedV10,hashV10,bootstrapLimitsV10,verifyBootstrapPacketV10} from './bootstrap-permit-v10.mjs';
import {buildPrivateProfileV8} from './windows-private-profile-v8.mjs';
import {createPhysicalSpawnerV10} from './private-spawner-v10.mjs';
import {runBootstrapCaseV10,analyzeBootstrapCasesV10} from './bootstrap-qualification-v10.mjs';
import {createBootstrapHostGateV10,validateHostCoverageV10} from './bootstrap-host-gate-v10.mjs';
import {validateBootstrapCaseSetV10} from './bootstrap-evidence-v10.mjs';
export const parentClockV10=Object.freeze({now:()=>performance.now(),at(t,fn){const x=setTimeout(fn,Math.max(0,t-performance.now()));return()=>clearTimeout(x);}});
export async function runInjectedBootstrapSupervisorV10(deps){const r=await supervise(deps);return{...r,scope:'INJECTED_SUPERVISOR_NOT_PHYSICAL',acceptance:false};}
async function supervise({packet,clock,snapshot,powerQuery,makeSpawner,runCase=runBootstrapCaseV10,every,stopEvery,persistCase=()=>{}}){
  let active=null,pending=null,index=-1,failure=null;const owned=[],cases=[];
  const gate=createBootstrapHostGateV10({clock,snapshot,onFailure(){active?.reconcile().catch(()=>{});}});
  async function power(phase,caseIndex){
    if(pending)await pending;gate.assertResources();
    const p=Promise.resolve().then(()=>{gate.assertResources();return powerQuery({assertResources:()=>gate.assertResources()});});pending=p;
    try{const value=await p;gate.observePower({...value,phase,caseIndex});gate.assertResources();return value;}
    catch(e){gate.fail('POWER_CHECK:'+e.message);throw e;}finally{if(pending===p)pending=null;}
  }
  const resourceTimer=every(()=>gate.resource(),100);
  const powerTimer=every(()=>{if(!pending)power('poll',index).catch(()=>{});},1000);
  try{
    for(index=0;index<packet.cases.length;index++){
      gate.assertResources();await power('pre',index);gate.assertLaunch();
      const spawner=makeSpawner({index,assertLaunch:()=>gate.assertLaunch()});active=spawner;owned.push(spawner);
      gate.assertLaunch();const c=await runCase({name:packet.cases[index],spawner,clock,publishOwned(){}});cases.push(c);persistCase(index,c);active=null;
      gate.assertResources();await power('post',index);gate.assertLaunch();if(!c.passed)throw Error(c.error??'CASE_FAILED');
    }
  }catch(e){failure=e.message;gate.fail(failure);}
  finally{stopEvery(resourceTimer);stopEvery(powerTimer);if(pending)try{await pending;}catch(e){failure??=e.message;}for(const s of owned){const j=await s.reconcile();if(j.joined!==true){failure??='PROCESS_JOIN_UNCONFIRMED';gate.fail(failure);}}gate.resource();}
  const host=gate.evidence();failure??=host.failure;
  const analysis=analyzeBootstrapCasesV10(cases);
  if(!failure)try{validateHostCoverageV10(host,cases);}catch(e){failure=e.message;}
  if(failure){analysis.status='FAILED';analysis.bootstrapScreenPassed=false;analysis.reasons.push(failure);}
  return{cases,host,analysis,failure};
}
async function powerQuery(token,assertResources){
  const {packet}=assertConsumedBootstrapV10(token,'PHYSICAL');readPinnedV10(packet.power);
  const startParentMs=performance.now();
  return new Promise((resolve,reject)=>{
    let child,out='',err='',fault=null,timer,joinTimer,endedOut=false,endedErr=false,exit=null,killRequested=false;
    const fail=reason=>{fault??=reason;if(child&&!exit&&!killRequested){killRequested=true;try{if(child.kill('SIGKILL')!==true)fault='POWER_TERMINATION_UNCONFIRMED';}catch{fault='POWER_TERMINATION_FAILED';}}joinTimer??=setTimeout(()=>reject(Error('POWER_HELPER_JOIN_UNCONFIRMED')),bootstrapLimitsV10.cleanupMs);};
    timer=setTimeout(()=>fail('POWER_QUERY_TIMEOUT'),bootstrapLimitsV10.powerMs);
    try{
      if(typeof assertResources!=='function')throw Error('POWER_LAUNCH_GUARD_REQUIRED');assertResources();
      child=spawn(packet.power.path,[],{shell:false,windowsHide:true,detached:false,stdio:['ignore','pipe','pipe'],env:{...packet.profiles[0].environment}});
      child.stdout.on('data',b=>{if(out.length+b.length>64)return fail('POWER_STDOUT_LIMIT');out+=b.toString('utf8');});
      child.stderr.on('data',b=>{if(err.length+b.length>256)return fail('POWER_STDERR_LIMIT');err+=b.toString('utf8');});
      child.stdout.on('end',()=>{endedOut=true;});child.stderr.on('end',()=>{endedErr=true;});
      for(const x of [child,child.stdout,child.stderr])x.on('error',e=>fail('POWER_IO:'+e.message));
      child.on('exit',(code,signal)=>{exit={code,signal};});
      child.on('close',()=>{clearTimeout(timer);clearTimeout(joinTimer);const endParentMs=performance.now();if(fault||!endedOut||!endedErr||exit?.code!==0||exit.signal!==null||err||out!=='Online\n'||endParentMs-startParentMs>bootstrapLimitsV10.powerMs)reject(Error(fault??'AC_POWER_REQUIRED'));else resolve({online:true,startParentMs,endParentMs,observedParentMs:endParentMs,raw:out,exit,streamsJoined:true});});
    }catch(e){clearTimeout(timer);if(child)fail('POWER_SPAWN_OR_BIND:'+e.message);else reject(e);}
  });
}
export async function runAuthorizedBootstrapV10(config){
  if(process.platform!=='win32'||process.arch!=='x64'||process.version!=='v24.14.1')throw Error('PINNED_WINDOWS_NODE_REQUIRED');
  const permit=loadBootstrapPermitV10({...config,mode:'PHYSICAL'}),token=consumeBootstrapPermitV10(permit),s=assertConsumedBootstrapV10(token,'PHYSICAL');
  const save=(n,v)=>fs.writeFileSync(path.join(s.directory,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
  fs.writeFileSync(path.join(s.directory,'receipt.json'),Buffer.from(s.receiptBytes,'base64'),{flag:'wx'});
  save('registration.json',{format:'S9_M4_BOOTSTRAP_V10_REGISTRATION',packetSha256:s.packetSha256,receiptSha256:s.receiptSha256,packet:s.packet,mode:'PHYSICAL',attemptConsumedBeforePreflight:true});
  readPinnedV10(s.packet.node);if(process.execPath!==s.packet.node.path)throw Error('NODE_PATH_CHANGED');
  const result=await supervise({packet:s.packet,clock:parentClockV10,snapshot:()=>({availableMiB:os.freemem()/1048576,cpus:os.availableParallelism()}),powerQuery:({assertResources})=>powerQuery(token,assertResources),
    makeSpawner:({index,assertLaunch})=>createPhysicalSpawnerV10({permit:token,index,clock:parentClockV10,publishOwned(){},assertLaunch}),every:setInterval,stopEvery:clearInterval,persistCase:(i,c)=>save('case-'+i+'.json',c)});
  if(result.analysis.bootstrapScreenPassed)try{validateBootstrapCaseSetV10(result.cases,s.packet.profiles.map(buildPrivateProfileV8),'PHYSICAL_CAPTURE_NOT_QUALIFIED');}catch(e){result.analysis.status='FAILED';result.analysis.bootstrapScreenPassed=false;result.analysis.reasons.push(e.message);}
  save('host.json',result.host);save('analysis.json',result.analysis);
  const files=fs.readdirSync(s.directory).filter(n=>n.endsWith('.json')).sort().map(name=>({name,sha256:hashV10(fs.readFileSync(path.join(s.directory,name)))}));
  save('artifacts.json',{format:'S9_M4_BOOTSTRAP_V10_ARTIFACTS',packetSha256:s.packetSha256,files});return{directory:s.directory,...result.analysis};
}
export function verifyBootstrapRunV10(directory){return verifyRecords(n=>fs.readFileSync(path.join(directory,n)),()=>fs.readdirSync(directory));}
// Unit-fixture seam: modeled ACTIVE/PHYSICAL records stay in memory; this never returns physical verification.
export function verifyInjectedBootstrapRecordsV10(records){
  const result=verifyRecords(n=>{if(!records.has(n))throw Error('ARTIFACT_MISSING');return records.get(n);},()=>[...records.keys()]);
  return{...result,verified:false,verifiedOffline:true,bootstrapScreenPassed:false,status:'OFFLINE_RECORD_CONSISTENCY_ONLY'};
}
function verifyRecords(read,list){
  const manifest=JSON.parse(read('artifacts.json')),names=new Set();
  if(manifest.format!=='S9_M4_BOOTSTRAP_V10_ARTIFACTS'||!Array.isArray(manifest.files))throw Error('ARTIFACT_FORMAT');
  for(const f of manifest.files){if(!/^[a-z0-9-]+\.json$/.test(f.name)||names.has(f.name))throw Error('ARTIFACT_PATH');names.add(f.name);if(hashV10(read(f.name))!==f.sha256)throw Error('ARTIFACT_CHANGED');}
  const required=['attempt.json','receipt.json','registration.json','host.json','analysis.json',...Array.from({length:5},(_,i)=>'case-'+i+'.json')];
  if(names.size!==required.length||required.some(n=>!names.has(n))||list().filter(n=>n.endsWith('.json')&&n!=='artifacts.json').some(n=>!names.has(n)))throw Error('ARTIFACT_SET');
  const attempt=JSON.parse(read('attempt.json')),receipt=JSON.parse(read('receipt.json')),registration=JSON.parse(read('registration.json'));
  if(attempt.format!=='S9_M4_BOOTSTRAP_V10_ATTEMPT'||attempt.mode!=='PHYSICAL'||attempt.attempt!==1||attempt.attemptConsumed!==true||!Number.isFinite(Date.parse(attempt.startedUtc)))throw Error('ATTEMPT_LINEAGE');
  const packet=registration.packet;verifyBootstrapPacketV10(packet);
  const packetHash=hashV10(JSON.stringify(packet,null,2)+'\n'),receiptHash=hashV10(read('receipt.json'));
  if(registration.format!=='S9_M4_BOOTSTRAP_V10_REGISTRATION'||registration.mode!=='PHYSICAL'||registration.attemptConsumedBeforePreflight!==true||[attempt,registration,manifest,receipt].some(x=>x.packetSha256!==packetHash)||attempt.runId!==packet.runId||receipt.runId!==packet.runId||attempt.receiptSha256!==receiptHash||registration.receiptSha256!==receiptHash)throw Error('REGISTRATION_RECEIPT_BINDING');
  if(receipt.format!=='S9_M4_BOOTSTRAP_V10_OWNER_RECEIPT'||receipt.status!=='ACTIVE'||receipt.mode!=='PHYSICAL'||receipt.attemptsAuthorized!==1||receipt.automaticRetry!==false||receipt.rebuild!==false||receipt.workloadLaunch!==false||typeof receipt.ownerAuthorization!=='string'||receipt.ownerAuthorization.trim().length<20)throw Error('OWNER_RECEIPT_LINEAGE');
  const cases=Array.from({length:5},(_,i)=>JSON.parse(read('case-'+i+'.json')));
  const analysis=validateBootstrapCaseSetV10(cases,packet.profiles.map(buildPrivateProfileV8),'PHYSICAL_CAPTURE_NOT_QUALIFIED');validateHostCoverageV10(JSON.parse(read('host.json')),cases);
  if(JSON.stringify(JSON.parse(read('analysis.json')))!==JSON.stringify(analysis))throw Error('ANALYSIS_DISAGREEMENT');
  return{verified:true,...analysis};
}
