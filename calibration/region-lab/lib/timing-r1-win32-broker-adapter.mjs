import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {ensure,finite} from './timing-r1-core.mjs';
import {fileHash,isCleanupCutoffExpired,scrubEnv} from './timing-r1-native-v3.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
export const WIN32_CONTAINMENT_PROPOSAL_SHA='8eac28cce4f9d980f0ef9f68fa323a813c470b4642be56de9237c2897ae45be3';
export const FROZEN_BROKER_SOURCE_SHA='5e3a98fd518ef21a3537329c9e302bd83aa12428da789bddd4891c85e42bbe1c';
export const FROZEN_BROKER_BINARY_SHA='04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871';
export const MAX_CONTROL_LINE_BYTES=4096;

export const DEFAULT_BROKER_EXE=path.resolve(here,'../native/timing-r1-win32-job-broker.exe');
export const DEFAULT_BROKER_SRC=path.resolve(here,'../native/timing-r1-win32-job-broker.cs');

const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

export function assertWin32ContainmentApproval(receipt,{mode='power-query'}={}){
 ensure(mode==='power-query'||mode==='controlled-self-test','BROKER_MODE');
 ensure(
  receipt&&
  receipt.proposalSha256===WIN32_CONTAINMENT_PROPOSAL_SHA&&
  receipt.brokerEngineeringApproved===true,
  'BROKER_ENGINEERING_NOT_APPROVED',
 );
 if(mode==='controlled-self-test'){
  ensure(receipt.isolatedControlledNativeContainmentTestsApproved===true,'CONTROLLED_NATIVE_TESTS_NOT_APPROVED');
 }
 return true;
}

export function verifyFrozenBrokerProvenance({
 binaryPath=DEFAULT_BROKER_EXE,
 sourcePath=DEFAULT_BROKER_SRC,
 expectedBinarySha=FROZEN_BROKER_BINARY_SHA,
 expectedSourceSha=FROZEN_BROKER_SOURCE_SHA,
}={}){
 ensure(fs.existsSync(binaryPath),'FROZEN_BROKER_BINARY_MISSING');
 ensure(fs.existsSync(sourcePath),'FROZEN_BROKER_SOURCE_MISSING');
 const actualBinarySha=fileHash(binaryPath);
 const actualSourceSha=fileHash(sourcePath);
 ensure(actualBinarySha===expectedBinarySha,'FROZEN_BROKER_BINARY_HASH_MISMATCH');
 ensure(actualSourceSha===expectedSourceSha,'FROZEN_BROKER_SOURCE_HASH_MISMATCH');
 return {binaryPath,sourcePath,binarySha256:actualBinarySha,sourceSha256:actualSourceSha};
}

/**
 * Parent-owned client for the frozen Win32 Job-Object broker executable.
 * Enforces receipt authorization, frozen binary hash check, scrubbed env,
 * 4096-byte JSON pipe framing, causal hello coordinate handshake, and
 * immutable absolute monotonic cleanup cutoff propagation.
 */
export class Win32JobBrokerClient {
 constructor({
  receipt,
  mode='power-query',
  binaryPath=DEFAULT_BROKER_EXE,
  sourcePath=DEFAULT_BROKER_SRC,
  expectedBinarySha=FROZEN_BROKER_BINARY_SHA,
  expectedSourceSha=FROZEN_BROKER_SOURCE_SHA,
  env=process.env,
  now=()=>performance.now(),
  timeOrigin=performance.timeOrigin,
 }={}){
  assertWin32ContainmentApproval(receipt,{mode});
  ensure(typeof now==='function'&&finite(timeOrigin),'BROKER_CLIENT_CONFIG');
  this.provenance=verifyFrozenBrokerProvenance({binaryPath,sourcePath,expectedBinarySha,expectedSourceSha});
  this.receipt=receipt;
  this.mode=mode;
  this.binaryPath=binaryPath;
  this.env=env;
  this.now=now;
  this.timeOrigin=timeOrigin;

  this.child=null;
  this.pid=null;
  this.exited=false;
  this.exitCode=null;
  this.exitPromise=null;
  this.nextReqId=0;
  this.pending=new Map();
  this.jobWaiters=new Map();
  this.jobEvents=new Map();
  this.helloAnchor=null;
  this.cutoffLocked=false;
  this.lineBuffer='';
  this.stderrLog='';
 }

