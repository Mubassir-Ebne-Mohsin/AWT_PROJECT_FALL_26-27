import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {ensure,finite} from './timing-r1-core.mjs';
import {fileHash,isCleanupCutoffExpired,isVerifiedExitProof,scrubEnv} from './timing-r1-native-v3.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
export const WIN32_CONTAINMENT_V4_PROPOSAL_SHA='4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3';
export const BROKER_V2_SOURCE_SHA='145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8';
export const FROZEN_BROKER_V2_BINARY_SHA='3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f';
export const MAX_CONTROL_LINE_BYTES=4096;

export const DEFAULT_BROKER_V2_EXE=path.resolve(here,'../native/timing-r1-win32-job-broker-v2.exe');
export const DEFAULT_BROKER_V2_SRC=path.resolve(here,'../native/timing-r1-win32-job-broker-v2.cs');

const utf8FatalDecoder=new TextDecoder('utf-8',{fatal:true});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

export function assertWin32ContainmentV4Approval(receipt,{mode='power-query'}={}){
 ensure(mode==='power-query'||mode==='controlled-self-test','BROKER_MODE');
 ensure(
  receipt&&
  receipt.proposalSha256===WIN32_CONTAINMENT_V4_PROPOSAL_SHA&&
  receipt.brokerV2EngineeringApproved===true,
  'BROKER_V4_NOT_APPROVED',
 );
 if(mode==='controlled-self-test'){
  ensure(receipt.isolatedControlledNativeContainmentTestsApproved===true,'CONTROLLED_NATIVE_TESTS_NOT_APPROVED');
 }
 return true;
}

export function verifyFrozenBrokerV2Provenance({
 binaryPath=DEFAULT_BROKER_V2_EXE,
 sourcePath=DEFAULT_BROKER_V2_SRC,
 expectedBinarySha=FROZEN_BROKER_V2_BINARY_SHA,
 expectedSourceSha=BROKER_V2_SOURCE_SHA,
}={}){
 ensure(typeof expectedBinarySha==='string'&&/^[a-f0-9]{64}$/.test(expectedBinarySha),'FROZEN_BROKER_V2_NOT_COMPILED');
 ensure(fs.existsSync(binaryPath),'FROZEN_BROKER_V2_BINARY_MISSING');
 ensure(fs.existsSync(sourcePath),'FROZEN_BROKER_V2_SOURCE_MISSING');
 const actualBinarySha=fileHash(binaryPath);
 const actualSourceSha=fileHash(sourcePath);
 ensure(actualBinarySha===expectedBinarySha,'FROZEN_BROKER_V2_BINARY_HASH_MISMATCH');
 ensure(actualSourceSha===expectedSourceSha,'FROZEN_BROKER_V2_SOURCE_HASH_MISMATCH');
 return {binaryPath,sourcePath,binarySha256:actualBinarySha,sourceSha256:actualSourceSha};
}

/**
 * Corrective parent-owned Win32 Job-Object broker client (V2 / Protocol V4).
 * Addresses Codex review Findings 1-4:
 * 1. Explicit 2-phase launch (suspended) -> parent registration -> resume protocol.
 * 2. Fail-closed verified rollback support (never fabricates rolledBack:true).
 * 3. Shared absolute remaining-budget clamping across every RPC and shutdown wait,
 *    with post-receipt proof expiry checks.
 * 4. Strict 4096-byte UTF-8 receiving frame enforcement with bounded raw Buffer
 *    storage, fragmented/multibyte support, immediate oversize/malformed rejection,
 *    safe pending settlement, and fail-closed owned-job cleanup.
 */
