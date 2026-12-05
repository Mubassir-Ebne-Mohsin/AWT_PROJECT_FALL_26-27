import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {MessageChannel} from 'node:worker_threads';
import path from 'node:path';
import {PgCpu1QualificationCoordinator} from '../lib/pgcpu1-qualification-coordinator-v1.mjs';
import {PgCpu1TypedOwnership} from '../lib/pgcpu1-typed-ownership-v1.mjs';
import {createPgCpu1LaunchBindings} from '../lib/pgcpu1-launch-bindings-v1.mjs';
import {PgCpu1MessageTransport,attachPgCpu1MessageEndpoint} from '../lib/pgcpu1-message-transport-v1.mjs';
import {bootPgCpu1Thread} from '../lib/pgcpu1-thread-runtime-v1.mjs';
import {createPgCpu1ManagedCluster} from '../lib/pgcpu1-managed-cluster-v1.mjs';
import {bindPgCpu1SourceClosure} from '../lib/pgcpu1-source-closure-v1.mjs';
import {qualificationPlans} from '../lib/pgcpu1-qualification-review-binding-v1.mjs';
import {PGCPU1_CHECKSUM,PGCPU1_SETTINGS,pgCpu1Hash} from '../lib/pgcpu1-spec-v1.mjs';

const roles=['node','pg-driver','worker-source','sampler-source','broker-source','broker-binary','helper-source','helper-binary'];
function sourceFixture(){const bytes=new Map(roles.map(r=>[r,Buffer.from(`file-${r}`)])),runtime={nodeSha256:pgCpu1Hash(bytes.get('node')),helperSha256:pgCpu1Hash(bytes.get('helper-binary')),version:'test',platform:'win32',arch:'x64'};
 const inventoryBytes=JSON.stringify({format:'pgcpu1-native-inventory-v1',files:roles.map(role=>({role,path:role,sha256:pgCpu1Hash(bytes.get(role))}))}),manifest=JSON.stringify({format:'pgcpu1-source-closure-v1',runtime,roots:roles,files:roles.map(p=>({path:p,sha256:pgCpu1Hash(bytes.get(p)),kind:'binary',dependencies:[]}))});
 return {bytes,runtime,inventoryBytes,inventorySha256:pgCpu1Hash(inventoryBytes),binding:bindPgCpu1SourceClosure({manifestBytes:manifest,expectedSha256:pgCpu1Hash(manifest),readBytes:p=>bytes.get(p),extractDependencies:()=>[],runtime})};}
const context={runId:'pgcpu1-bindings-test',generation:'cell-one',scopeToken:'scope-one',parentDomain:'parent',binarySha256:pgCpu1Hash(Buffer.from('file-node'))};
const token='pgcpu1-test-launch-token';
const helperProof=b=>({ok:true,exited:true,verified:true,rootExited:true,descendantsChecked:true,assignedCount:0,inBudget:true,remainingPids:[],reason:null,pid:b.pid,containerId:b.containerId,identityToken:b.identityToken});
const shutdown=()=>({exited:true,exitCode:0,inBudgetVerified:true,cleanupComplete:true,unresolvedJobIds:[],protocolFault:null,reply:{ok:true,shutdown:true,expiredBeforeOrDuringShutdown:false,inBudgetVerified:true,allVerifiedEmpty:true,unresolvedCount:0}});
class Clock {t=0;n=0;activity=0;timers=new Map();now=()=>this.t;set=(fn,ms)=>{const n=++this.n;this.timers.set(n,{fn,at:this.t+ms});return n;};clear=n=>this.timers.delete(n);
 async drive(p){let done=false,result,error;p.then(x=>{done=true;result=x;},e=>{done=true;error=e;});for(let turns=0;turns<10000&&!done;turns++){let stable=0,prior=this.activity;for(let i=0;i<100&&stable<3&&!done;i++){await new Promise(r=>setImmediate(r));if(this.activity===prior)stable++;else{stable=0;prior=this.activity;}}if(done)break;const next=[...this.timers].sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];assert(next,'No watchdog for pending operation');this.timers.delete(next[0]);this.t=next[1].at;next[1].fn();}assert(done,'Virtual work limit');if(error)throw error;return result;}}