 start(){
  ensure(!this.child,'BROKER_ALREADY_STARTED');
  const exitDef=deferred();
  this.exitPromise=exitDef.promise;
  this.child=spawn(this.binaryPath,[`--mode=${this.mode}`],{
   env:scrubEnv(this.env),
   shell:false,
   windowsHide:true,
   stdio:['pipe','pipe','pipe'],
  });
  ensure(this.child&&Number.isSafeInteger(this.child.pid)&&this.child.pid>0,'BROKER_SPAWN_FAILED');
  this.pid=this.child.pid;
  this.child.stdout.setEncoding('utf8');
  this.child.stderr.setEncoding('utf8');
  this.child.stdout.on('data',chunk=>this.onStdoutData(chunk));
  this.child.stderr.on('data',chunk=>{if(this.stderrLog.length<4096)this.stderrLog+=chunk;});
  this.child.on('close',(code,signal)=>{
   this.exited=true;
   this.exitCode=code;
   for(const w of this.pending.values())w.reject(new Error('TIMING_R1_BROKER_EXITED'));
   this.pending.clear();
   for(const jw of this.jobWaiters.values())jw.resolve({exitCode:null,signal:'BROKER_EXITED',stdout:'',stderr:'',outputBytes:0,outputBudgetExceeded:false});
   this.jobWaiters.clear();
   exitDef.resolve({exitCode:code,signal:signal??null});
  });
  this.child.on('error',error=>{
   for(const w of this.pending.values())w.reject(error);
   this.pending.clear();
  });
  return this.pid;
 }

 onStdoutData(chunk){
  this.lineBuffer+=chunk;
  let nl;
  while((nl=this.lineBuffer.indexOf('\n'))!==-1){
   const line=this.lineBuffer.slice(0,nl).replace(/\r$/,'');
   this.lineBuffer=this.lineBuffer.slice(nl+1);
   if(!line)continue;
   let msg;
   try{msg=JSON.parse(line);}catch{continue;}
   if(msg.type==='job-exited'&&typeof msg.jobId==='string'){
    const w=this.jobWaiters.get(msg.jobId);
    if(w){this.jobWaiters.delete(msg.jobId);w.resolve(msg);}
    else this.jobEvents.set(msg.jobId,msg);
    continue;
   }
   if(Number.isSafeInteger(msg.reqId)&&this.pending.has(msg.reqId)){
    const w=this.pending.get(msg.reqId);
    this.pending.delete(msg.reqId);
    w.resolve(msg);
   }
  }
 }