export class Win32JobBrokerClientV2 {
 constructor({
  receipt,
  mode='power-query',
  binaryPath=DEFAULT_BROKER_V2_EXE,
  sourcePath=DEFAULT_BROKER_V2_SRC,
  expectedBinarySha=FROZEN_BROKER_V2_BINARY_SHA,
  expectedSourceSha=BROKER_V2_SOURCE_SHA,
  env=process.env,
  now=()=>performance.now(),
  timeOrigin=performance.timeOrigin,
  setTimer=(fn,ms)=>setTimeout(fn,ms),
  clearTimer=id=>clearTimeout(id),
  onProtocolFault=null,
  syntheticTransport=false,
  transportFactory=null,
 }={}){
  ensure(mode==='power-query'||mode==='controlled-self-test','BROKER_MODE');
  ensure(typeof now==='function'&&finite(timeOrigin)&&typeof setTimer==='function'&&typeof clearTimer==='function','BROKER_CLIENT_CONFIG');
  if(syntheticTransport){
   ensure(typeof transportFactory==='function','SYNTHETIC_TRANSPORT_FACTORY_REQUIRED');
   this.provenance={synthetic:true,binarySha256:null,sourceSha256:null};
  }else{
   assertWin32ContainmentV4Approval(receipt,{mode});
   this.provenance=verifyFrozenBrokerV2Provenance({binaryPath,sourcePath,expectedBinarySha,expectedSourceSha});
  }
  this.receipt=receipt??null;
  this.mode=mode;
  this.binaryPath=binaryPath;
  this.env=env;
  this.now=now;
  this.timeOrigin=timeOrigin;
  this.setTimer=setTimer;
  this.clearTimer=clearTimer;
  this.onProtocolFault=typeof onProtocolFault==='function'?onProtocolFault:null;
  this.syntheticTransport=syntheticTransport===true;
  this.transportFactory=transportFactory;

  this.child=null;
  this.pid=null;
  this.exited=false;
  this.exitCode=null;
  this.exitSignal=null;
  this.exitPromise=null;
  this.nextReqId=0;
  this.pending=new Map();
  this.jobWaiters=new Map();
  this.jobEvents=new Map();
  this.helloAnchor=null;
  this.cutoffLocked=false;
  this.lockedCleanupDeadlineParentMs=null;
  this.rxBuf=Buffer.alloc(0);
  this.stderrLog='';
  this.protocolFault=null;
  this.verifiedShutdownEvidence=null;
  this.lastShutdownReply=null;
 }

 get rxBufferedBytes(){
  return this.rxBuf.length;
 }

 start(){
  ensure(!this.child,'BROKER_ALREADY_STARTED');
  const exitDef=deferred();
  this.exitPromise=exitDef.promise;
  if(this.syntheticTransport){
   this.child=this.transportFactory({mode:this.mode,env:scrubEnv(this.env)});
  }else{
   this.child=spawn(this.binaryPath,[`--mode=${this.mode}`],{
    env:scrubEnv(this.env),
    shell:false,
    windowsHide:true,
    stdio:['pipe','pipe','pipe'],
   });
  }
  ensure(this.child&&Number.isSafeInteger(this.child.pid)&&this.child.pid>0,'BROKER_SPAWN_FAILED');
  this.pid=this.child.pid;
  // Finding 4: Never call stdout.setEncoding('utf8') with unbounded string concat; keep raw Buffer bytes.
  this.child.stdout.on('data',chunk=>this.onStdoutData(chunk));
  if(this.child.stderr&&typeof this.child.stderr.on==='function'){
   this.child.stderr.on('data',chunk=>{
    const text=Buffer.isBuffer(chunk)?chunk.toString('utf8'):String(chunk);
    if(this.stderrLog.length<4096)this.stderrLog+=text.slice(0,4096-this.stderrLog.length);
   });
  }
  this.child.on('close',(code,signal)=>{
   this.exited=true;
   this.exitCode=code;
   this.exitSignal=signal??null;
   const errMsg=this.protocolFault?`TIMING_R1_${this.protocolFault.reason}`:'TIMING_R1_BROKER_EXITED';
   for(const w of this.pending.values())w.reject(new Error(errMsg));
   this.pending.clear();
   for(const jw of this.jobWaiters.values()){
    jw.resolve({exitCode:null,signal:this.protocolFault?this.protocolFault.reason:'BROKER_EXITED',stdout:'',stderr:'',outputBytes:0,outputBudgetExceeded:false,protocolFault:Boolean(this.protocolFault)});
   }
   this.jobWaiters.clear();
   exitDef.resolve({exitCode:code,signal:signal??null});
  });
  this.child.on('error',error=>{
   for(const w of this.pending.values())w.reject(error);
   this.pending.clear();
  });
  return this.pid;
 }