export function fixture(options={}){const source=sourceFixture(),clock=new Clock(),ports=[],workers=[],calls=[];let threadSequence=0,helperSequence=0,ns=0n;
 class Channels {constructor(){const c=new MessageChannel();this.port1=c.port1;this.port2=c.port2;for(const p of [c.port1,c.port2]){ports.push(p);p.on('message',()=>clock.activity++);}}}
 class FakeWorker extends EventEmitter {
  constructor(entry,opts){super();this.threadId=++threadSequence;this.opts=opts;workers.push(this);calls.push('new-worker');}
  postMessage(m){queueMicrotask(()=>{try{let queries=0;this.runtime=bootPgCpu1Thread({configuration:m.configuration,port:m.port,powerPort:m.powerPort,ownerPid:400,threadId:this.threadId,readBytes:p=>source.bytes.get(p),nowNs:()=>{const t=BigInt(Math.round(clock.t*1e6));ns=t>ns?t:ns+1000n;return ns;},readMemory:()=>({availableMiB:options.lowRam?1:4096,logicalCpus:12}),createClient:({id})=>({processID:id==='c0'?1000:1001,connect:async()=>{},query:async q=>{if(q.text.startsWith('SET '))return {command:'SET'};if(q.text.startsWith('SELECT current_setting'))return {rowCount:1,rows:[{...PGCPU1_SETTINGS}]};queries++;if(options.queryDelay&&queries>2)await new Promise(r=>clock.set(r,options.queryDelay));return {rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]};},end:async()=>{}})});const ready={...this.runtime.ready};if(options.badReady)ready.threadId=99;this.emit('message',ready);}catch(e){this.emit('error',e);}});}
  async terminate(){calls.push('terminate-thread');if(options.hangTerminate&&this.threadId===1)return new Promise(()=>{});this.runtime?.server.close();this.runtime?.power?.close();const id=this.threadId;this.threadId=-1;this.emit('exit',1);assert(id>0);return 1;}
 }
 const broker={now:clock.now,timeOrigin:10000,pid:700,child:new EventEmitter(),provenance:{brokerBinarySha256:pgCpu1Hash(source.bytes.get('broker-binary')),helperBinarySha256:source.runtime.helperSha256},
  start(){calls.push('broker-start');},async hello(sessionId){return {brokerPid:this.pid,sessionId,protocolVersion:6,brokerVersion:5};},
  async setCleanupCutoff({cleanupDeadlineEpochMs}){calls.push('cutoff');this.lockedCleanupDeadlineParentMs=cleanupDeadlineEpochMs-this.timeOrigin;return {ok:true,expiredBeforeReceipt:false,cutoffBoundByParent:true,brokerCutoffTicks:50000,brokerNowTicks:100};},
  async launchContainedQuery(o){calls.push('power-helper');const b={scopeId:o.scopeId,containerId:`job-${++helperSequence}`,pid:2000+helperSequence,identityToken:`helper-token-${helperSequence}`,role:o.role,generation:o.generation,state:'suspended'};await o.onPreResume(b);o.onChunk('stdout','Online\r\n');if(options.oversizedPower)o.onChunk('stdout','x'.repeat(1025));return {...b,treeBounded:true,preExecutionBound:true,survivesWorkerTermination:true,completion:Promise.resolve({exitCode:0,outputBudgetExceeded:false,protocolFault:false}),verifyExited:async()=>helperProof(b),terminateOwnedTree:async()=>({ok:true})};},
  async shutdown(){calls.push('broker-stop');this.child.emit('exit',0);return shutdown();}}
 const pgIdentity={kind:'managed-postgres',runId:context.runId,launchToken:token,generation:context.generation,scopeToken:context.scopeToken,dataDir:'C:/private/run/data',postmasterPid:800,ownerSha256:'d'.repeat(64),database:{host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1'}};
 const cluster={identity:pgIdentity,async stop({cutoffParentMs}){calls.push('pg-stop');if(options.pgStopFails)throw Error('pg stop');return {kind:'pg-control-stop',...pgIdentity,kind:'pg-control-stop',cutoffParentMs,ownerMarkerVerified:true,startupConfirmed:true,stopped:true,pidFileAbsent:true,listenerAbsent:true};}};
 const deps=createPgCpu1LaunchBindings({mode:'source-engineering',context,ownerPid:400,launchToken:token,broker,cluster,binding:source.binding,inventoryBytes:source.inventoryBytes,inventorySha256:source.inventorySha256,readBytes:p=>source.bytes.get(p),entryPath:'worker-source',entrySha256:pgCpu1Hash(source.bytes.get('worker-source')),brokerSha256:pgCpu1Hash(source.bytes.get('broker-binary')),rootIds:(options.plan??[{id:'r0'}]).map(r=>r.id),now:clock.now,WorkerClass:FakeWorker,MessageChannelClass:Channels,setTimer:clock.set,clearTimer:clock.clear,verifyBinding:async b=>({stable:true,manifestSha256:b.manifestSha256})});
 const coordinator=new PgCpu1QualificationCoordinator({mode:'source-engineering',context,plan:options.plan??[{id:'r0',scheduledMs:0,cohort:'warmup'}],binding:source.binding,dependencies:deps,now:clock.now,setTimer:clock.set,clearTimer:clock.clear});
 return {source,clock,workers,calls,broker,cluster,deps,coordinator,dispose:()=>ports.forEach(p=>p.close())};
}



let templatePromise;
export function template(){if(!templatePromise)templatePromise=(async()=>{const f=fixture();try{return await f.clock.drive(f.coordinator.run());}finally{f.dispose();}})();return templatePromise;}
export function fabricateCell(base,plan,index){
 // Explicit engineering evidence fabrication from a genuine injected-fake
 // collector shape. Not a physical measurement or calibration input.
 const a=JSON.parse(JSON.stringify(base).replaceAll('pgcpu1-bindings-test','pgcpu1-nine-source-test').replaceAll('cell-one',plan.cellId).replaceAll('scope-one',`scope-${index}`));
 const setup=a.raw.filter(x=>x.request.role==='worker'&&!['query','end'].includes(x.request.op)).sort((a,b)=>a.request.requestId-b.request.requestId),ends=a.raw.filter(x=>x.request.role==='worker'&&x.request.op==='end'),sampler=a.raw.filter(x=>x.request.role==='sampler'),query=base.raw.find(x=>x.request.op==='query'),traces=[],roots=[],items=[],records=[];
 let requestId=0,next=0,lastDispatch=0,lastRemote=0;const ready=[0,0],counts=[0,0],E=a.exposureStartParentMs;
 function add(item,received){item.request.requestId=++requestId;item.reply.requestId=requestId;item.reply.remoteSequence=requestId;records.push({requestId,op:item.request.op,parentSentMs:item.request.parentSentMs,deadlineParentMs:item.request.deadlineParentMs,requestSha256:pgCpu1Hash(JSON.stringify(item.request)),responseSha256:pgCpu1Hash(JSON.stringify(item.reply)),parentReceivedMs:received,status:'complete'});items.push(item);lastRemote=item.reply.remoteSentMs;}
 for(const item of setup)add(item,item.request.parentSentMs);
 for(let i=0;i<plan.roots.length;i++){
  const p=plan.roots[i],offered=E+p.scheduledMs;let dispatch=Math.max(offered,lastDispatch),c=[next,1-next].find(c=>ready[c]<=dispatch);if(c===undefined){dispatch=Math.min(...ready);c=[next,1-next].find(c=>ready[c]<=dispatch);}lastDispatch=dispatch;next=1-c;ready[c]=dispatch+2;
  const item=structuredClone(query),q=item.request,w=item.reply,clientId=`c${c}`,backendPid=1000+c,t=100+i*4,jobId=`job-${p.id}`;
  Object.assign(q,a.context,{role:'worker',remoteDomain:'worker-clock',parentSentMs:dispatch,deadlineParentMs:dispatch+2500,payload:{clientId,backendPid,rootId:p.id,jobId}});
  const trace={clientId,backendPid,rootId:p.id,jobId,clockDomain:'worker-clock',sequence:++counts[c],enqueuedMs:t,reserveBeginMs:t+.125,reserveEndMs:t+.25,queryBeginMs:t+.375,queryEndMs:t+1.375,releaseBeginMs:t+1.5,releaseEndMs:t+1.625,querySettled:true,clockCaptureComplete:true,outcome:'success'};
  Object.assign(w,a.context,{role:'worker',remoteDomain:'worker-clock',remoteReceivedMs:t,remoteSentMs:t+1.75,payload:{clientId,backendPid,result:{rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]},trace}});add(item,ready[c]);traces.push(trace);
  roots.push({...p,offeredParentMs:offered,deadlineParentMs:offered+1000,admitted:true,clientOutcome:'success',clientTerminalParentMs:ready[c],clientId,jobId,rawOutcome:'success',rawSettledParentMs:ready[c],sendLatenessMs:0});
 }
 for(const item of ends){item.reply.remoteReceivedMs=lastRemote+1;item.reply.remoteSentMs=lastRemote+2;add(item,item.request.parentSentMs);}
 const received=new Map(records.map(r=>[r.requestId,r.parentReceivedMs]));a.raw=[...items,...sampler].sort((a,b)=>(a.request.role==='worker'?received.get(a.request.requestId):base.samples[a.request.payload.tick].parentUpperMs)-(b.request.role==='worker'?received.get(b.request.requestId):base.samples[b.request.payload.tick].parentUpperMs));
 a.roots=roots;a.worker.traces=traces;a.worker.wire.records=records;for(const c of a.worker.clients){const i=c.id==='c0'?0:1;c.sequence=counts[i];c.lastReleaseEnd=traces.filter(t=>t.clientId===c.id).at(-1)?.releaseEndMs??0;}
 a.lifecycle.jobs=roots.map(r=>({clientId:r.clientId,jobId:r.jobId,sourceOutcome:'success',sourceSettledMs:r.rawSettledParentMs,wrapperOutcome:'success'}));a.drainCheckpoint.roots=roots.map(r=>({id:r.id,admitted:true,clientOutcome:'success',rawOutcome:'success',rawSettledParentMs:r.rawSettledParentMs}));
 const registration={format:'pgcpu1-windowed-cell-registration-v1',context:a.context,manifestSha256:a.manifestSha256,cellId:plan.cellId,seed:plan.seed,rps:plan.rps,plan:plan.roots};return {artifact:a,registration};
}
export async function fakeCampaign(){
 const base=await template(),plans=qualificationPlans();let cachedIndex=-1,cached;
 function get(i){if(cachedIndex!==i){const x=fabricateCell(base,plans[i],i);cachedIndex=i;cached={artifactBytes:Buffer.from(JSON.stringify(x.artifact)),registrationBytes:Buffer.from(JSON.stringify(x.registration))};}return cached;}
 const cells=plans.map((p,i)=>{const b=get(i);return {cellId:p.cellId,seed:p.seed,rps:p.rps,repetition:p.repetition,artifact:{path:`cell-${i}.json`,sha256:pgCpu1Hash(b.artifactBytes)},registration:{path:`reg-${i}.json`,sha256:pgCpu1Hash(b.registrationBytes)}};});cached=null;cachedIndex=-1;
 const manifest={format:'pgcpu1-nine-cell-analysis-manifest-v1',runId:'pgcpu1-nine-source-test',methodSha256:'7b78939a3880986d4b13809f0fc1e7f9001ef22044e75ec5b2e15fa87c04032b',sourceManifestSha256:base.manifestSha256,cells};
 return {manifest,manifestBytes:Buffer.from(JSON.stringify(manifest)),get,readBytes:p=>{const i=Number(p.match(/\d+/)[0]);return p.startsWith('cell-')?get(i).artifactBytes:get(i).registrationBytes;}};
}