 sendRequest(payload,{timeoutMs=5000,allowOversizeForTest=false}={}){
  ensure(this.child&&!this.exited&&this.child.stdin&&!this.child.stdin.destroyed,'BROKER_NOT_RUNNING');
  const reqId=++this.nextReqId;
  const body={...payload,reqId};
  const line=JSON.stringify(body);
  if(!allowOversizeForTest){
   ensure(Buffer.byteLength(line,'utf8')<=MAX_CONTROL_LINE_BYTES,'CONTROL_LINE_TOO_LARGE');
  }
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{this.pending.delete(reqId);reject(new Error('TIMING_R1_BROKER_RPC_TIMEOUT'));},Math.max(1,timeoutMs));
   this.pending.set(reqId,{
    resolve:v=>{clearTimeout(timer);resolve(v);},
    reject:e=>{clearTimeout(timer);reject(e);},
   });
   this.child.stdin.write(line+'\n');
  });
 }

 sendRawLine(rawLine,{timeoutMs=2000}={}){
  ensure(this.child&&!this.exited&&this.child.stdin&&!this.child.stdin.destroyed,'BROKER_NOT_RUNNING');
  return new Promise((resolve,reject)=>{
   const onOnce=chunk=>{
    const nl=chunk.indexOf('\n');
    if(nl!==-1){
     clearTimeout(timer);
     this.child.stdout.off('data',onOnce);
     try{resolve(JSON.parse(chunk.slice(0,nl).trim()));}catch{resolve({ok:false,reason:'UNPARSEABLE'});}
    }
   };
   const timer=setTimeout(()=>{this.child.stdout.off('data',onOnce);reject(new Error('TIMING_R1_RAW_LINE_TIMEOUT'));},timeoutMs);
   this.child.stdout.on('data',onOnce);
   this.child.stdin.write(rawLine+'\n');
  });
 }

 async hello(sessionId){
  ensure(typeof sessionId==='string'&&sessionId.length>0&&sessionId.length<=80,'SESSION_ID');
  const helloSentParentMs=this.now();
  const reply=await this.sendRequest({type:'hello',sessionId},{timeoutMs:2000});
  const helloRecvParentMs=this.now();
  ensure(reply?.ok===true&&reply.type==='hello-ack','BROKER_HELLO_FAILED');
  ensure(reply.sessionId===sessionId&&reply.mode===this.mode,'BROKER_HELLO_IDENTITY');
  const rtt=helloRecvParentMs-helloSentParentMs;
  ensure(finite(helloSentParentMs)&&finite(helloRecvParentMs)&&rtt>=0&&rtt<=1000,'BROKER_HELLO_RTT');
  ensure(Number.isSafeInteger(reply.brokerHelloTick)&&reply.brokerHelloTick>=0&&Number.isSafeInteger(reply.brokerTickFrequency)&&reply.brokerTickFrequency>0,'BROKER_HELLO_TICKS');
  this.helloAnchor={
   sessionId,
   brokerPid:reply.brokerPid,
   brokerHelloTick:reply.brokerHelloTick,
   brokerTickFrequency:reply.brokerTickFrequency,
   helloSentParentMs,
   helloRecvParentMs,
   helloRttMs:rtt,
  };
  return this.helloAnchor;
 }

 async setCleanupCutoff({cleanupDeadlineParentMs}){
  ensure(this.helloAnchor!==null,'BROKER_HELLO_REQUIRED');
  ensure(finite(cleanupDeadlineParentMs),'CLEANUP_DEADLINE_INVALID');
  const cutoffDeltaFromHelloRecvMs=cleanupDeadlineParentMs-this.helloAnchor.helloRecvParentMs;
  const reply=await this.sendRequest({
   type:'set-cleanup-cutoff',
   sessionId:this.helloAnchor.sessionId,
   brokerHelloTick:this.helloAnchor.brokerHelloTick,
   brokerTickFrequency:this.helloAnchor.brokerTickFrequency,
   helloSentParentMs:this.helloAnchor.helloSentParentMs,
   helloRecvParentMs:this.helloAnchor.helloRecvParentMs,
   cleanupDeadlineParentMs,
   cutoffDeltaFromHelloRecvMs,
  },{timeoutMs:2000});
  if(reply?.ok===true||reply?.expiredBeforeReceipt===true)this.cutoffLocked=true;
  return reply;
 }

 waitJobExit(jobId){
  if(this.jobEvents.has(jobId)){
   const ev=this.jobEvents.get(jobId);
   this.jobEvents.delete(jobId);
   return Promise.resolve(ev);
  }
  const d=deferred();
  this.jobWaiters.set(jobId,d);
  return d.promise;
 }

 async launch({scopeId,profile,simulateAssignFailure}={}){
  const payload={type:'launch',scopeId,profile};
  if(simulateAssignFailure!==undefined)payload.simulateAssignFailure=simulateAssignFailure;
  return this.sendRequest(payload,{timeoutMs:5000});
 }

 async terminate(jobId){
  if(this.exited)return {ok:false,reason:'BROKER_EXITED'};
  return this.sendRequest({type:'terminate',jobId},{timeoutMs:4000});
 }

 async verify(jobId){
  if(this.exited){
   return {ok:false,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[],reason:'BROKER_EXITED_PROOF_UNAVAILABLE'};
  }
  const res=await this.sendRequest({type:'verify',jobId},{timeoutMs:4000});
  if(!res||res.ok!==true||res.verified!==true||res.descendantsChecked!==true){
   return {
    ok:Boolean(res?.ok),
    exited:false,
    verified:false,
    descendantsChecked:Boolean(res?.descendantsChecked),
    rootExited:Boolean(res?.rootExited),
    remainingPids:Array.isArray(res?.remainingPids)?res.remainingPids:[],
    reason:res?.reason??'CLEANUP_PROOF_MISSING',
   };
  }
  return res;
 }

 async shutdown({timeoutMs=4000}={}){
  if(!this.child||this.exited)return {ok:true,alreadyExited:true};
  let reply=null;
  try{
   reply=await this.sendRequest({type:'shutdown'},{timeoutMs});
  }catch(error){
   reply={ok:false,allVerifiedEmpty:false,reason:error?.message??'SHUTDOWN_FAILED'};
  }
  try{this.child.stdin.end();}catch{}
  await Promise.race([this.exitPromise,new Promise(resolve=>setTimeout(resolve,timeoutMs))]);
  return {reply,exited:this.exited,exitCode:this.exitCode};
 }

 destroyStdinForEof(){
  if(this.child&&this.child.stdin&&!this.child.stdin.destroyed){
   this.child.stdin.destroy();
  }
 }
}