 triggerProtocolFault(reason,bytesObserved){
  if(this.protocolFault)return this.protocolFault;
  this.protocolFault={reason,bytesObserved,atMs:this.now()};
  this.rxBuf=Buffer.alloc(0);
  const err=new Error(`TIMING_R1_${reason}`);
  for(const w of this.pending.values())w.reject(err);
  this.pending.clear();
  for(const jw of this.jobWaiters.values()){
   jw.resolve({exitCode:null,signal:reason,stdout:'',stderr:'',outputBytes:0,outputBudgetExceeded:false,protocolFault:true});
  }
  this.jobWaiters.clear();
  this.destroyStdinForEof();
  if(this.onProtocolFault){
   try{this.onProtocolFault(this.protocolFault);}catch{}
  }
  return this.protocolFault;
 }

 onStdoutData(chunk){
  if(this.protocolFault)return;
  const incoming=Buffer.isBuffer(chunk)?chunk:Buffer.from(String(chunk),'utf8');
  let offset=0;
  while(offset<incoming.length){
   const nl=incoming.indexOf(0x0a,offset);
   if(nl===-1){
    const seg=incoming.subarray(offset);
    const projected=this.rxBuf.length+seg.length;
    if(projected>MAX_CONTROL_LINE_BYTES+1){
     this.triggerProtocolFault('BROKER_RESPONSE_TOO_LARGE',projected);
     return;
    }
    if(projected===MAX_CONTROL_LINE_BYTES+1){
     const lastByte=seg.length>0?seg[seg.length-1]:this.rxBuf[this.rxBuf.length-1];
     if(lastByte!==0x0d){
      this.triggerProtocolFault('BROKER_RESPONSE_TOO_LARGE',projected);
      return;
     }
    }
    this.rxBuf=this.rxBuf.length===0?Buffer.from(seg):Buffer.concat([this.rxBuf,seg]);
    return;
   }

   const seg=incoming.subarray(offset,nl);
   offset=nl+1;
   const combinedLen=this.rxBuf.length+seg.length;
   const hasTrailingCr=seg.length>0
    ?seg[seg.length-1]===0x0d
    :(this.rxBuf.length>0&&this.rxBuf[this.rxBuf.length-1]===0x0d);
   const payloadLen=hasTrailingCr?combinedLen-1:combinedLen;

   if(payloadLen>MAX_CONTROL_LINE_BYTES){
    this.triggerProtocolFault('BROKER_RESPONSE_TOO_LARGE',payloadLen);
    return;
   }

   let frameBuf=this.rxBuf.length===0?seg:Buffer.concat([this.rxBuf,seg]);
   this.rxBuf=Buffer.alloc(0);
   if(hasTrailingCr&&frameBuf.length>0){
    frameBuf=frameBuf.subarray(0,frameBuf.length-1);
   }
   if(frameBuf.length===0)continue;

   let line;
   try{
    line=utf8FatalDecoder.decode(frameBuf);
   }catch{
    this.triggerProtocolFault('BROKER_RESPONSE_INVALID_UTF8',frameBuf.length);
    return;
   }

   let msg;
   try{
    msg=JSON.parse(line);
   }catch{
    this.triggerProtocolFault('BROKER_RESPONSE_MALFORMED_JSON',frameBuf.length);
    return;
   }
   if(!msg||typeof msg!=='object'||Array.isArray(msg)){
    this.triggerProtocolFault('BROKER_RESPONSE_MALFORMED_JSON',frameBuf.length);
    return;
   }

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

 computeRemainingBudget({cleanupDeadlineEpochMs=null,deadlineAt=null,now=this.now,timeOrigin=this.timeOrigin,timeoutMs=5000}={}){
  const current=now();
  if(!finite(current)){
   return {remainingMs:0,exactRemainingMs:0,cutoffExpired:true,hasCutoff:true,effectiveDeadlineAt:current};
  }
  const cutoffs=[];
  if(finite(this.lockedCleanupDeadlineParentMs))cutoffs.push(this.lockedCleanupDeadlineParentMs);
  if(finite(deadlineAt))cutoffs.push(deadlineAt);
  if(finite(cleanupDeadlineEpochMs)&&finite(timeOrigin))cutoffs.push(cleanupDeadlineEpochMs-timeOrigin);
  const hasCutoff=cutoffs.length>0;
  const cutoffAt=hasCutoff?Math.min(...cutoffs):Infinity;
  if(hasCutoff&&current>=cutoffAt){
   return {remainingMs:0,exactRemainingMs:0,cutoffExpired:true,hasCutoff:true,effectiveDeadlineAt:cutoffAt};
  }
  const capTimeout=finite(timeoutMs)&&timeoutMs>0?timeoutMs:5000;
  const exactRemaining=hasCutoff?Math.min(capTimeout,cutoffAt-current):capTimeout;
  if(exactRemaining<=0){
   return {remainingMs:0,exactRemainingMs:0,cutoffExpired:true,hasCutoff,effectiveDeadlineAt:cutoffAt};
  }
  return {
   remainingMs:Math.max(1,Math.floor(exactRemaining)),
   exactRemainingMs:exactRemaining,
   cutoffExpired:false,
   hasCutoff,
   effectiveDeadlineAt:Math.min(cutoffAt,current+capTimeout),
  };
 }

 sendRequest(payload,{timeoutMs=5000,cleanupDeadlineEpochMs=null,deadlineAt=null,now=this.now,timeOrigin=this.timeOrigin,allowOversizeForTest=false}={}){
  if(this.protocolFault){
   return Promise.reject(new Error(`TIMING_R1_${this.protocolFault.reason}`));
  }
  ensure(this.child&&!this.exited&&this.child.stdin&&!this.child.stdin.destroyed,'BROKER_NOT_RUNNING');
  const budget=this.computeRemainingBudget({cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin,timeoutMs});
  if(budget.cutoffExpired){
   return Promise.reject(new Error('TIMING_R1_CLEANUP_ALREADY_EXPIRED'));
  }

  const reqId=++this.nextReqId;
  const body={...payload,reqId};
  const line=JSON.stringify(body);
  if(!allowOversizeForTest){
   ensure(Buffer.byteLength(line,'utf8')<=MAX_CONTROL_LINE_BYTES,'CONTROL_LINE_TOO_LARGE');
  }
  return new Promise((resolve,reject)=>{
   const timer=this.setTimer(()=>{
    this.pending.delete(reqId);
    reject(new Error(budget.hasCutoff&&now()>=budget.effectiveDeadlineAt?'TIMING_R1_CLEANUP_ALREADY_EXPIRED':'TIMING_R1_BROKER_RPC_TIMEOUT'));
   },budget.remainingMs);
   this.pending.set(reqId,{
    resolve:v=>{this.clearTimer(timer);resolve(v);},
    reject:e=>{this.clearTimer(timer);reject(e);},
   });
   this.child.stdin.write(line+'\n');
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
  if(reply?.ok===true||reply?.expiredBeforeReceipt===true){
   this.cutoffLocked=true;
   if(this.lockedCleanupDeadlineParentMs===null){
    this.lockedCleanupDeadlineParentMs=cleanupDeadlineParentMs;
   }
  }
  return reply;
 }

 waitJobExit(jobId){
  if(this.jobEvents.has(jobId)){
   const ev=this.jobEvents.get(jobId);
   this.jobEvents.delete(jobId);
   return Promise.resolve(ev);
  }
  if(this.protocolFault){
   return Promise.resolve({exitCode:null,signal:this.protocolFault.reason,stdout:'',stderr:'',outputBytes:0,outputBudgetExceeded:false,protocolFault:true});
  }
  const d=deferred();
  this.jobWaiters.set(jobId,d);
  return d.promise;
 }

 async launch({scopeId,profile,simulateAssignFailure}={},budgetOpts={}){
  const payload={type:'launch',scopeId,profile};
  if(simulateAssignFailure!==undefined)payload.simulateAssignFailure=simulateAssignFailure;
  return this.sendRequest(payload,{timeoutMs:5000,...budgetOpts});
 }

 async resume(jobId,budgetOpts={}){
  ensure(typeof jobId==='string'&&jobId.length>0,'MISSING_JOB_ID');
  return this.sendRequest({type:'resume',jobId},{timeoutMs:4000,...budgetOpts});
 }

 async terminate(jobId,budgetOpts={}){
  if(this.protocolFault)return {ok:false,inBudget:false,reason:this.protocolFault.reason};
  if(this.exited)return {ok:false,inBudget:false,reason:'BROKER_EXITED'};
  const budget=this.computeRemainingBudget({timeoutMs:4000,...budgetOpts});
  if(budget.cutoffExpired){
   return {ok:false,inBudget:false,reason:'CLEANUP_ALREADY_EXPIRED'};
  }
  const res=await this.sendRequest({type:'terminate',jobId},{timeoutMs:4000,...budgetOpts});
  const post=this.computeRemainingBudget({timeoutMs:4000,...budgetOpts});
  if(post.cutoffExpired){
   return {ok:false,terminated:Boolean(res?.terminated),inBudget:false,lateAfterCutoff:true,reason:'CLEANUP_ALREADY_EXPIRED'};
  }
  return res;
 }

 async verify(jobId,budgetOpts={}){
  if(this.protocolFault){
   return {ok:false,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[],reason:this.protocolFault.reason};
  }
  if(this.exited){
   return {ok:false,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[],reason:'BROKER_EXITED_PROOF_UNAVAILABLE'};
  }
  const budget=this.computeRemainingBudget({timeoutMs:4000,...budgetOpts});
  if(budget.cutoffExpired){
   return {ok:false,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[],reason:'CLEANUP_ALREADY_EXPIRED'};
  }
  const res=await this.sendRequest({type:'verify',jobId},{timeoutMs:4000,...budgetOpts});
  const post=this.computeRemainingBudget({timeoutMs:4000,...budgetOpts});
  if(post.cutoffExpired){
   return {
    ok:false,
    exited:false,
    verified:false,
    descendantsChecked:false,
    rootExited:false,
    lateAfterCutoff:true,
    remainingPids:Array.isArray(res?.remainingPids)?res.remainingPids:[],
    reason:'CLEANUP_PROOF_LATE_AFTER_CUTOFF',
   };
  }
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

 async shutdown({cleanupDeadlineEpochMs=null,deadlineAt=null,now=this.now,timeOrigin=this.timeOrigin,timeoutMs=4000}={}){
  // Distinguish never-started client, repeated call after cached in-budget verified shutdown,
  // and unverified/crashed/late already-exited broker (never infer verification from !protocolFault or exitCode===0).
  if(!this.child){
   return {
    ok:true,
    neverStarted:true,
    alreadyExited:false,
    exited:true,
    exitCode:null,
    signal:null,
    inBudgetVerified:false,
    freshVerification:false,
    historicalInBudgetVerified:false,
    historicalShutdownProof:null,
    reply:null,
    reason:'BROKER_NEVER_STARTED',
   };
  }
  if(this.exited){
   if(this.verifiedShutdownEvidence!==null){
    return {
     ok:true,
     neverStarted:false,
     alreadyExited:true,
     exited:true,
     exitCode:this.exitCode,
     signal:this.exitSignal,
     inBudgetVerified:false,
     freshVerification:false,
     historicalInBudgetVerified:true,
     historicalShutdownProof:this.verifiedShutdownEvidence,
     reply:this.verifiedShutdownEvidence.reply,
     reason:'PRIOR_VERIFIED_SHUTDOWN_CACHED',
    };
   }
   const exitedBudget=this.computeRemainingBudget({cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin,timeoutMs});
   return {
    ok:false,
    neverStarted:false,
    alreadyExited:true,
    exited:true,
    exitCode:this.exitCode,
    signal:this.exitSignal,
    inBudgetVerified:false,
    freshVerification:false,
    historicalInBudgetVerified:false,
    historicalShutdownProof:null,
    expiredBeforeShutdown:exitedBudget.cutoffExpired,
    reply:this.lastShutdownReply,
    reason:this.protocolFault
     ?this.protocolFault.reason
     :(exitedBudget.cutoffExpired?'BROKER_EXITED_PROOF_UNAVAILABLE_AFTER_CUTOFF':'BROKER_EXITED_PROOF_UNAVAILABLE'),
   };
  }
  // Finding 3: ONE single shared deadline governs both shutdown RPC AND broker exit wait.
  const budget=this.computeRemainingBudget({cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin,timeoutMs});
  const sharedEnd=budget.effectiveDeadlineAt;
  if(budget.cutoffExpired||this.protocolFault){
   this.destroyStdinForEof();
   const failReply={ok:false,allVerifiedEmpty:false,inBudgetVerified:false,reason:this.protocolFault?this.protocolFault.reason:'CLEANUP_ALREADY_EXPIRED'};
   this.lastShutdownReply=failReply;
   return {
    ok:false,
    reply:failReply,
    exited:this.exited,
    exitCode:this.exitCode,
    signal:this.exitSignal,
    inBudgetVerified:false,
    freshVerification:false,
    historicalInBudgetVerified:false,
    historicalShutdownProof:null,
    expiredBeforeShutdown:budget.cutoffExpired,
    reason:failReply.reason,
   };
  }

  let reply=null;
  try{
   reply=await this.sendRequest({type:'shutdown'},{deadlineAt:sharedEnd,now,timeOrigin,timeoutMs});
  }catch(error){
   reply={ok:false,allVerifiedEmpty:false,inBudgetVerified:false,reason:error?.message??'SHUTDOWN_FAILED'};
  }
  this.lastShutdownReply=reply;
  try{this.child.stdin.end();}catch{}

  const remExitMs=sharedEnd-now();
  if(!this.exited&&remExitMs>0){
   let exitTimer=null;
   await Promise.race([
    this.exitPromise,
    new Promise(resolve=>{exitTimer=this.setTimer(resolve,Math.max(1,Math.floor(remExitMs)));}),
   ]);
   if(exitTimer!==null)this.clearTimer(exitTimer);
  }
  if(!this.exited){
   this.destroyStdinForEof();
  }
  const completedAtMs=now();
  const finishedInBudget=completedAtMs<sharedEnd;
  const cleanExit=this.exited===true&&this.exitCode===0&&this.exitSignal===null;
  const emptyReply=Boolean(
   reply?.ok===true&&
   reply?.shutdown===true&&
   reply?.allVerifiedEmpty===true&&
   reply?.inBudgetVerified!==false&&
   (reply?.unresolvedCount===undefined||reply.unresolvedCount===0),
  );
  const inBudgetVerified=Boolean(finishedInBudget&&!this.protocolFault&&cleanExit&&emptyReply);
  if(inBudgetVerified&&this.verifiedShutdownEvidence===null){
   this.verifiedShutdownEvidence=Object.freeze({
    verifiedWithinOriginalDeadline:true,
    completedAtMs,
    sharedDeadlineAtMs:sharedEnd,
    exitCode:this.exitCode,
    reply:Object.freeze({...reply}),
   });
  }
  return {
   ok:inBudgetVerified,
   reply,
   exited:this.exited,
   exitCode:this.exitCode,
   signal:this.exitSignal,
   inBudgetVerified,
   freshVerification:inBudgetVerified,
   historicalInBudgetVerified:false,
   historicalShutdownProof:this.verifiedShutdownEvidence,
   expiredBeforeShutdown:false,
   expiredDuringShutdown:!finishedInBudget,
  };
 }

 destroyStdinForEof(){
  if(this.child&&this.child.stdin&&!this.child.stdin.destroyed){
   try{this.child.stdin.destroy();}catch{}
  }
 }
}

/**
 * Corrective Win32 Job-Object containment backend (V2 / Protocol V4).
 * - Enforces true pre-resume parent registration (launch [suspended] -> onPreResume -> resume).
 * - Never fabricates rolledBack:true when termination/verification/RPC fails or budget expires;
 *   preserves unresolved ownership on unverified rollback.
 * - Clamps every operation to the shared immutable cleanup budget and invalidates late proof.
 */
export class Win32JobContainmentBackendV2 {
 constructor({brokerClient,defaultProfile='power_query_exact'}={}){
  ensure(brokerClient instanceof Win32JobBrokerClientV2,'WIN32_BROKER_CLIENT_V2_REQUIRED');
  this.broker=brokerClient;
  this.defaultProfile=defaultProfile;
  this.treeBounded=true;
  this.preExecutionBound=true;
  this.survivesWorkerTermination=true;
  this.kind='win32-job-object-broker-v4';
  this.unresolvedRollbacks=[];
 }

 async rollbackJobStrict({
  scopeId,
  containerId,
  pid,
  causeReason,
  cleanupDeadlineEpochMs=null,
  deadlineAt=null,
  now=this.broker.now,
  timeOrigin=this.broker.timeOrigin,
  onRollback=null,
  onUnresolved=null,
 }){
  const budgetOpts={cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin};
  const preExpired=isCleanupCutoffExpired(budgetOpts)||this.broker.computeRemainingBudget(budgetOpts).cutoffExpired;
  if(preExpired){
   const record={
    scopeId,
    containerId,
    pid,
    rolledBack:false,
    verified:false,
    proof:null,
    reason:'CLEANUP_ALREADY_EXPIRED',
    causeReason,
   };
   this.unresolvedRollbacks.push(record);
   onRollback?.(record);
   onUnresolved?.(record);
   return record;
  }

  let termRes=null;
  let termError=null;
  try{
   termRes=await this.broker.terminate(containerId,budgetOpts);
  }catch(error){
   termError=error;
  }

  let proof=null;
  let verifyError=null;
  const midExpired=isCleanupCutoffExpired(budgetOpts)||this.broker.computeRemainingBudget(budgetOpts).cutoffExpired;
  if(!midExpired){
   try{
    proof=await this.broker.verify(containerId,budgetOpts);
   }catch(error){
    verifyError=error;
   }
  }else{
   verifyError=new Error('TIMING_R1_CLEANUP_ALREADY_EXPIRED');
  }

  const postExpired=isCleanupCutoffExpired(budgetOpts)||this.broker.computeRemainingBudget(budgetOpts).cutoffExpired;
  const termOk=!termError&&termRes?.ok===true&&termRes?.inBudget!==false;
  const verifiedRollback=Boolean(termOk&&!verifyError&&!postExpired&&isVerifiedExitProof(proof));

  const failureReason=postExpired
   ?'CLEANUP_ALREADY_EXPIRED'
   :(verifyError?.message??termError?.message??(termOk?(proof?.reason??'ROLLBACK_EXIT_PROOF_NEGATIVE'):(termRes?.reason??'ROLLBACK_TERMINATE_FAILED')));

  const record={
   scopeId,
   containerId,
   pid,
   rolledBack:verifiedRollback,
   verified:verifiedRollback,
   proof:proof??null,
   reason:verifiedRollback?causeReason:failureReason,
   causeReason,
  };
  if(!verifiedRollback){
   this.unresolvedRollbacks.push(record);
   onRollback?.(record);
   onUnresolved?.(record);
  }else{
   onRollback?.(record);
  }
  return record;
 }

 async launchContained(_spec,onChunk,{
  scopeId,
  profile,
  simulateAssignFailure,
  cleanupDeadlineEpochMs=null,
  deadlineAt=null,
  now=this.broker.now,
  timeOrigin=this.broker.timeOrigin,
  onPreResume=null,
  onRollback=null,
  onUnresolved=null,
 }={}){
  const budgetOpts={cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin};
  if(isCleanupCutoffExpired(budgetOpts)||this.broker.computeRemainingBudget(budgetOpts).cutoffExpired){
   ensure(false,'CLEANUP_ALREADY_EXPIRED');
  }

  const res=await this.broker.launch({
   scopeId,
   profile:profile??this.defaultProfile,
   simulateAssignFailure,
  },budgetOpts);

  if(!res||res.ok!==true){
   const launchVerified=Boolean(
    res?.rolledBack===true&&
    res?.verified===true&&
    res?.rootExited===true&&
    Array.isArray(res?.remainingPids)&&
    res.remainingPids.length===0&&
    !isCleanupCutoffExpired(budgetOpts),
   );
   if(res?.pid||res?.rolledBack!==undefined){
    const rec={
     scopeId,
     containerId:res?.jobId??null,
     pid:res?.pid??null,
     rolledBack:launchVerified,
     verified:launchVerified,
     reason:res?.reason??'BROKER_LAUNCH_FAILED',
     causeReason:res?.reason??'BROKER_LAUNCH_FAILED',
    };
    if(!launchVerified){
     this.unresolvedRollbacks.push(rec);
     onRollback?.(rec);
     onUnresolved?.(rec);
    }else{
     onRollback?.(rec);
    }
   }
   throw new Error(res?.reason??'BROKER_LAUNCH_FAILED');
  }

  // Finding 1: Reject any broker that resumed before parent registration.
  if(res.state!=='suspended'){
   await this.rollbackJobStrict({
    scopeId,
    containerId:res.jobId,
    pid:res.pid,
    causeReason:'BROKER_NOT_SUSPENDED_BEFORE_REGISTER',
    ...budgetOpts,
    onRollback,
    onUnresolved,
   });
   throw new Error('TIMING_R1_BROKER_NOT_SUSPENDED_BEFORE_REGISTER');
  }

  const binding={
   scopeId,
   containerId:res.jobId,
   pid:res.pid,
   identityToken:res.identityToken,
   state:'suspended',
  };

  if(typeof onPreResume==='function'){
   try{
    await onPreResume(binding);
   }catch(error){
    await this.rollbackJobStrict({
     scopeId,
     containerId:res.jobId,
     pid:res.pid,
     causeReason:error?.message??'REGISTRATION_FAILED',
     ...budgetOpts,
     onRollback,
     onUnresolved,
    });
    throw error;
   }
  }

  // Recheck shared cleanup cutoff AFTER parent registration before resuming execution.
  if(isCleanupCutoffExpired(budgetOpts)||this.broker.computeRemainingBudget(budgetOpts).cutoffExpired){
   await this.rollbackJobStrict({
    scopeId,
    containerId:res.jobId,
    pid:res.pid,
    causeReason:'CLEANUP_ALREADY_EXPIRED',
    ...budgetOpts,
    onRollback,
    onUnresolved,
   });
   throw new Error('TIMING_R1_CLEANUP_ALREADY_EXPIRED');
  }

  // Finding 1: Explicit second-phase 'resume' ONLY after parent registration succeeds.
  let resumeRes;
  try{
   resumeRes=await this.broker.resume(res.jobId,budgetOpts);
  }catch(error){
   await this.rollbackJobStrict({
    scopeId,
    containerId:res.jobId,
    pid:res.pid,
    causeReason:error?.message??'RESUME_RPC_FAILED',
    ...budgetOpts,
    onRollback,
    onUnresolved,
   });
   throw error;
  }

  if(!resumeRes||resumeRes.ok!==true||resumeRes.state!=='running'){
   await this.rollbackJobStrict({
    scopeId,
    containerId:res.jobId,
    pid:res.pid,
    causeReason:resumeRes?.reason??'RESUME_REJECTED',
    ...budgetOpts,
    onRollback,
    onUnresolved,
   });
   throw new Error(resumeRes?.reason??'RESUME_REJECTED');
  }

  const completion=this.broker.waitJobExit(res.jobId).then(ev=>{
   if(typeof onChunk==='function'){
    if(ev.stdout)onChunk('stdout',Buffer.from(ev.stdout,'utf8'));
    if(ev.stderr)onChunk('stderr',Buffer.from(ev.stderr,'utf8'));
   }
   return {
    exitCode:ev.exitCode,
    signal:ev.signal??null,
    stdout:ev.stdout??'',
    stderr:ev.stderr??'',
    outputBytes:ev.outputBytes??0,
    outputBudgetExceeded:ev.outputBudgetExceeded===true,
    protocolFault:ev.protocolFault===true,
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
  const budgetOpts={cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin};
  if(isCleanupCutoffExpired(budgetOpts)||this.broker.computeRemainingBudget(budgetOpts).cutoffExpired){
   return {ok:false,inBudget:false,reason:'CLEANUP_ALREADY_EXPIRED'};
  }
  return this.broker.terminate(entry.containerId,budgetOpts);
 }

 async verifyContainerExited(entry,{cleanupDeadlineEpochMs=null,deadlineAt=null,now=this.broker.now,timeOrigin=this.broker.timeOrigin}={}){
  const budgetOpts={cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin};
  if(isCleanupCutoffExpired(budgetOpts)||this.broker.computeRemainingBudget(budgetOpts).cutoffExpired){
   return {exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[entry.pid],reason:'CLEANUP_ALREADY_EXPIRED'};
  }
  const proof=await this.broker.verify(entry.containerId,budgetOpts);
  const valid=isVerifiedExitProof(proof)&&!isCleanupCutoffExpired(budgetOpts)&&!this.broker.computeRemainingBudget(budgetOpts).cutoffExpired;
  return {
   exited:valid,
   verified:valid&&proof.verified===true,
   descendantsChecked:valid&&proof.descendantsChecked===true,
   rootExited:valid&&proof.rootExited===true,
   lateAfterCutoff:proof.lateAfterCutoff===true,
   remainingPids:valid?[]:(Array.isArray(proof.remainingPids)&&proof.remainingPids.length>0?proof.remainingPids:[entry.pid]),
   reason:valid?null:(proof.reason??'CLEANUP_PROOF_INVALID'),
  };
 }
}
