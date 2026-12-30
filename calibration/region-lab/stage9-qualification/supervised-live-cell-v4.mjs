/** V4 workload entry. No CLI or activation path. Requires an already consumed exact owner permit; supervision by the external watchdog process is mandatory. */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {performance} from 'node:perf_hooks';import {createHash} from 'node:crypto';
import {assertPhysicalLivePermit} from './live-permit.mjs';import {assertExactFamilyMapping} from './exact-family-mapping-v3.mjs';import {createPhysicalRealtimeRuntime} from './live-timer-runtime.mjs';import {createPhysicalReferenceFactory} from './reference-workload-v3.mjs';import {createLiveLoopbackProvider} from './live-loopback-provider-v3.mjs';import {collectPhysicalAsyncRoots} from './async-root-capture-v3.mjs';import {createPhysicalSystemHostProbe} from './system-host-probe.mjs';import {createHostResourceMonitor} from './host-resource-monitor.mjs';import {superviseCampaignCell} from './campaign-supervisor.mjs';import {projectFullReferenceLifecycle,compareFullLifecycle} from './lifecycle-projection-v3.mjs';
import {verifySupervisedCellBinding} from './supervised-live-cell-v3.mjs';import {watchdogLimits} from './external-watchdog-v4.mjs';
const self=fileURLToPath(import.meta.url),repository=path.resolve(path.dirname(self),'../../..'),sha=b=>createHash('sha256').update(b).digest('hex');
function same(a,b){return a&&Object.keys(a).sort().join('|')===Object.keys(b).sort().join('|')&&Object.entries(b).every(([k,v])=>a[k]===v);}
export function validateWatchdogDeclaration(packet){
  if(!packet?.externalWatchdog)throw Error('WATCHDOG_CONFIGURATION_NOT_REVIEWED');const w=packet.externalWatchdog;
  if(w.mode!=='EXTERNAL_PROCESS_WATCHDOG_V4'||!same(w.limits,watchdogLimits)||w.sameProcessTimerSubstitutes!==false||w.nativeContainmentStatus!=='NOT_QUALIFIED_PROCESS_TABLE_ONLY'||w.watchdogSelfLossBehavior!=='WORKLOAD_SELF_EXIT_SUPPLEMENTAL_ONLY_CAPACITY_HELD'||!/^[a-f0-9]{64}$/.test(w.nodeExecutableSha256??'')||!/^[a-f0-9]{64}$/.test(w.taskkillExecutableSha256??''))throw Error('WATCHDOG_CONFIGURATION_NOT_REVIEWED');return true;}
export function verifyWatchedCellBinding(args){
  const base=verifySupervisedCellBinding(args);const bytes=fs.readFileSync(path.resolve(repository,args.packetPath)),packet=JSON.parse(bytes);validateWatchdogDeclaration(packet);
  const inventory=new Map(packet.sourceInventory.map(r=>[path.resolve(repository,r.path),r.sha256])),pending=[self],seen=new Set();
  while(pending.length){const file=pending.pop();if(seen.has(file))continue;seen.add(file);if(!file.startsWith(repository+path.sep)||!inventory.has(file)||sha(fs.readFileSync(file))!==inventory.get(file))throw Error('WATCHDOG_SOURCE_UNPINNED');const code=fs.readFileSync(file,'utf8');if(/\bimport\s*\(/.test(code))throw Error('DYNAMIC_WATCHDOG_IMPORT');for(const m of code.matchAll(/\bimport\s+(?:[^;]*?\s+from\s+)?["'](\.[^"']+)["']/g))pending.push(path.resolve(path.dirname(file),m[1]));}
  return Object.freeze({...base,watchdogSourceCount:seen.size});
}
/** Reports acquisition phases to the external watchdog; it never makes ownership decisions itself. */
export function wrapProviderWithPhases(provider,endpoint){
  return Object.freeze({...provider,async prepare(args){endpoint.phase('acquiring');const owner=await provider.prepare(args);endpoint.phase('acquired');return owner;}});
}
function controlClock(){const timers=new Set();return{now:()=>performance.now(),at(at,fn){if(!Number.isFinite(at))throw Error('INVALID_CONTROL_DEADLINE');const timer=setTimeout(()=>{timers.delete(timer);fn();},Math.max(0,at-performance.now()));timers.add(timer);return()=>{clearTimeout(timer);timers.delete(timer);};},close(){for(const timer of timers)clearTimeout(timer);timers.clear();},pending:()=>timers.size};}
function artifactSink(permit,mapping,prediction){
  return result=>{permit.verify();const directory=path.join(path.dirname(permit.ledger),'cell-'+mapping.mappingSha256);fs.mkdirSync(directory);let lifecycle;
   try{const projected=projectFullReferenceLifecycle(mapping,result.reference);lifecycle=compareFullLifecycle(projected,prediction.raw,mapping);}catch(error){lifecycle={status:'inconclusive',error:error.message,acceptance:false,coverageComplete:false};}
   const payload={format:'s9-m4-supervised-cell-raw-v1',packetSha256:permit.packetSha256,runId:permit.runId,mapping,prediction,result,lifecycle,physicalProvenanceVerified:false,acceptance:false,productionCalibrated:false},bytes=Buffer.from(JSON.stringify(payload)+'\n');if(bytes.length>32*1024*1024)throw Error('CELL_ARTIFACT_BYTE_BUDGET');const file=path.join(directory,'raw.json'),fd=fs.openSync(file,'wx');try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}const digest=sha(bytes);const manifest=Buffer.from(JSON.stringify({file:'raw.json',sha256:digest,bytes:bytes.length,acceptance:false})+'\n'),mf=fs.openSync(path.join(directory,'manifest.json'),'wx');try{fs.writeFileSync(mf,manifest);fs.fsyncSync(mf);}finally{fs.closeSync(mf);}return{file,sha256:digest,lifecycleStatus:lifecycle.status};};
}
export async function runWatchedPhysicalCell({permit,packetPath,mapping,engineBinding,endpoint,signal}){
  if(typeof endpoint?.phase!=='function'||typeof endpoint?.done!=='function')throw Error('WATCHDOG_ENDPOINT_REQUIRED');
  const config=verifyWatchedCellBinding({permit,packetPath,mapping,engineBinding});
  throw Error('V4_PROCESS_TABLE_EXECUTION_DISABLED');
  const prediction=engineBinding.predict(mapping.input,mapping.plan),outer=controlClock(),clock=createPhysicalRealtimeRuntime(permit);
  let probe;
  try{probe=createPhysicalSystemHostProbe({permit,powerExecutableSha256:config.powerExecutableSha256});const host=createHostResourceMonitor({clock:outer,probe,expectedPid:process.pid}),factory=createPhysicalReferenceFactory({permit,clock,mapping,engineBinding}),provider=wrapProviderWithPhases(createLiveLoopbackProvider({permit,clock,makeWorkload:factory}),endpoint);const result=await superviseCampaignCell({plan:mapping.plan,provider,controlClock:outer,host,signal,capture:(session,abortSignal)=>{endpoint.phase('capturing');return collectPhysicalAsyncRoots(mapping.plan,session,clock,{permit,signal:abortSignal});},evidence:factory.evidence,persist:artifactSink(permit,mapping,prediction)});endpoint.done({digest:sha(Buffer.from(JSON.stringify({planSha256:result.planSha256,status:result.status,cleanupComplete:result.cleanupComplete}))),claimsCleanup:result.cleanupComplete===true&&result.capacityMayBeReleased===true});return result;}
  catch(error){endpoint.fatal();throw error;}
  finally{clock.close();outer.close();}
}
