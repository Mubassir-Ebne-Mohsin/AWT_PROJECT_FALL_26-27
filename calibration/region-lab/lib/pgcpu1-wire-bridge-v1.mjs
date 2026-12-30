import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
import {pgCpu1CausalCapture} from './pgcpu1-physical-clock-contract-v1.mjs';
const check=(ok,code)=>{if(!ok)throw new Error(`PGCPU1_WIRE_${code}`);};
const id=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const allowed={worker:['open','set','settings','oracle','query','end'],sampler:['sample'],containment:['stop','verify']};
/** Raw-source bridge. Caller must wrap promises in the accepted lifecycle's
 * absolute deadlines; no source is forgotten on a wrapper timeout. */
export class PgCpu1WireBridge {
  #context;#send;#now;#last=0;#n=0;#remoteSequence=0;#lastRemoteSent=0;#pending=new Map();#records=[];#faults=new Set();#cutoff=null;#bytes=0;
  constructor({mode,context,send,now}){check(mode==='injected-fakes'&&context&&id(context.runId)&&id(context.generation)&&id(context.scopeToken)&&Object.hasOwn(allowed,context.role)&&
    id(context.parentDomain)&&id(context.remoteDomain)&&context.parentDomain!==context.remoteDomain&&hash(context.binarySha256)&&typeof send==='function'&&typeof now==='function','CONFIG');
    this.#context=Object.freeze({...context});this.#send=send;this.#now=now;}
  #clock(){let n;try{n=this.#now();}catch{this.#faults.add('CLOCK');throw new Error('PGCPU1_WIRE_CLOCK');}if(!Number.isFinite(n)||n<this.#last||n>1e9){this.#faults.add('CLOCK');throw new Error('PGCPU1_WIRE_CLOCK');}this.#last=n;return n;}
  freezeCleanupCutoff(cutoff){const now=this.#clock();check(Number.isFinite(cutoff)&&cutoff>=now&&cutoff<=now+5000&&(this.#cutoff===null||this.#cutoff===cutoff),'CUTOFF');this.#cutoff=cutoff;return cutoff;}
  call(op,payload,{deadlineParentMs,capture=()=>{}}){
    let sent;try{sent=this.#clock();check(allowed[this.#context.role].includes(op)&&Number.isFinite(deadlineParentMs)&&deadlineParentMs>sent&&deadlineParentMs<=sent+5000&&this.#n<100000,'REQUEST');
      const cleanup=['end','stop','verify'].includes(op);check((this.#cutoff===null||cleanup&&deadlineParentMs===this.#cutoff)&&(!this.#faults.size||cleanup)&&this.#pending.size<(cleanup?64:62),'FENCE');
    }catch(error){return Promise.reject(error);}
    const request=Object.freeze({protocol:'pgcpu1-bridge-v1',...this.#context,requestId:++this.#n,op,parentSentMs:sent,deadlineParentMs,payload:structuredClone(payload)});
    const bytes=JSON.stringify(request);check(Buffer.byteLength(bytes)<=65536&&this.#bytes+Buffer.byteLength(bytes)<=64*1024*1024,'REQUEST_BYTES');this.#bytes+=Buffer.byteLength(bytes);
    const record={requestId:request.requestId,op,parentSentMs:sent,deadlineParentMs,requestSha256:pgCpu1Hash(bytes),status:'pending'};this.#records.push(record);this.#pending.set(request.requestId,record);
    return Promise.resolve().then(()=>{check(this.#clock()<Math.min(deadlineParentMs,this.#cutoff??Infinity),'SEND_AFTER_CUTOFF');return this.#send(request);}).then(frame=>{
      const raw=JSON.stringify(frame);check(typeof raw==='string'&&Buffer.byteLength(raw)<=65536&&this.#bytes+Buffer.byteLength(raw)<=64*1024*1024,'RESPONSE_BYTES');
      this.#bytes+=Buffer.byteLength(raw);record.responseSha256=pgCpu1Hash(raw);
      check(frame?.protocol===request.protocol&&['runId','generation','scopeToken','role','parentDomain','remoteDomain','binarySha256','requestId','op'].every(k=>frame[k]===request[k])&&
        Number.isSafeInteger(frame.remoteSequence)&&frame.remoteSequence===this.#remoteSequence+1,'RESPONSE_IDENTITY');
      check(Number.isFinite(frame.remoteReceivedMs)&&Number.isFinite(frame.remoteSentMs)&&frame.remoteReceivedMs>=0&&frame.remoteSentMs>=frame.remoteReceivedMs&&frame.remoteSentMs<=1e9&&frame.remoteSentMs>=this.#lastRemoteSent,'REMOTE_CLOCK');
      this.#remoteSequence=frame.remoteSequence;this.#lastRemoteSent=frame.remoteSentMs;
      // Retain validated ownership payload even if the parent receive clock fails.
      capture(structuredClone(frame.payload),frame);let received;
      try{received=this.#clock();}catch(error){record.status='clock-uncertain';throw error;}
      const bracket={parentDomain:request.parentDomain,remoteDomain:request.remoteDomain,parentSentMs:sent,parentReceivedMs:received,
        remoteReceivedMs:frame.remoteReceivedMs,remoteSentMs:frame.remoteSentMs};pgCpu1CausalCapture(bracket,frame.remoteSentMs);
      record.parentReceivedMs=received;const inBudget=received<Math.min(deadlineParentMs,this.#cutoff??Infinity);record.status=inBudget?'complete':'late';this.#pending.delete(request.requestId);
      check(inBudget,'LATE_RESPONSE');return {payload:structuredClone(frame.payload),bracket,requestId:request.requestId};
    }).catch(()=>{this.#faults.add(`FAILED:${op}`);if(record.status==='pending')record.status='unconfirmed';throw new Error(`PGCPU1_WIRE_FAILED_${op}`);});
  }
  snapshot(){return {context:{...this.#context},pending:this.#pending.size,faults:[...this.#faults],records:structuredClone(this.#records),cutoffParentMs:this.#cutoff,physicalExecutionAuthorized:false};}
}
