/** Identity-bound observed transport adapter v2 wrapping the frozen PgCpu1MessageTransport V1.
 * Distinguishes expected authenticated-exit port closure from unexpected closure or protocol faults,
 * joins asynchronous/synchronous port closure within the original deadline, preserves raw V1 facts,
 * and never globally clears genuine failures or defaults missing RPC evidence to zero. */
import {PgCpu1MessageTransport} from './pgcpu1-message-transport-v1.mjs';

const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_PORT_V2_${c}`);};
const validIdentity=id=>Boolean(
 id&&
 Number.isSafeInteger(id.pid)&&id.pid>0&&
 Number.isSafeInteger(id.threadId)&&id.threadId>0&&
 ['sql-worker','resource-worker'].includes(id.role)&&
 typeof id.nonce==='string'&&id.nonce.length>0&&
 typeof id.scopeToken==='string'&&id.scopeToken.length>0
);
const sameIdentity=(a,b)=>Boolean(
 validIdentity(a)&&validIdentity(b)&&
 a.pid===b.pid&&
 a.threadId===b.threadId&&
 a.role===b.role&&
 a.nonce===b.nonce&&
 a.scopeToken===b.scopeToken
);

export class PgCpu1ObservedMessageTransportV2 {
 #inner;
 #expectedIdentity;
 #portClosed=false;
 #portClosePromise;
 #resolvePortClosed=null;
 #expectedCloseArmed=false;
 #expectedCloseDeadline=null;
 #unexpectedClose=false;
 #protocolFailure=false;
 #preCloseFailure=false;
 #portCloseJoinTimedOut=false;
 #failureReason=null;
 #authenticatedExit=null;

 constructor({port,nonce,context,expectedIdentity}){
  check(port&&['on','postMessage','close'].every(k=>typeof port[k]==='function'),'PORT');
  check(validIdentity(expectedIdentity),'EXPECTED_IDENTITY');
  this.#expectedIdentity=Object.freeze({
   pid:expectedIdentity.pid,
   threadId:expectedIdentity.threadId,
   role:expectedIdentity.role,
   nonce:expectedIdentity.nonce,
   scopeToken:expectedIdentity.scopeToken
  });
  this.#portClosePromise=new Promise(resolve=>{this.#resolvePortClosed=resolve;});

  const observedPort={
   on:(event,fn)=>{
    if(event==='message'){
     port.on('message',m=>{
      const wasFailed=this.#inner?.snapshot().failed===true;
      fn(m);
      if(!wasFailed&&this.#inner?.snapshot().failed===true){
       this.#protocolFailure=true;
       this.#failureReason??='PROTOCOL_OR_REPLY_FAULT';
      }
     });
    }else if(event==='messageerror'){
     port.on('messageerror',()=>{
      this.#protocolFailure=true;
      this.#failureReason??='MESSAGE_ERROR';
      fn();
     });
    }else if(event==='close'){
     port.on('close',()=>{
      this.#portClosed=true;
      if(!this.#expectedCloseArmed){
       this.#unexpectedClose=true;
       this.#failureReason??='UNEXPECTED_PORT_CLOSE';
      }
      fn();
      this.#resolvePortClosed?.(true);
     });
    }else{
     port.on(event,fn);
    }
   },
   postMessage:msg=>{
    try{
     return port.postMessage(msg);
    }catch(e){
     this.#protocolFailure=true;
     this.#failureReason??='POST_MESSAGE_FAULT';
     throw e;
    }
   },
   close:()=>port.close(),
   start:()=>port.start?.()
  };

  this.#inner=new PgCpu1MessageTransport({port:observedPort,nonce,context});
 }

 send(request){
  return this.#inner.send(request);
 }

 waitUntilIdle(options){
  return this.#inner.waitUntilIdle(options);
 }

 beginExpectedClose({identity,deadlineParentMs}){
  check(sameIdentity(identity,this.#expectedIdentity),'IDENTITY');
  check(Number.isFinite(deadlineParentMs)&&deadlineParentMs>=0,'DEADLINE');
  if(this.#expectedCloseArmed){
   check(this.#expectedCloseDeadline===deadlineParentMs,'CUTOFF_RESET');
   return;
  }
  const pre=this.#inner.snapshot();
  if(pre.failed===true||pre.closed===true||this.#portClosed===true){
   this.#preCloseFailure=true;
   this.#failureReason??='FAILED_BEFORE_EXPECTED_CLOSE';
  }
  this.#expectedCloseArmed=true;
  this.#expectedCloseDeadline=deadlineParentMs;
 }

 async observeAuthenticatedExit({identity,exit,deadlineParentMs,clock}){
  check(sameIdentity(identity,this.#expectedIdentity),'IDENTITY');
  check(
   exit&&
   exit.threadId===this.#expectedIdentity.threadId&&
   Number.isSafeInteger(exit.code)&&
   Number.isFinite(exit.observedParentMs)&&
   exit.observedParentMs>=0,
   'EXIT'
  );
  check(
   Number.isFinite(deadlineParentMs)&&
   clock&&
   typeof clock.now==='function'&&
   typeof clock.setTimer==='function'&&
   typeof clock.clearTimer==='function',
   'CLOCK'
  );
  if(!this.#expectedCloseArmed){
   this.beginExpectedClose({identity,deadlineParentMs});
  }else{
   check(this.#expectedCloseDeadline===deadlineParentMs,'CUTOFF_RESET');
  }
  this.#authenticatedExit=Object.freeze({
   threadId:exit.threadId,
   code:exit.code,
   observedParentMs:exit.observedParentMs
  });
  this.#inner.observeExit();

  if(!this.#portClosed){
   await new Promise(resolve=>{
    let done=false,timer=null,rearms=0;
    const finish=ok=>{
     if(done)return;
     done=true;
     if(timer!==null){try{clock.clearTimer(timer);}catch{}}
     if(!ok){
      this.#portCloseJoinTimedOut=true;
      this.#failureReason??='PORT_CLOSE_JOIN_TIMEOUT';
     }
     resolve();
    };
    const expire=()=>{
     const left=deadlineParentMs-clock.now();
     if(left>0&&++rearms<=32){timer=clock.setTimer(expire,left);return;}
     finish(false);
    };
    this.#portClosePromise.then(()=>finish(clock.now()<deadlineParentMs),()=>finish(false));
    const left=deadlineParentMs-clock.now();
    if(left<=0)expire();
    else timer=clock.setTimer(expire,left);
   });
  }else if(clock.now()>=deadlineParentMs){
   this.#portCloseJoinTimedOut=true;
   this.#failureReason??='PORT_CLOSE_JOIN_LATE';
  }
  return this.snapshot();
 }

 snapshot(){
  const raw=this.#inner.snapshot();
  const unresolvedIds=new Set(raw.pendingIds);
  for(const rec of raw.records){
   if(rec&&(rec.status==='unconfirmed'||rec.status==='worker-exited'))unresolvedIds.add(rec.requestId);
  }
  const genuineFailure=Boolean(
   this.#protocolFailure||
   this.#unexpectedClose||
   this.#preCloseFailure||
   this.#portCloseJoinTimedOut||
   (!this.#expectedCloseArmed&&raw.failed)||
   (this.#expectedCloseArmed&&raw.failed&&!this.#portClosed)
  );
  let closeClassification;
  if(this.#expectedCloseArmed){
   closeClassification=genuineFailure?'failed-during-expected-close':(this.#portClosed?'expected-close':'expected-close-pending');
  }else{
   closeClassification=this.#portClosed?'unexpected-close':(genuineFailure?'protocol-failure':'open');
  }
  return {
   format:'pgcpu1-observed-transport-snapshot-v2',
   pendingIds:raw.pendingIds,
   records:raw.records,
   closed:raw.closed,
   portClosed:this.#portClosed,
   rawTransportFailed:raw.failed,
   failed:genuineFailure,
   genuineFailure,
   unexpectedClose:this.#unexpectedClose,
   protocolFailure:this.#protocolFailure,
   preCloseFailure:this.#preCloseFailure,
   portCloseJoinTimedOut:this.#portCloseJoinTimedOut,
   expectedCloseArmed:this.#expectedCloseArmed,
   closeClassification,
   failureReason:this.#failureReason,
   exitObserved:this.#authenticatedExit!==null,
   exitIdentityMatched:this.#authenticatedExit!==null&&this.#authenticatedExit.threadId===this.#expectedIdentity.threadId,
   unresolvedCount:unresolvedIds.size,
   physicalExecutionAuthorized:false
  };
 }
}
