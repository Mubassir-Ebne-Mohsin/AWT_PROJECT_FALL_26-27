import {packet,ensure,finite} from './timing-r1-core.mjs';
/** Bounded trace ledger; smaller injected limits exist only for deterministic refusal tests. */
export class TraceLedger {
 constructor({maxRecords=packet().limits.maxRecordsPerCell,maxBytes=packet().limits.maxRawBytesPerCell}={}){const cap=packet().limits;ensure(Number.isSafeInteger(maxRecords)&&maxRecords>0&&maxRecords<=cap.maxRecordsPerCell&&Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=cap.maxRawBytesPerCell,'LEDGER_LIMITS');this.maxRecords=maxRecords;this.maxBytes=maxBytes;this.records=[];this.bytes=2;}
 append(record){const encoded=JSON.stringify(record);ensure(typeof encoded==='string','TRACE_SERIALIZATION');const next=this.bytes+Buffer.byteLength(encoded)+(this.records.length?1:0);ensure(this.records.length<this.maxRecords&&next<=this.maxBytes,'TRACE_BUDGET');this.records.push(JSON.parse(encoded));this.bytes=next;return record;}
 serialize(){const bytes=Buffer.from(JSON.stringify(this.records));ensure(bytes.length===this.bytes&&bytes.length<=this.maxBytes,'TRACE_BYTES');return bytes;}
}
/** Clock/timers injected. This class never starts a worker, process or resource sampler. */
export class DeadlineTimers {
 constructor({now,setTimer,clearTimer,ledger=new TraceLedger(),onError=()=>{}}){ensure(typeof now==='function'&&typeof setTimer==='function'&&typeof clearTimer==='function','TIMER_CONFIG');Object.assign(this,{now,setTimer,clearTimer,ledger,onError});this.active=new Map();this.used=new Set();this.last=0;this.closed=false;this.failure=null;}
 clock(){const at=this.now();ensure(finite(at)&&at>=this.last,'CLOCK');this.last=at;return at;}
 fail(error){if(this.failure)return;this.failure=error.message;this.closed=true;for(const chain of this.active.values())this.clearTimer(chain.handle);this.active.clear();this.onError(error);}
 arm(key,kind,target,onDue){ensure(!this.closed&&!this.used.has(key)&&['dispatch','expiry','end'].includes(kind)&&finite(target)&&typeof onDue==='function','TIMER_IDENTITY');this.used.add(key);const chain={key,kind,target,sequence:0,rearms:0,handle:undefined,onDue};this.active.set(key,chain);this.schedule(chain,false);return key;}
 schedule(chain,rearm){try{const armedAtParent=this.clock(),remaining=chain.target-armedAtParent,requestedDelayMs=rearm?Math.max(1,Math.ceil(remaining)):Math.max(0,remaining),sequence=chain.sequence++;this.ledger.append({type:'arm',key:chain.key,kind:chain.kind,sequence,armedAtParent,requestedDelayMs,targetParent:chain.target});chain.handle=this.setTimer(()=>this.callback(chain,sequence),requestedDelayMs);}catch(error){this.fail(error);}}
 callback(chain,sequence){try{const entryParent=this.clock();this.ledger.append({type:'callback',key:chain.key,kind:chain.kind,sequence,entryParent});ensure(!this.closed&&this.active.get(chain.key)===chain,'LATE_OR_FOREIGN_CALLBACK');chain.handle=undefined;if(entryParent<chain.target){chain.rearms++;ensure(chain.rearms<=packet().scheduler.rearmLimit,'REARM_CAP');this.schedule(chain,true);return;}this.active.delete(chain.key);chain.onDue({entryParent,rearmCount:chain.rearms,key:chain.key});}catch(error){this.fail(error);}}
 cancel(key){const chain=this.active.get(key);if(!chain)return false;try{const atParent=this.clock();this.ledger.append({type:'cancel',key,kind:chain.kind,atParent});if(chain.handle!==undefined)this.clearTimer(chain.handle);this.active.delete(key);return true;}catch(error){this.fail(error);return false;}}
 close(){if(this.closed)return;for(const key of [...this.active.keys()])this.cancel(key);this.closed=true;}
}
