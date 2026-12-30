/** Worker-side capability proxy. No child_process, native client or broker startup. */
import {performance} from 'node:perf_hooks';
import {ensureR2 as ensure,finiteR2 as finite} from './timing-r2-core.mjs';
export class M3ResourceProxy{
 constructor({port,generation,now=()=>performance.now(),timeOrigin=performance.timeOrigin,setTimer=setTimeout,clearTimer=clearTimeout}){
  Object.assign(this,{port,generation,now,timeOrigin,setTimer,clearTimer});this.seq=0;this.scopeSeq=0;this.pending=new Map();this.queries=new Map();this.closed=false;
  port.on('message',m=>{
   if(m?.type==='m3-response'&&this.pending.has(m.reqId)){const p=this.pending.get(m.reqId);this.pending.delete(m.reqId);m.ok?p.resolve(m):p.reject(new Error(m.reason));return;}
   const q=this.queries.get(m?.scopeKey);if(!q)return;
   if(m.type==='m3-chunk'){try{ensure(['stdout','stderr'].includes(m.stream)&&typeof m.data==='string','M3_CHUNK');const b=Buffer.from(m.data,'base64');q.bytes+=b.length;ensure(q.bytes<=1024,'M3_QUERY_OUTPUT_CAP');q.onChunk?.(m.stream,b);}catch(e){q.resolve({exitCode:null,signal:e.message,outputBudgetExceeded:true});}}
   else if(m.type==='m3-complete')q.resolve(m.value);
  });port.on('close',()=>this.close());port.start?.();
 }
 request(payload,epoch){ensure(!this.closed&&finite(epoch)&&epoch>this.timeOrigin+this.now(),'M3_PROXY_EXPIRED');ensure(Buffer.byteLength(JSON.stringify(payload))<=8192,'M3_PROXY_BYTES');const reqId=++this.seq;return new Promise((resolve,reject)=>{const timer=this.setTimer(()=>{this.pending.delete(reqId);reject(new Error('M3_PROXY_RPC_TIMEOUT'));},Math.max(1,Math.floor(Math.min(5000,epoch-this.timeOrigin-this.now()))));this.pending.set(reqId,{resolve:m=>{this.clearTimer(timer);resolve(m);},reject:e=>{this.clearTimer(timer);reject(e);}});try{this.port.postMessage({...payload,reqId,generation:this.generation});}catch(e){const p=this.pending.get(reqId);this.pending.delete(reqId);p.reject(e);}});}
 async startOwnedQuery(spec,onChunk,opts){
  const epoch=Math.min(...[opts?.cleanupDeadlineEpochMs,finite(opts?.deadlineAt)?this.timeOrigin+opts.deadlineAt:null,this.timeOrigin+this.now()+5000].filter(finite)),scopeKey='q'+(++this.scopeSeq);let resolve;const completion=new Promise(r=>resolve=r);this.queries.set(scopeKey,{resolve,onChunk,bytes:0});
  try{const reply=await this.request({type:'m3-launch',scopeKey,spec,deadlineEpoch:epoch},epoch),b=reply.binding;
   ensure(b&&b.role==='common'&&b.generation===this.generation&&Number.isSafeInteger(b.pid)&&typeof b.containerId==='string'&&typeof b.identityToken==='string','M3_PROXY_BINDING');
   const action=async(type,options)=>{const cutoff=Math.min(...[options?.cleanupDeadlineEpochMs,finite(options?.deadlineAt)?this.timeOrigin+options.deadlineAt:null,this.timeOrigin+this.now()+5000].filter(finite));const r=await this.request({type,scopeKey,containerId:b.containerId,identityToken:b.identityToken,pid:b.pid,deadlineEpoch:cutoff},cutoff);const v=r.value;if(type==='m3-verify'){ensure(finite(v?.verifiedAtEpochMs),'M3_PROOF_CLOCK_REQUIRED');return {...v,verifiedAt:v.verifiedAtEpochMs-this.timeOrigin};}return v;};
   return {...b,completion,terminateOwnedTree:o=>action('m3-terminate',o),verifyExited:async o=>{const proof=await action('m3-verify',o);if(proof?.exited&&proof.verified&&proof.inBudget&&proof.assignedCount===0&&Array.isArray(proof.remainingPids)&&proof.remainingPids.length===0)this.queries.delete(scopeKey);return proof;}};
  }catch(e){this.queries.delete(scopeKey);resolve({exitCode:null,signal:e.message,protocolFault:true});throw e;}
 }
 close(){if(this.closed)return;this.closed=true;for(const w of this.pending.values())w.reject(new Error('M3_PROXY_CLOSED'));this.pending.clear();for(const q of this.queries.values())q.resolve({exitCode:null,signal:'M3_PROXY_CLOSED',protocolFault:true});this.queries.clear();try{this.port.close();}catch{}}
}