/**
 * Concrete Win32 Job-Object containment backend implementing the V3 atomic
 * pre-execution launchContained / terminateContainer / verifyContainerExited contract.
 */
export class Win32JobContainmentBackend {
 constructor({brokerClient,defaultProfile='power_query_exact'}={}){
  ensure(brokerClient instanceof Win32JobBrokerClient,'WIN32_BROKER_CLIENT_REQUIRED');
  this.broker=brokerClient;
  this.defaultProfile=defaultProfile;
  this.treeBounded=true;
  this.preExecutionBound=true;
  this.survivesWorkerTermination=true;
  this.kind='win32-job-object-broker-v3';
 }

 async launchContained(_spec,onChunk,{scopeId,profile,simulateAssignFailure,cleanupDeadlineEpochMs=null,now=this.broker.now,timeOrigin=this.broker.timeOrigin,onPreResume=null,onRollback=null}={}){
  if(isCleanupCutoffExpired({cleanupDeadlineEpochMs,now,timeOrigin})){
   ensure(false,'CLEANUP_ALREADY_EXPIRED');
  }
  const res=await this.broker.launch({
   scopeId,
   profile:profile??this.defaultProfile,
   simulateAssignFailure,
  });
  if(!res||res.ok!==true){
   if(res?.rolledBack===true){
    onRollback?.({scopeId,pid:res.pid??null,rolledBack:true,reason:res.reason??'ASSIGN_FAILED'});
   }
   throw new Error(res?.reason??'BROKER_LAUNCH_FAILED');
  }

  const binding={
   scopeId,
   containerId:res.jobId,
   pid:res.pid,
   identityToken:res.identityToken,
  };
  if(typeof onPreResume==='function'){
   try{
    await onPreResume(binding);
   }catch(error){
    await this.broker.terminate(res.jobId).catch(()=>{});
    await this.broker.verify(res.jobId).catch(()=>{});
    onRollback?.({scopeId,containerId:res.jobId,pid:res.pid,rolledBack:true,reason:error?.message??'REGISTRATION_FAILED'});
    throw error;
   }
  }

  const completion=this.broker.waitJobExit(res.jobId).then(ev=>{
   if(ev.stdout)onChunk?.('stdout',Buffer.from(ev.stdout,'utf8'));
   if(ev.stderr)onChunk?.('stderr',Buffer.from(ev.stderr,'utf8'));
   return {
    exitCode:ev.exitCode,
    signal:ev.signal??null,
    stdout:ev.stdout??'',
    stderr:ev.stderr??'',
    outputBytes:ev.outputBytes??0,
    outputBudgetExceeded:ev.outputBudgetExceeded===true,
   };
  });

  return {
   pid:res.pid,
   containerId:res.jobId,
   identityToken:res.identityToken,
   preExecutionBound:res.preExecutionBound===true,
   survivesWorkerTermination:res.survivesWorkerTermination===true,
   completion,
  };
 }

 async terminateContainer(entry,{cleanupDeadlineEpochMs=null,deadlineAt=null,now=this.broker.now,timeOrigin=this.broker.timeOrigin}={}){
  if(isCleanupCutoffExpired({cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin})){
   return {ok:false,reason:'CLEANUP_ALREADY_EXPIRED'};
  }
  return this.broker.terminate(entry.containerId);
 }

 async verifyContainerExited(entry,{cleanupDeadlineEpochMs=null,deadlineAt=null,now=this.broker.now,timeOrigin=this.broker.timeOrigin}={}){
  if(isCleanupCutoffExpired({cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin})){
   return {exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[entry.pid],reason:'CLEANUP_ALREADY_EXPIRED'};
  }
  const proof=await this.broker.verify(entry.containerId);
  return {
   exited:proof.exited===true&&proof.verified===true&&proof.descendantsChecked===true&&proof.rootExited===true&&Array.isArray(proof.remainingPids)&&proof.remainingPids.length===0,
   verified:proof.verified===true,
   descendantsChecked:proof.descendantsChecked===true,
   rootExited:proof.rootExited===true,
   remainingPids:Array.isArray(proof.remainingPids)?proof.remainingPids:[entry.pid],
   reason:proof.reason??null,
  };
 }
}
