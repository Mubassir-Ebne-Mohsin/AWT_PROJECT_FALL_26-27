import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/';
const mod=async f=>import(pathToFileURL(root+f).href);
const {TimingBrokerSessionV4,ResourceBrokerProxyV4}=await mod('calibration/region-lab/lib/timing-r1-integration-v4.mjs');
const {Win32JobBrokerClientV2}=await mod('calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs');
const {createOwnedChildScopeV3}=await mod('calibration/region-lab/lib/timing-r1-native-v3.mjs');
const {powerQuerySpec}=await mod('calibration/region-lab/lib/timing-r1-host-sampler.mjs');
const {MessageChannel}=await import('node:worker_threads');
const read=f=>JSON.parse(fs.readFileSync(root+f,'utf8'));
const receipt=read('calibration/region-lab/approval.timing-feasibility-r1.json');
const containmentReceipt=read('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json');
const proof={ok:true,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]};
const results=[];
for(const role of ['parent','worker'])for(const field of ['containerId','pid','identityToken']){
 let session;const calls=[];
 const broker=Object.create(Win32JobBrokerClientV2.prototype);
 Object.assign(broker,{now:()=>0,timeOrigin:0,pid:999,start(){},async hello(){return{ok:true};},
 async launch(){calls.push('launch');return{ok:true,state:'suspended',jobId:'job-original',pid:12345,identityToken:'token-original',preExecutionBound:true,survivesWorkerTermination:true};},
 async resume(){const e=session.coordinator.containers.get('shared');assert.ok(e);session.coordinator.containers.set('shared',{...e,[field]:field==='pid'?54321:'replacement'});calls.push('replace-'+field);return{ok:false,reason:'SYNTHETIC_RESUME_REFUSED'};},
 async terminate(id){calls.push('terminate:'+id);return{ok:true,inBudget:true};},async verify(id){calls.push('verify:'+id);return{...proof};},
 computeRemainingBudget(){return{cutoffExpired:false};},async setCleanupCutoff(){return{ok:true};},async shutdown(){return{ok:true,inBudgetVerified:true};},destroyStdinForEof(){}
 });
 session=new TimingBrokerSessionV4({receipt,containmentReceipt,kind:'synthetic',generation:'codex-cp1',brokerFactory:()=>broker});
 await session.start();let proxy;
 try{
 const spec=powerQuerySpec(process.env.SystemRoot??'C:/Windows');
 if(role==='worker'){
 const{port1,port2}=new MessageChannel();session.attachWorkerPort(port1);proxy=new ResourceBrokerProxyV4({port:port2});
 await assert.rejects(proxy.launchContained(spec,null,{scopeId:'shared'}),/SYNTHETIC_RESUME_REFUSED/);
 }else await assert.rejects(createOwnedChildScopeV3(spec,()=>{},{kind:'synthetic',receipt,synthetic:true,scopeId:'shared',platform:'win32',systemRoot:process.env.SystemRoot??'C:/Windows',containment:session.backend,coordinator:session.coordinator}),/SYNTHETIC_RESUME_REFUSED/);
 assert.equal(session.coordinator.unresolvedCount(),1);
 assert.equal(session.coordinator.containers.get('shared')[field],field==='pid'?54321:'replacement');
 proxy?.close();const closed=await session.close();assert.equal(closed.cleanupComplete,false);assert.equal(closed.unresolvedContainers,1);
 results.push({role,field,calls,passed:true});
 }finally{proxy?.close();await session.close();}
}
const output=new URL('./checkpoint1-independent-probes.json',import.meta.url);
fs.writeFileSync(output,JSON.stringify({kind:'synthetic-only identity replacement adversarial probes',nativeWorkloads:false,results},null,2),{flag:'wx'});
console.log(JSON.stringify({passed:results.length,nativeWorkloads:false}));
