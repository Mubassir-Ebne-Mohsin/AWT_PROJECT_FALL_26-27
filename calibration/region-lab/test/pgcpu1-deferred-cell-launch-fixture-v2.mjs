import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {MessageChannel} from 'node:worker_threads';
import path from 'node:path';
import {PgCpu1ObservedQualificationCoordinator} from '../lib/pgcpu1-observed-coordinator-v1.mjs';
import {PgCpu1TypedOwnership} from '../lib/pgcpu1-typed-ownership-v1.mjs';
import {createPgCpu1EarlyObservedLaunch} from '../lib/pgcpu1-early-observed-launch-v2.mjs';
import {authorityFixture} from './pgcpu1-authority-fixture-v1.mjs';
import {consumePgCpu1Attempt,beginPgCpu1Cell,verifyPgCpu1TestChildTicket,finishPgCpu1Cell,pgCpu1CellInput,pgCpu1ChildRevocationBuffer,pgCpu1CellWorkspace,abortPgCpu1Authority} from '../lib/pgcpu1-execution-authority-v1.mjs';
import {PgCpu1MessageTransport,attachPgCpu1MessageEndpoint} from '../lib/pgcpu1-message-transport-v1.mjs';
import {bootPgCpu1Thread} from '../lib/pgcpu1-thread-runtime-v1.mjs';
import {createPgCpu1AuthorizedCluster} from '../lib/pgcpu1-authorized-cluster-v1.mjs';
import {bindPgCpu1SourceClosure} from '../lib/pgcpu1-source-closure-v1.mjs';
import {mapPgCpu1TypedQualification} from '../lib/pgcpu1-typed-qualification-map-v1.mjs';
import {PGCPU1_CHECKSUM,PGCPU1_SETTINGS,pgCpu1Hash} from '../lib/pgcpu1-spec-v1.mjs';

const roles=['node','pg-driver','worker-source','sampler-source','broker-source','broker-binary','helper-source','helper-binary'];
export function observationLaunchSourceFixture(){const bytes=new Map(roles.map(r=>[r,Buffer.from(`file-${r}`)])),runtime={nodeSha256:pgCpu1Hash(bytes.get('node')),helperSha256:pgCpu1Hash(bytes.get('helper-binary')),version:'test',platform:'win32',arch:'x64'};
 const bootstrapPath=path.resolve('C:/pgcpu1-test/fixture/bootstrap.mjs'),bootstrapBytes=Buffer.from('export const bootstrap=1;');bytes.set(bootstrapPath,bootstrapBytes);
 const inventoryBytes=JSON.stringify({format:'pgcpu1-native-inventory-v1',files:roles.map(role=>({role,path:role,sha256:pgCpu1Hash(bytes.get(role))}))}),manifest=JSON.stringify({format:'pgcpu1-source-closure-v1',runtime,roots:[...roles,bootstrapPath],files:[...roles.map(p=>({path:p,sha256:pgCpu1Hash(bytes.get(p)),kind:'binary',dependencies:[]})),{path:bootstrapPath,sha256:pgCpu1Hash(bootstrapBytes),kind:'source',dependencies:[],eagerDependencies:[]}]});
 return {bytes,runtime,manifestBytes:manifest,inventoryBytes,inventorySha256:pgCpu1Hash(inventoryBytes),binding:bindPgCpu1SourceClosure({manifestBytes:manifest,expectedSha256:pgCpu1Hash(manifest),readBytes:p=>bytes.get(p),extractDependencies:()=>[],runtime})};}
const unusedContext={runId:'pgcpu1-bindings-test',generation:'cell-one',scopeToken:'scope-one',parentDomain:'parent',binarySha256:pgCpu1Hash(Buffer.from('file-node'))};

const helperProof=b=>({ok:true,exited:true,verified:true,rootExited:true,descendantsChecked:true,assignedCount:0,inBudget:true,remainingPids:[],reason:null,pid:b.pid,containerId:b.containerId,identityToken:b.identityToken});
const shutdown=()=>({exited:true,exitCode:0,inBudgetVerified:true,cleanupComplete:true,unresolvedJobIds:[],protocolFault:null,reply:{ok:true,shutdown:true,expiredBeforeOrDuringShutdown:false,inBudgetVerified:true,allVerifiedEmpty:true,unresolvedCount:0}});
class Clock {t=0;n=0;activity=0;timers=new Map();now=()=>this.t;set=(fn,ms)=>{const n=++this.n;this.timers.set(n,{fn,at:this.t+ms});return n;};clear=n=>this.timers.delete(n);
 async drive(p){let done=false,result,error;p.then(x=>{done=true;result=x;},e=>{done=true;error=e;});for(let turns=0;turns<10000&&!done;turns++){let stable=0,prior=this.activity;for(let i=0;i<100&&stable<3&&!done;i++){await new Promise(r=>setImmediate(r));if(this.activity===prior)stable++;else{stable=0;prior=this.activity;}}if(done)break;const next=[...this.timers].sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];assert(next,'No watchdog for pending operation');this.timers.delete(next[0]);this.t=next[1].at;next[1].fn();}assert(done,'Virtual work limit');if(error)throw error;return result;}}


