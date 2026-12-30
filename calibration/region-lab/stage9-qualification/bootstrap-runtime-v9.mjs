/** Real entry is receipt gated. No native execution on import or packet verification. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {performance} from 'node:perf_hooks';
import {spawn} from 'node:child_process';
import {loadBootstrapPermitV9,consumeBootstrapPermitV9,assertConsumedBootstrapV9,readPinnedV9,hashV9,bootstrapLimitsV9,verifyBootstrapPacketV9} from './bootstrap-permit-v9.mjs';
import {createPhysicalSpawnerV9} from './private-spawner-v9.mjs';
import {runBootstrapCaseV9,analyzeBootstrapCasesV9} from './bootstrap-qualification-v9.mjs';
export const parentClockV9=Object.freeze({now:()=>performance.now(),at(t,fn){const timer=setTimeout(fn,Math.max(0,t-performance.now()));return()=>clearTimeout(timer);}});
async function powerQuery(token){
  const {packet}=assertConsumedBootstrapV9(token,'PHYSICAL');readPinnedV9(packet.power);
  return new Promise((resolve,reject)=>{
    let child,out='',err='',fault=null,timer,killTimer,endedOut=false,endedErr=false,exited=null;
    const fail=reason=>{fault??=reason;if(child&&!exited)child.kill('SIGKILL');killTimer??=setTimeout(()=>reject(Error('POWER_HELPER_JOIN_UNCONFIRMED')),bootstrapLimitsV9.cleanupMs);};
    timer=setTimeout(()=>fail('POWER_QUERY_TIMEOUT'),bootstrapLimitsV9.powerMs);
    try{
      child=spawn(packet.power.path,[],{shell:false,windowsHide:true,detached:false,stdio:['ignore','pipe','pipe'],env:{...packet.profiles[0].environment}});
      child.stdout.on('data',b=>{out+=b.toString('utf8');if(out.length>64)fail('POWER_STDOUT_LIMIT');});
      child.stderr.on('data',b=>{err+=b.toString('utf8');if(err.length>256)fail('POWER_STDERR_LIMIT');});
      child.stdout.on('end',()=>{endedOut=true;});child.stderr.on('end',()=>{endedErr=true;});
      for(const e of [child,child.stdout,child.stderr])e.on('error',e=>fail('POWER_IO:'+e.message));
      child.on('exit',(code,signal)=>{exited={code,signal};});
      child.on('close',()=>{clearTimeout(timer);clearTimeout(killTimer);if(fault||!endedOut||!endedErr||exited?.code!==0||exited.signal!==null||err!==''||out!=='Online\n')reject(Error(fault??'AC_POWER_REQUIRED'));else resolve({online:true,observedParentMs:performance.now(),raw:out,exit:exited,streamsJoined:true});});
    }catch(e){clearTimeout(timer);clearTimeout(killTimer);reject(e);}
  });
}
function resourceSnapshot(){return{observedParentMs:performance.now(),availableMiB:os.freemem()/1048576,cpus:os.availableParallelism()};}
function eligible(r){return r.availableMiB>=bootstrapLimitsV9.availableMiB&&r.cpus>=bootstrapLimitsV9.cpus;}
export async function runAuthorizedBootstrapV9(config){
  if(process.platform!=='win32'||process.arch!=='x64'||process.version!=='v24.14.1')throw Error('PINNED_WINDOWS_NODE_REQUIRED');
  const permit=loadBootstrapPermitV9({...config,mode:'PHYSICAL'});
  const token=consumeBootstrapPermitV9(permit),s=assertConsumedBootstrapV9(token,'PHYSICAL');
  const cases=[],host=[],power=[],owned=[];let failure=null,deadline=performance.now()+bootstrapLimitsV9.screenMs,active=null,resourceFault=false,powerFault=null,powerPending=null;
  const save=(name,value)=>fs.writeFileSync(path.join(s.directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  save('registration.json',{packetSha256:s.packetSha256,packet:s.packet,mode:'PHYSICAL',attemptConsumedBeforePreflight:true});
  const resourceTimer=setInterval(()=>{const r=resourceSnapshot();host.push(r);if(!eligible(r)||performance.now()>deadline){resourceFault=true;active?.reconcile().catch(()=>{});}},100);
  const powerTimer=setInterval(()=>{if(!powerPending){powerPending=powerQuery(token).then(p=>power.push(p),e=>{powerFault=e.message;active?.reconcile().catch(()=>{});}).finally(()=>{powerPending=null;});}},1000);
  try{
    readPinnedV9(s.packet.node);if(process.execPath!==s.packet.node.path)throw Error('NODE_PATH_CHANGED');
    for(let index=0;index<s.packet.cases.length;index++){
      const r=resourceSnapshot();host.push(r);if(!eligible(r)||resourceFault||powerFault||performance.now()>=deadline)throw Error('HOST_GATE');
      power.push(await powerQuery(token));
      const spawner=createPhysicalSpawnerV9({permit:token,index,clock:parentClockV9,publishOwned:o=>{owned.push(o);active=o;}});
      const c=await runBootstrapCaseV9({name:s.packet.cases[index],spawner,clock:parentClockV9,publishOwned(){}});cases.push(c);save('case-'+index+'.json',c);active=null;
      power.push(await powerQuery(token));if(!c.passed||resourceFault||powerFault)throw Error(c.error??powerFault??'CASE_OR_RESOURCE_FAILURE');
    }
  }catch(e){failure=e.message;}
  finally{clearInterval(resourceTimer);clearInterval(powerTimer);if(powerPending)await powerPending;for(const o of owned)await o.reconcile();}
  const analysis=analyzeBootstrapCasesV9(cases);if(failure||resourceFault||powerFault){analysis.status='FAILED';analysis.bootstrapScreenPassed=false;analysis.reasons.push(failure??powerFault??'RESOURCE_GATE');}
  save('host.json',{host,power,resourceFault,powerFault,powerObservation:'PRE_POST_AND_1000MS_SAMPLED_NOT_CONTINUOUS',failure});save('analysis.json',analysis);
  const names=fs.readdirSync(s.directory).filter(n=>n.endsWith('.json')).sort();
  save('artifacts.json',{format:'S9_M4_BOOTSTRAP_V9_ARTIFACTS',packetSha256:s.packetSha256,files:names.map(name=>({name,sha256:hashV9(fs.readFileSync(path.join(s.directory,name)))}))});
  return {directory:s.directory,...analysis};
}
export function verifyBootstrapRunV9(directory){
  const manifest=JSON.parse(fs.readFileSync(path.join(directory,'artifacts.json'))),names=new Set();
  for(const f of manifest.files){if(!/^[a-z0-9-]+\.json$/.test(f.name)||names.has(f.name))throw Error('ARTIFACT_PATH');names.add(f.name);if(hashV9(fs.readFileSync(path.join(directory,f.name)))!==f.sha256)throw Error('ARTIFACT_CHANGED:'+f.name);}
  for(const n of ['attempt.json','registration.json','host.json','analysis.json'])if(!names.has(n))throw Error('ARTIFACT_MISSING');
  const registration=JSON.parse(fs.readFileSync(path.join(directory,'registration.json'))),attempt=JSON.parse(fs.readFileSync(path.join(directory,'attempt.json')));
  verifyBootstrapPacketV9(registration.packet);if(hashV9(JSON.stringify(registration.packet,null,2)+'\n')!==registration.packetSha256)throw Error('REGISTRATION_PACKET_HASH');
  if(registration.mode!=='PHYSICAL'||registration.packet.runId!==attempt.runId||registration.packetSha256!==manifest.packetSha256||attempt.packetSha256!==manifest.packetSha256||attempt.attemptConsumed!==true||attempt.mode!=='PHYSICAL')throw Error('RUN_LINEAGE');
  const cases=[...names].filter(n=>/^case-\d\.json$/.test(n)).sort().map(n=>JSON.parse(fs.readFileSync(path.join(directory,n))));
  for(const [i,c]of cases.entries()){
    const p=registration.packet.profiles[i];if(!p||c.runId!==p.runId||c.processEvidence?.mode!=='PHYSICAL_CAPTURE_NOT_QUALIFIED'||c.processEvidence?.identityProvenance!=='PINNED_SHIM_SELF_ATTESTATION_OVER_PRIVATE_STDOUT_MATCHED_TO_HELD_CHILD_PID')throw Error('CASE_PHYSICAL_LINEAGE');
  }
  const analysis=analyzeBootstrapCasesV9(cases),host=JSON.parse(fs.readFileSync(path.join(directory,'host.json'))),saved=JSON.parse(fs.readFileSync(path.join(directory,'analysis.json')));
  if(host.failure||host.resourceFault||host.powerFault||!host.host.length||host.host.some(r=>!eligible(r))||host.power.length<10||host.power.some(p=>p.online!==true||p.streamsJoined!==true))analysis.bootstrapScreenPassed=false;
  if(saved.bootstrapScreenPassed!==analysis.bootstrapScreenPassed)throw Error('ANALYSIS_DISAGREEMENT');
  return{verified:true,...analysis};
}
