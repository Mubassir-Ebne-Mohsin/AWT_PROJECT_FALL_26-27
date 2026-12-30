/** Owned worker lease v2: integrates identity-bound expected-close & observed-exit
 * lifecycle with PgCpu1ObservedMessageTransportV2 (wrapping frozen PgCpu1MessageTransport V1),
 * joining driver port closure within the original cleanup cutoff. */
import {Worker,MessageChannel} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {assertPgCpu1CellPermit,verifyPgCpu1CellSource,pgCpu1CellInput,issuePgCpu1ChildTicket,pgCpu1ChildRevocationBuffer} from './pgcpu1-execution-authority-v1.mjs';
import {assertPgCpu1ParentClock} from './pgcpu1-parent-clock-v1.mjs';
import {verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {createOwnedRuntimeThreadClientV1} from './pgcpu1-runtime-thread-channel-v1.mjs';
import {createPgCpu1ObservationClient} from './pgcpu1-observation-port-v1.mjs';
import {PgCpu1ObservedMessageTransportV2} from './pgcpu1-message-transport-v2.mjs';

const check=(v,c)=>{if(!v)throw Error('PGCPU1_RUNTIME_WORKER_V2_'+c);};
const handles=new WeakMap();

function create({role,parentIdentity,context,clock,launchToken,allocate,spawn,makeClients,activation,assertActive,testOnly}){
 check(['worker','sampler'].includes(role),'ROLE');
 let starting=null,closing=null,cutoff=null,worker=null,ports=null,clients=null,identity=null,exit=null,ready=false;
 const issues=[];
 let waitReady=null;

 function bounded(promise,deadline){
  return new Promise((resolve,reject)=>{
   let done=false,timer,rearms=0;
   const end=(e,v)=>{if(done)return;done=true;if(timer!==undefined)clock.clearTimer(timer);e?reject(e):resolve(v);};
   const expire=()=>{const left=deadline-clock.now();if(left>0&&++rearms<=32){timer=clock.setTimer(expire,left);return;}end(Error('PGCPU1_RUNTIME_WORKER_V2_TIMEOUT'));};
   Promise.resolve(promise).then(v=>end(clock.now()<deadline?null:Error('PGCPU1_RUNTIME_WORKER_V2_LATE'),v),e=>end(e));
   if(clock.now()>=deadline)expire();else timer=clock.setTimer(expire,deadline-clock.now());
  });
 }

 const api=Object.freeze({
  get identity(){check(identity,'IDENTITY_UNAVAILABLE');return structuredClone(identity);},
  get loader(){check(clients,'CLIENTS_UNAVAILABLE');return clients.loader;},
  get threadProbe(){check(clients,'CLIENTS_UNAVAILABLE');return clients.threadProbe;},
  get transport(){check(clients,'CLIENTS_UNAVAILABLE');return clients.transport;},
  start({deadlineParentMs}){
   check(!starting&&!closing,'START_ONCE');assertActive();
   starting=Promise.resolve().then(async()=>{
    try{
     check(!closing&&clock.now()<deadlineParentMs,'START_FENCED');
     ports=allocate();worker=spawn();
     check(worker&&Number.isSafeInteger(worker.threadId)&&worker.threadId>0,'THREAD_ID');
     const tid=worker.threadId,nonce=launchToken+'-'+role;
     identity={...parentIdentity,imageId:role==='worker'?'sql-worker':'resource-worker',role:role==='worker'?'sql-worker':'resource-worker',threadId:tid,nonce};
     worker.on('exit',code=>{exit={threadId:tid,code,observedParentMs:clock.now()};waitReady?.reject(Error('PGCPU1_RUNTIME_WORKER_V2_EARLY_EXIT'));});
     worker.on('error',e=>{issues.push(String(e.message));waitReady?.reject(e);});
     clients=makeClients({worker,ports,identity});
     const readySource=new Promise((resolve,reject)=>{
      waitReady={resolve,reject};
      worker.once('message',m=>{
       try{
        check(m?.type==='pgcpu1-thread-ready'&&m.nonce===nonce&&m.threadId===tid&&m.ownerPid===parentIdentity.pid&&m.role===role&&m.generation===context.generation&&m.scopeToken===context.scopeToken,'READY');
        resolve();
       }catch(e){reject(e);}
      });
     });
     readySource.catch(()=>{});
     const {message,transfer}=activation({identity,ports});
     worker.postMessage(message,transfer);
     await bounded(readySource,deadlineParentMs);
     waitReady=null;assertActive();check(!closing,'START_FENCED');ready=true;
     return {ready:true,identity:structuredClone(identity),physicalQualified:false};
    }catch(e){issues.push(e.message);throw e;}
   });
   return starting;
  },
  close({deadlineParentMs}){
   if(closing){check(cutoff===deadlineParentMs,'CUTOFF_RESET');return closing;}
   check(Number.isFinite(deadlineParentMs)&&deadlineParentMs>=0&&deadlineParentMs<=clock.now()+5000,'CUTOFF');
   cutoff=deadlineParentMs;
   waitReady?.reject(Error('PGCPU1_RUNTIME_WORKER_V2_CLOSED'));
   closing=Promise.resolve().then(async()=>{
    let terminated=!worker,closeFault=false,transportSnapshot=null;
    // Arm expected-close BEFORE terminating the worker so port close caused by expected exit is classified cleanly
    // while any pre-existing failure or unexpected early close remains latched as a genuine failure.
    if(clients?.transport&&identity&&typeof clients.transport.beginExpectedClose==='function'){
     try{clients.transport.beginExpectedClose({identity,deadlineParentMs:cutoff});}
     catch(e){closeFault=true;issues.push(e.message);}
    }
    try{
     if(worker&&!exit){
      await bounded(worker.terminate(),cutoff);
      terminated=!!exit;
     }else{
      terminated=true;
     }
    }catch(e){issues.push(e.message);}

    if(clients?.transport&&identity&&exit&&typeof clients.transport.observeAuthenticatedExit==='function'){
     try{
      transportSnapshot=await clients.transport.observeAuthenticatedExit({identity,exit,deadlineParentMs:cutoff,clock});
     }catch(e){closeFault=true;issues.push(e.message);}
    }else if(clients?.transport&&typeof clients.transport.snapshot==='function'){
     transportSnapshot=clients.transport.snapshot();
    }

    for(const f of [
     ()=>clients?.threadProbe?.close?.(),
     ()=>clients?.loader?.close?.(),
     ...Object.entries(ports??{}).flatMap(([name,c])=>name==='driver'?[()=>c.port2.close()]:[()=>c.port1.close(),()=>c.port2.close()])
    ]){
     try{f();}catch(e){closeFault=true;issues.push(e.message);}
    }
    if(!transportSnapshot&&clients?.transport&&typeof clients.transport.snapshot==='function'){
     transportSnapshot=clients.transport.snapshot();
    }
    const transportHealthy=Boolean(
     !clients?.transport||
     (transportSnapshot&&
      transportSnapshot.portClosed===true&&
      transportSnapshot.failed===false&&
      transportSnapshot.genuineFailure===false&&
      transportSnapshot.unresolvedCount===0)
    );
    return {
     cleanupComplete:terminated&&(!worker||!!exit)&&clock.now()<cutoff&&!closeFault&&transportHealthy,
     threadExited:!!exit,
     exit:structuredClone(exit),
     transportSnapshot:structuredClone(transportSnapshot),
     issues:[...issues],
     complete:false,
     physicalQualified:false
    };
   });
   return closing;
  },
  snapshot:()=>({role,ready,started:!!worker,closing:!!closing,cutoffParentMs:cutoff,identity:structuredClone(identity),exit:structuredClone(exit),transport:clients?.transport?.snapshot?.()??null,issues:[...issues],physicalQualified:false})
 });
 handles.set(api,{testOnly});
 return api;
}

export function createTypedRuntimeWorkerForTestV2(options){
 check(options.kind==='offline-test','TEST_ONLY');
 return create({...options,testOnly:true,assertActive:()=>{}});
}

export function createNativeTypedRuntimeWorkerV2({executionPermit,observationGrant,clock,role,parentIdentity,configuration,configurePower}){
 assertPgCpu1CellPermit(executionPermit,{action:'verify',native:true});verifyPgCpu1CellSource(executionPermit);
 assertPgCpu1ParentClock(clock,{...clock,native:true});
 const s=verifyPgCpu1ObservationGrant(observationGrant,{native:true,parentOnly:true});
 check(['worker','sampler'].includes(role)&&parentIdentity?.pid===executionPermit.ownerPid&&parentIdentity.role==='parent'&&parentIdentity.threadId===0&&parentIdentity.scopeToken===s.context.scopeToken,'ROLE');
 const bootstrap=s.loaders[role].bootstrap;
 check(bootstrap.absolutePath.toLowerCase()===fileURLToPath(new URL('./pgcpu1-observed-thread-bootstrap-v3.mjs',import.meta.url)).toLowerCase(),'BOOTSTRAP_PIN');
 const context={...s.context,sessionId:observationGrant.sessionId},nonce=executionPermit.launchToken+'-'+role;
 const closePower=[];
 const lease=create({
  role,parentIdentity,context,clock,launchToken:executionPermit.launchToken,testOnly:false,
  assertActive:()=>{assertPgCpu1CellPermit(executionPermit,{action:role,native:true});verifyPgCpu1CellSource(executionPermit);},
  allocate:()=>{
   const ports={};
   try{
    for(const name of ['driver','observation','runtime',...(role==='sampler'?['power']:[])])ports[name]=new MessageChannel();
    return ports;
   }catch(e){
    for(const channel of Object.values(ports))for(const port of [channel.port1,channel.port2])try{port.close();}catch{}
    throw e;
   }
  },
  spawn:()=>new Worker(bootstrap.absolutePath,{workerData:{nonce,context:{...executionPermit.context,role}},env:{},execArgv:[]}),
  makeClients({worker,ports,identity}){
   const loader=createPgCpu1ObservationClient({port:ports.observation.port1,nonce,context:s.context,identity,clock});
   const threadProbe=createOwnedRuntimeThreadClientV1({executionPermit,worker,port:ports.runtime.port1,identity,context,clock});
   const wire={...executionPermit.context,role,remoteDomain:role+'-clock'};
   const transport=new PgCpu1ObservedMessageTransportV2({port:ports.driver.port1,nonce,context:wire,expectedIdentity:identity});
   if(role==='sampler'){
    check(typeof configurePower==='function','POWER_SERVICE');
    closePower.push(configurePower({port:ports.power.port1,nonce,context:wire}));
   }
   return {loader,threadProbe,transport};
  },
  activation({identity,ports}){
   const entry=pgCpu1CellInput(executionPermit,'worker-entry'),inv=pgCpu1CellInput(executionPermit,'native-inventory');
   check(configuration?.inventorySha256===inv.sha256&&configuration?.ownerPid===executionPermit.ownerPid&&s.loaders[role].entry.sha256===entry.sha256,'CONFIGURATION_PIN');
   return {
    message:{
     type:'pgcpu1-activate',nonce,observationIdentity:identity,
     observationPort:ports.observation.port2,runtimeThreadPort:ports.runtime.port2,
     ticket:issuePgCpu1ChildTicket(executionPermit,{role,threadId:identity.threadId,nonce}),
     revocationBuffer:pgCpu1ChildRevocationBuffer(executionPermit),
     configuration:{...configuration,nonce,expectedThreadId:identity.threadId,context:{...executionPermit.context,role,remoteDomain:role+'-clock'}},
     port:ports.driver.port2,powerPort:ports.power?.port2
    },
    transfer:[ports.driver.port2,ports.observation.port2,ports.runtime.port2,...(ports.power?[ports.power.port2]:[])]
   };
  }
 });
 return Object.freeze({
  get identity(){return lease.identity;},
  get loader(){return lease.loader;},
  get threadProbe(){return lease.threadProbe;},
  get transport(){return lease.transport;},
  start:o=>lease.start(o),
  close:async o=>{const result=await lease.close(o);let okay=true;for(const service of closePower)try{service?.close();}catch{okay=false;}return {...result,cleanupComplete:result.cleanupComplete&&okay};},
  snapshot:()=>lease.snapshot()
 });
}