export function createDeferredCellLaunchFixture({collector,permit,authority,clock,options={}}){const source=observationLaunchSourceFixture();
const context=permit.context,token=permit.launchToken,entry=pgCpu1CellInput(permit,'worker-entry');source.bytes.set(entry.absolutePath,authority.data.get(entry.path));const ports=[],workers=[],calls=[];let threadSequence=0,helperSequence=0,ns=0n;
 class Channels {constructor(){const c=new MessageChannel();this.port1=c.port1;this.port2=c.port2;for(const p of [c.port1,c.port2]){ports.push(p);p.on('message',()=>clock.activity++);}}}
 class FakeWorker extends EventEmitter {
  constructor(entry,opts){super();this.entry=entry;this.threadId=++threadSequence;this.opts=opts;workers.push(this);calls.push('new-worker');}
  postMessage(m){this.activation=m;options.onObservationActivation?.(m,this);queueMicrotask(()=>{try{this.childAuthority=verifyPgCpu1TestChildTicket({io:authority.io,pins:authority.pins,runtime:authority.runtime,ticket:m.ticket,revocationBuffer:m.revocationBuffer,ownerPid:400,threadId:this.threadId,role:m.ticket.role,nonce:m.nonce});let queries=0;this.runtime=bootPgCpu1Thread({configuration:m.configuration,port:m.port,powerPort:m.powerPort,ownerPid:400,threadId:this.threadId,readBytes:p=>source.bytes.get(p),nowNs:()=>{const t=BigInt(Math.round(clock.t*1e6));ns=t>ns?t:ns+1000n;return ns;},readMemory:()=>({availableMiB:options.lowRam?1:4096,logicalCpus:12}),createClient:({id})=>({processID:id==='c0'?1000:1001,connect:async()=>{},query:async q=>{if(q.text.startsWith('SET '))return {command:'SET'};if(q.text.startsWith('SELECT current_setting'))return {rowCount:1,rows:[{...PGCPU1_SETTINGS}]};queries++;if(options.queryDelay&&queries>2)await new Promise(r=>clock.set(r,options.queryDelay));return {rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]};},end:async()=>{}})});const ready={...this.runtime.ready};if(options.badReady)ready.threadId=99;this.emit('message',ready);}catch(e){this.emit('error',e);}});}
  async terminate(){calls.push('terminate-thread');if(options.hangTerminate&&this.threadId===1)return new Promise(()=>{});this.runtime?.server.close();this.runtime?.power?.close();const id=this.threadId;this.threadId=-1;this.emit('exit',1);assert(id>0);return 1;}
 }
 const broker={now:clock.now,timeOrigin:10000,pid:700,child:new EventEmitter(),provenance:{brokerBinarySha256:pgCpu1Hash(source.bytes.get('broker-binary')),helperBinarySha256:source.runtime.helperSha256},
  start(){calls.push('broker-start');options.onBrokerStart?.(this.pid);},async hello(sessionId){return {brokerPid:this.pid,sessionId,protocolVersion:6,brokerVersion:5};},
  async setCleanupCutoff({cleanupDeadlineEpochMs}){calls.push('cutoff');this.lockedCleanupDeadlineParentMs=cleanupDeadlineEpochMs-this.timeOrigin;return {ok:true,expiredBeforeReceipt:false,cutoffBoundByParent:true,brokerCutoffTicks:50000,brokerNowTicks:100};},
  async launchContainedQuery(o){calls.push('power-helper');const b={scopeId:o.scopeId,containerId:`job-${++helperSequence}`,pid:2000+helperSequence,identityToken:`helper-token-${helperSequence}`,role:o.role,generation:o.generation,state:'suspended'};await o.onPreResume(b);o.onChunk('stdout','Online\r\n');if(options.oversizedPower)o.onChunk('stdout','x'.repeat(1025));return {...b,treeBounded:true,preExecutionBound:true,survivesWorkerTermination:true,completion:Promise.resolve({exitCode:0,outputBudgetExceeded:false,protocolFault:false}),verifyExited:async()=>{const p=helperProof(b);options.onHelperExit?.(p);return p;},terminateOwnedTree:async()=>({ok:true})};},
  async shutdown(){calls.push('broker-stop');this.child.emit('exit',0);options.onBrokerExit?.(this.pid);return shutdown();}}
 const pgIdentity={kind:'managed-postgres',runId:context.runId,launchToken:token,generation:context.generation,scopeToken:context.scopeToken,dataDir:'C:/private/run/data',postmasterPid:800,ownerSha256:'d'.repeat(64),database:{host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1'}};
 const cluster=options.clusterOverride??{identity:pgIdentity,async stop({cutoffParentMs}){calls.push('pg-stop');if(options.pgStopFails)throw Error('pg stop');return {kind:'pg-control-stop',...pgIdentity,kind:'pg-control-stop',cutoffParentMs,ownerMarkerVerified:true,startupConfirmed:true,stopped:true,pidFileAbsent:true,listenerAbsent:true};}};
 const deps=collector.createLaunch({observationGrant:options.observationGrant,nativeTransport:options.nativeTransport,executionPermit:permit,mode:'source-engineering',context,ownerPid:400,launchToken:token,broker,cluster,binding:source.binding,inventoryBytes:source.inventoryBytes,inventorySha256:source.inventorySha256,readBytes:p=>source.bytes.get(p),entryPath:entry.absolutePath,entrySha256:entry.sha256,brokerSha256:pgCpu1Hash(source.bytes.get('broker-binary')),rootIds:permit.plan.roots.map(r=>r.id),now:clock.now,WorkerClass:FakeWorker,MessageChannelClass:Channels,setTimer:clock.set,clearTimer:clock.clear,verifyBinding:async b=>({stable:true,manifestSha256:b.manifestSha256}),runtimeHooks:options.runtimeHooks});
 const coordinator=new PgCpu1ObservedQualificationCoordinator({mode:'source-engineering',context,plan:permit.plan.roots,binding:source.binding,dependencies:deps,now:clock.now,setTimer:clock.set,clearTimer:clock.clear});
 return {source,workers,calls,broker,cluster,deps,coordinator,dispose:()=>ports.forEach(p=>p.close())};
}


