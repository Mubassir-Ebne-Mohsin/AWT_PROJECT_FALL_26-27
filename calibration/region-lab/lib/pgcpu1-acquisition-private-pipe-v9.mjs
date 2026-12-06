import {verifyNativeDescendantClosureV1,nextDescendantRpcIdV1,PGCPU1_RPC_TOTAL_V1,PGCPU1_RPC_NORMAL_V1} from './pgcpu1-native-descendant-closure-v1.mjs';
/** Private scoped pipe v7: binds the prospectively declared pgctl-stop normal-stop contract
 * alongside the 6 V1 profiles on the same single typed acquisition host (AcquisitionV6).
 * Tests inject bytes; native factory separately requires real authority. */
import {BOOTSTRAP_CHRONOLOGY_V3_SHA256} from './pgcpu1-bootstrap-admission-v3.mjs';
import {inspectCoveragePolicyV2,COVERAGE_V2_SHA256} from './pgcpu1-coverage-policy-v2.mjs';
import {inspectNormalStopContractV1} from './pgcpu1-normal-stop-profile-v1.mjs';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {inspectAcquisitionPlan,encodeAcquisitionDto as enc,decodeAcquisitionDto as dec,acquisitionHash as sha,fields,demand,validateIdentity,validateContext,sameContext,qpc,isHash,pathKey,isPath} from './pgcpu1-acquisition-plan-v1.mjs';
import {assertPgCpu1CellPermit,verifyPgCpu1CellSource,pgCpu1CellInput} from './pgcpu1-execution-authority-v1.mjs';
import {verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {assertPrivateObserverRpcV3} from './pgcpu1-private-observer-rpc-v3.mjs';
import {assertPgCpu1ParentClock} from './pgcpu1-parent-clock-v1.mjs';
import {readPgCpu1PinnedRuntimeFile} from './pgcpu1-runtime-capture-v1.mjs';

const ALLOWED_OPS = new Set([
 'clock','bind','create','identity','resume','poll',
 'prepare-dir','adopt-postgres','power-output','verify-helper-job',
 'lock-cutoff','fence-normal','stop-postgres',
 'descendant-page','terminate','accounting','job-evidence','fence','bootstrap-evidence','release','shutdown'
]);
const CLEANUP_OPS = new Set([
 'lock-cutoff','fence-normal','stop-postgres',
 'descendant-page','terminate','accounting','job-evidence','fence','bootstrap-evidence','release','shutdown'
]);

function validateProfiles(p,profiles){
 demand(Array.isArray(profiles)&&profiles.length===6&&new Set(profiles.map(x=>x.id)).size===6,'PIPE_PROFILES');
 for(const x of profiles){
  fields(x,['id','image','commandLine','commandSha256','environmentBlock','environmentSha256','directory','imageSha256','imageFileId','imageBytes','dependenciesSha256']);
  const pin=p.profiles.find(v=>v.id===x.id);
  demand(pin&&isPath(x.image)&&pathKey(x.image)===pathKey(pin.path)&&x.imageSha256===pin.sha256&&x.imageFileId===pin.imageFileId&&x.imageBytes===String(pin.bytes)&&x.dependenciesSha256===pin.dependenciesSha256,'PIPE_PROFILE_PIN');
  demand(typeof x.commandLine==='string'&&x.commandLine.startsWith('"'+x.image+'"')&&!x.commandLine.includes('\0')&&x.commandSha256===pin.argumentsSha256&&sha(Buffer.from(x.commandLine,'utf8'))===x.commandSha256,'PIPE_COMMAND_PIN');
  demand(typeof x.environmentBlock==='string'&&x.environmentBlock.endsWith('\0\0')&&sha(Buffer.from(x.environmentBlock,'utf16le'))===x.environmentSha256&&isPath(x.directory),'PIPE_ENVIRONMENT_PIN');
 }
}

const pipes=new WeakMap(),ownedHosts=new WeakMap(),same=(a,b)=>enc(a).equals(enc(b));

function createPipe({context,nonce,ownerPid,ownerBirth,hostSha256,hostFileId,clock,io,assertAuthority,testOnly,fixedProfilesBytes=null,fixedNormalStopBytes=null}){
 validateContext(context);context=Object.freeze({...context});demand(/^[a-f0-9]{32}$/.test(nonce)&&isHash(hostSha256),'PIPE_BOOTSTRAP');
 let buffer=Buffer.alloc(0),bytes=0,serial=0,started=false,closing=null,closed=false,invalid=false,reason=null,hello=null,plan=null,coveragePolicy=null,normalStopContract=null,binding=false,mapping=null,processExit=null,streamExit=null,lastSampledQpc=0n;
 const pending=new Map(),exitWaiters=[],transcript=[];
 let helloResolve,helloReject;
 const helloPromise=new Promise((a,b)=>{helloResolve=a;helloReject=b;});
 helloPromise.catch(()=>{});
 const fault=e=>{invalid=true;reason??=String(e?.message??e);helloReject(Error(reason));for(const p of pending.values()){try{clock.clearTimer(p.timer);}catch{}p.reject(Error(reason));}pending.clear();};
 function bounded(promise,deadline){
  return new Promise((resolve,reject)=>{
   let done=false,timer;
   const end=(e,v)=>{if(done)return;done=true;try{clock.clearTimer(timer);}catch(x){e??=x;}e?reject(e):resolve(v);};
   const left=deadline-clock.now();
   if(!(left>0)){Promise.resolve(promise).catch(()=>{});end(Error('PGCPU1_ACQUISITION_PIPE_DEADLINE'));return;}
   timer=clock.setTimer(()=>end(Error('PGCPU1_ACQUISITION_PIPE_TIMEOUT')),left);
   Promise.resolve(promise).then(v=>end(clock.now()<deadline?null:Error('PGCPU1_ACQUISITION_PIPE_LATE'),v),e=>end(e));
  });
 }
 const meter=b=>{demand(Buffer.isBuffer(b)&&bytes+b.length<=8388608,'PIPE_BYTES');bytes+=b.length;transcript.push(Buffer.from(b));};
 const send=value=>{const b=enc(value);demand(b.length<=16384,'PIPE_FRAME');meter(b);io.send(b);};
 const cleanupOp=op=>CLEANUP_OPS.has(op);
 const api=Object.freeze({
  testOnly,
  receive(chunk){
   try{
    meter(chunk);buffer=Buffer.concat([buffer,chunk]);let n;
    while((n=buffer.indexOf(10))>=0){
     demand(n<16384,'PIPE_FRAME');
     const line=buffer.subarray(0,n+1);buffer=buffer.subarray(n+1);
     const m=dec(line);fields(m,['format','context','nonce','id','op','ok','data']);
     validateContext(m.context);
     demand(m.format==='pgcpu1-acquisition-rpc-v1'&&sameContext(m.context,context)&&m.nonce===nonce&&m.ok===true,'PIPE_SCOPE');
     if(m.id===0){
      demand(started&&!hello&&m.op==='hello','PIPE_HELLO_ONCE');
      const h=m.data;fields(h,['broker','ownerPid','ownerBirth','qpc','frequency','complete','nativePending']);
      validateIdentity(h.broker);qpc(h.qpc);
      demand(h.ownerPid===ownerPid&&h.ownerBirth===ownerBirth&&h.broker.pid===io.pid&&h.broker.nonce===nonce&&h.broker.imageSha256===hostSha256&&h.broker.imageFileId===hostFileId&&h.complete===false&&h.nativePending===true,'PIPE_HELLO_IDENTITY');
      demand(/^[1-9][0-9]{0,10}$/.test(h.frequency)&&Number(h.frequency)<=1e10,'PIPE_FREQUENCY');
      hello=structuredClone(h);lastSampledQpc=qpc(h.qpc);helloResolve(hello);
     }else{
      const p=pending.get(m.id);demand(p&&p.op===m.op,'PIPE_RESPONSE');
      demand(clock.now()<p.deadline,'PIPE_RESPONSE_LATE');
      pending.delete(m.id);clock.clearTimer(p.timer);p.resolve(structuredClone(m.data));
     }
    }
    demand(buffer.length<16384,'PIPE_PARTIAL_CAP');
   }catch(e){fault(e);}
  },
  processExited(code,signal){processExit={code,signal,atMs:clock.now()};},
  streamsClosed(code,signal){streamExit={code,signal,atMs:clock.now()};if(!processExit||buffer.length||pending.size||code!==0||signal!==null)fault(Error('PGCPU1_ACQUISITION_PIPE_EXIT'));for(const resolve of exitWaiters)resolve(streamExit);},
  failed(error){fault(error);},
  async start({deadlineMs}){
   demand(!started,'PIPE_START_ONCE');assertAuthority(false);started=true;
   try{
    const before=clock.now();
    send({format:'pgcpu1-acquisition-bootstrap-v1',context,nonce,ownerPid:String(ownerPid),ownerBirth,binarySha256:hostSha256});
    const h=await bounded(helloPromise,deadlineMs),origin=qpc(h.qpc),frequency=Number(h.frequency);
    let low=before,high=clock.now();
    for(let i=0;i<3;i++){
     const a=clock.now(),r=await api.invoke('clock',{},{deadlineMs}),b=clock.now();
     fields(r,['qpc','frequency']);demand(r.frequency===h.frequency,'PIPE_CLOCK_FREQUENCY');
     const diff=qpc(r.qpc)-origin;demand(diff>=0n&&diff<=BigInt(Number.MAX_SAFE_INTEGER),'PIPE_CLOCK_RANGE');
     const delta=Number(diff)*1000/frequency;
     low=Math.max(low,a-delta);high=Math.min(high,b-delta);
    }
    demand(low<=high,'PIPE_CLOCK_INTERSECTION');
    mapping=Object.freeze({qpcOrigin:h.qpc,frequency,parentOriginMs:(low+high)/2,uncertaintyMs:(high-low)/2});
    return Object.freeze({broker:structuredClone(h.broker),mapping,complete:false,nativePending:true});
   }catch(e){fault(e);try{io.closeWrite();}catch{}throw e;}
  },
  toQpc(deadlineMs){
   demand(mapping&&Number.isFinite(deadlineMs),'PIPE_CLOCK_UNBOUND');
   const ticks=Math.floor((deadlineMs-mapping.parentOriginMs-mapping.uncertaintyMs)*mapping.frequency/1000);
   demand(Number.isSafeInteger(ticks),'PIPE_CLOCK_RANGE');
   const n=qpc(mapping.qpcOrigin)+BigInt(ticks);qpc(n.toString());return n.toString();
  },
  fromQpc(tick){
   demand(mapping,'PIPE_CLOCK_UNBOUND');
   const d=qpc(tick)-qpc(mapping.qpcOrigin);
   demand(d>=BigInt(Number.MIN_SAFE_INTEGER)&&d<=BigInt(Number.MAX_SAFE_INTEGER),'PIPE_CLOCK_RANGE');
   const ms=mapping.parentOriginMs+Number(d)*1000/mapping.frequency;
   demand(Number.isFinite(ms),'PIPE_CLOCK_RANGE');
   return ms;
  },
  clockSample(){
   demand(mapping&&started&&!closed,'PIPE_CLOCK_UNBOUND');
   const observedMs=clock.now();
   demand(Number.isFinite(observedMs)&&observedMs>=0,'PIPE_CLOCK_RANGE');
   const rawTicks=Math.ceil((observedMs-mapping.parentOriginMs+mapping.uncertaintyMs)*mapping.frequency/1000);
   const ticks=Math.max(0,rawTicks);
   demand(Number.isSafeInteger(ticks),'PIPE_CLOCK_RANGE');
   let n=qpc(mapping.qpcOrigin)+BigInt(ticks);
   if(n<lastSampledQpc)n=lastSampledQpc;
   lastSampledQpc=n;
   return {qpc:n.toString(),observedMs};
  },
  brokerIdentity(){demand(hello,'PIPE_NOT_STARTED');return structuredClone(hello.broker);},
  invoke(op,payload,{deadlineMs}){
   const cleanup=cleanupOp(op);assertAuthority(cleanup);
   demand(started&&!closed&&(!closing||cleanup)&&(!invalid||cleanup)&&serial<PGCPU1_RPC_TOTAL_V1&&pending.size<4&&ALLOWED_OPS.has(op)&&Number.isFinite(deadlineMs)&&deadlineMs>clock.now()&&deadlineMs-clock.now()<=5000,'PIPE_REQUEST');
   const id=nextDescendantRpcIdV1({serial,op});
   demand(cleanup||bytes<4194304,'PIPE_NORMAL_BYTE_RESERVE');
   serial=id;
   return new Promise((resolve,reject)=>{
    const entry={op,resolve,reject,deadline:deadlineMs,timer:null};
    pending.set(id,entry);
    entry.timer=clock.setTimer(()=>{pending.delete(id);reject(Error('PGCPU1_ACQUISITION_PIPE_TIMEOUT'));fault(Error('PGCPU1_ACQUISITION_PIPE_TIMEOUT'));},deadlineMs-clock.now());
    try{send({format:'pgcpu1-acquisition-rpc-v1',context,nonce,id,op,payload});}catch(e){fault(e);}
   });
  },
  async bindPlan({value,policy,normalStop,profiles,hardStopMs,deadlineMs}){
   demand(!plan&&!binding&&hello&&mapping,'PIPE_PLAN_ONCE');binding=true;
   const p=inspectAcquisitionPlan(value),coverage=inspectCoveragePolicyV2(policy),ns=inspectNormalStopContractV1(normalStop,value);
   demand(coverage.basePlan===value,'PIPE_COVERAGE_BINDING');
   demand(sameContext(p.context,context)&&same(p.broker,hello.broker),'PIPE_PLAN_BROKER');
   validateProfiles(p,profiles);
   demand(testOnly||enc(profiles).equals(fixedProfilesBytes),'PIPE_PROFILES');
   demand(testOnly||enc(ns.rawProfile).equals(fixedNormalStopBytes),'PIPE_NORMAL_STOP_PIN');
   const raw=structuredClone(p);delete raw.methodSha256;delete raw.planSha256;
   raw.profiles=raw.profiles.map(x=>{delete x.role;return x;});
   demand(sha(enc(raw))===p.planSha256,'PIPE_PLAN_HASH');
   const result=await api.invoke('bind',{plan:raw,planSha256:p.planSha256,profiles,normalStop:ns.rawProfile,normalStopSha256:ns.normalStopSha256,hardStopQpc:api.toQpc(hardStopMs),coveragePolicy:Object.fromEntries(Object.entries(coverage).filter(([key])=>!['base','basePlan','policySha256'].includes(key))),coveragePolicySha256:coverage.policySha256,coverageRevisionSha256:COVERAGE_V2_SHA256,chronologyRevisionSha256:BOOTSTRAP_CHRONOLOGY_V3_SHA256},{deadlineMs});
   fields(result,['planSha256','normalStopSha256','complete','nativePending']);
   demand(result.planSha256===p.planSha256&&result.normalStopSha256===ns.normalStopSha256&&result.complete===false&&result.nativePending===true,'PIPE_PLAN_ACK');
   plan=value;coveragePolicy=policy;normalStopContract=normalStop;return result;
  },
  close({deadlineMs}){
   if(closing){demand(pipes.get(api).cutoff===deadlineMs,'PIPE_CUTOFF_RESET');return closing;}
   pipes.get(api).cutoff=deadlineMs;let resolveClose;
   closing=new Promise(resolve=>{resolveClose=resolve;});
   Promise.resolve().then(async()=>{
    let reply=null;
    try{reply=await api.invoke('shutdown',{deadlineQpc:api.toQpc(deadlineMs)},{deadlineMs});}catch(e){fault(e);}finally{try{io.closeWrite();}catch(e){fault(e);}}
    try{await bounded(streamExit?Promise.resolve(streamExit):new Promise(resolve=>exitWaiters.push(resolve)),deadlineMs);}catch(e){fault(e);}
    closed=true;
    return Object.freeze({transportClosed:!invalid&&reply?.handlesClosed===true&&processExit?.code===0&&processExit.signal===null&&streamExit?.code===0&&streamExit.signal===null&&streamExit.atMs<deadlineMs,complete:false,nativePending:true,physicalQualified:false});
   }).then(resolveClose,e=>{fault(e);closed=true;resolveClose({transportClosed:false,complete:false,nativePending:true,physicalQualified:false});});
   return closing;
  },
  snapshot(){return {started,closed,invalid,reason,bound:!!plan,normalStopBound:!!normalStopContract,pending:pending.size,bytes,processExit:structuredClone(processExit),streamExit:structuredClone(streamExit),mapping,complete:false,nativePending:true};},
  transcript(){return transcript.map(b=>Buffer.from(b));}
 });
 pipes.set(api,{context,nonce,testOnly,get plan(){return plan;},get policy(){return coveragePolicy;},get normalStop(){return normalStopContract;},assertAuthority,clock,cutoff:null});
 return api;
}

export function acquisitionPipeBindingV9(pipe,plan,policy,normalStop){
 const s=pipes.get(pipe);
 demand(s&&s.plan===plan&&s.policy===policy&&s.normalStop===normalStop,'PRIVATE_ACQUISITION_PIPE');
 s.assertAuthority(false);
 return {testOnly:s.testOnly,context:s.context};
}
export function createAcquisitionPipeForTestV9(options){
 demand(options.io?.kind==='offline-test','PIPE_TEST_IO');
 return createPipe({...options,testOnly:true,assertAuthority:()=>{}});
}
export async function createNativeAcquisitionPipeV9({executionPermit,observationGrant,observationTransport,clock,deadlineMs}){
 assertPgCpu1CellPermit(executionPermit,{action:'verify',native:true});verifyPgCpu1CellSource(executionPermit);
 const grant=verifyPgCpu1ObservationGrant(observationGrant,{native:true,parentOnly:true});
 assertPrivateObserverRpcV3(observationTransport,observationGrant,{native:true});
 assertPgCpu1ParentClock(clock,{...clock,native:true});
 const input=role=>{const p=pgCpu1CellInput(executionPermit,role);readPgCpu1PinnedRuntimeFile({...p,path:p.absolutePath});return p;};
 const method=input('acquisition-method');demand(method.sha256==='127c496bef86709cd47ebe6484340bad46f412dd0558a355bf4c784b6df3f589','PIPE_METHOD');
 const chronology=input('chronology-revision');demand(chronology.sha256===BOOTSTRAP_CHRONOLOGY_V3_SHA256,'PIPE_CHRONOLOGY');
 const revision=input('coverage-revision');demand(revision.sha256===COVERAGE_V2_SHA256,'PIPE_REVISION');
 for(const [role,name] of [['tdh-evidence-emitter-source','pgcpu1-tdh-evidence-emitter-v4.cs'],['tdh-property-reader-source','pgcpu1-tdh-property-reader-v2.cs'],['coverage-observer-source','pgcpu1-win32-etw-v5.cs']])
  demand(input(role).path.endsWith('/'+name),'PIPE_EVIDENCE_SOURCE_PATH');
 const host=input('acquisition-host-binary'),source=input('acquisition-host-source'),kernel=input('acquisition-kernel-source'),capture=input('held-descendant-capture-source'),configPin=input('acquisition-host-config');

 const config=dec(readPgCpu1PinnedRuntimeFile({...configPin,path:configPin.absolutePath}),131072);
 fields(config,['format','hostFileId','nativeImagePath','profiles','normalStop','nativeSources','rpcBudget']);
 verifyNativeDescendantClosureV1({inputs:{'acquisition-host-source':source,'acquisition-kernel-source':kernel,'held-descendant-capture-source':capture},config});
 demand(config.format==='pgcpu1-acquisition-host-config-v8'&&Array.isArray(config.profiles)&&config.profiles.length===6&&config.normalStop?.id==='pgctl-stop','PIPE_CONFIG');
 const parent=observationTransport.nodeIdentity({role:'parent',threadId:0,nonce:observationGrant.nonce});
 demand(parent.pid===executionPermit.ownerPid&&parent.creationToken,'PIPE_PARENT');
 demand(typeof config.nativeImagePath==='string'&&config.nativeImagePath.length<=2048&&Number.isFinite(deadlineMs)&&deadlineMs>clock.now()&&deadlineMs-clock.now()<=5000,'PIPE_NATIVE_START_WINDOW');
 const armed=await observationTransport.armBroker({nativeImagePath:config.nativeImagePath,deadlineParentMs:deadlineMs});
 demand(armed.registered===true,'PIPE_HOST_PREARM');
 verifyPgCpu1CellSource(executionPermit);readPgCpu1PinnedRuntimeFile({...host,path:host.absolutePath});
 const assertAuthority=cleanup=>{assertPgCpu1CellPermit(executionPermit,{action:cleanup?'verify':'sample',native:true});if(!cleanup)verifyPgCpu1CellSource(executionPermit);};
 demand(deadlineMs>clock.now(),'PIPE_NATIVE_START_LATE');
 const child=spawn(host.absolutePath,[],{shell:false,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{}});
 const owned={child,pipe:null};
 if(!ownedHosts.has(executionPermit))ownedHosts.set(executionPermit,[]);
 ownedHosts.get(executionPermit).push(owned);
 const io={pid:child.pid,send:b=>child.stdin.write(b),closeWrite:()=>child.stdin.end()};
 let pipe;
 try{
  pipe=createPipe({context:{runId:grant.context.runId,cellId:executionPermit.cellId,generation:grant.context.generation,scopeToken:grant.context.scopeToken,sessionId:grant.sessionId},nonce:randomBytes(16).toString('hex'),ownerPid:executionPermit.ownerPid,ownerBirth:parent.creationToken,hostSha256:host.sha256,hostFileId:config.hostFileId,clock,io,assertAuthority,testOnly:false,fixedProfilesBytes:enc(config.profiles),fixedNormalStopBytes:enc(config.normalStop)});
  owned.pipe=pipe;
  child.stdout.on('data',b=>pipe.receive(b));
  child.stderr.on('data',()=>pipe.failed(Error('PGCPU1_ACQUISITION_PIPE_STDERR')));
  for(const stream of [child,child.stdin,child.stdout,child.stderr])stream.on('error',e=>pipe.failed(e));
  child.on('exit',(code,signal)=>pipe.processExited(code,signal));
  child.on('close',(code,signal)=>pipe.streamsClosed(code,signal));
  const startup=await pipe.start({deadlineMs});
  return Object.freeze({pipe,profiles:structuredClone(config.profiles),normalStop:structuredClone(config.normalStop),startup});
 }catch(e){child.stdin?.end();throw e;}
}
export async function closeNativeAcquisitionHostsV9({executionPermit,deadlineMs}){
 assertPgCpu1CellPermit(executionPermit,{action:'verify',native:true});
 const results=[];
 for(const owned of ownedHosts.get(executionPermit)??[]){
  if(owned.pipe)results.push(await owned.pipe.close({deadlineMs}));
  else{owned.child.stdin?.end();results.push({transportClosed:false,complete:false,nativePending:true});}
 }
 return results;
}
