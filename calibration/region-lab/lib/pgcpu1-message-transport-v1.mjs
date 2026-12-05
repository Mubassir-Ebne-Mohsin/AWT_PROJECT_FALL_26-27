const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_PORT_${c}`);};
const size=x=>Buffer.byteLength(JSON.stringify(x));
/** Actual MessagePort API adapter. A wrapper timeout never drops the raw RPC. */
export class PgCpu1MessageTransport {
  #port;#nonce;#context;#pending=new Map();#seen=new Set();#records=[];#bytes=0;#closed=false;#failed=false;#idle=new Set();
  constructor({port,nonce,context}){check(port&&['on','postMessage','close'].every(k=>typeof port[k]==='function')&&typeof nonce==='string'&&/^[a-z0-9-]{16,96}$/.test(nonce)&&context,'CONFIG');this.#port=port;this.#nonce=nonce;this.#context={...context};port.on('message',m=>this.#receive(m));port.on('messageerror',()=>this.#fault());port.on('close',()=>{this.#closed=true;this.#fault();});port.start?.();}
  #fault(){if(this.#failed)return;this.#failed=true;for(const [requestId,p]of this.#pending){this.#records.push({requestId,status:'unconfirmed'});p.reject(new Error('PGCPU1_PORT_UNCONFIRMED'));}/* Retain entries until an authentic exit is observed. */try{this.#port.close();}catch{}}
  #receive(m){try{check(!this.#failed&&!this.#closed&&m?.kind==='pgcpu1-response'&&m.nonce===this.#nonce&&m.reply&&Object.keys(this.#context).every(k=>m.reply[k]===this.#context[k])&&size(m)<=65536,'REPLY');const id=m.reply.requestId,p=this.#pending.get(id);check(p&&!this.#seen.has(id),'REPLAY');this.#bytes+=size(m);check(this.#bytes<=64*1024*1024,'BYTES');this.#seen.add(id);this.#pending.delete(id);this.#records.push({requestId:id,status:'received'});p.resolve(m.reply);this.#settleIdle();}catch{this.#fault();}}
  #settleIdle(){if(this.#pending.size)return;for(const w of [...this.#idle])w.finish(true);}
  waitUntilIdle({deadlineParentMs,now,setTimer,clearTimer}){
    if(this.#pending.size===0)return Promise.resolve(true);let timer=null,done=false,rearms=0,resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});
    const waiter={finish:good=>{if(done)return;done=true;this.#idle.delete(waiter);if(timer!==null){try{clearTimer(timer);}catch{good=false;}}good?resolve(true):reject(new Error('PGCPU1_PORT_IDLE_DEADLINE'));}};
    const tick=()=>{try{const t=now();check(Number.isFinite(t),'CLOCK');if(t<deadlineParentMs&&++rearms<=32){timer=setTimer(tick,deadlineParentMs-t);return;}waiter.finish(false);}catch{waiter.finish(false);}};
    this.#idle.add(waiter);try{timer=setTimer(tick,Math.max(0,deadlineParentMs-now()));}catch{waiter.finish(false);}return promise;
  }
  send(request){check(!this.#closed&&!this.#failed&&Object.keys(this.#context).every(k=>request?.[k]===this.#context[k])&&Number.isSafeInteger(request.requestId)&&request.requestId>0&&!this.#pending.has(request.requestId)&&!this.#seen.has(request.requestId)&&this.#pending.size<64&&size(request)<=60000,'REQUEST');const message={kind:'pgcpu1-request',nonce:this.#nonce,request};this.#bytes+=size(message);check(this.#bytes<=64*1024*1024,'BYTES');let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});this.#pending.set(request.requestId,{resolve,reject});try{this.#port.postMessage(message);}catch{this.#fault();}return promise;}
  observeExit(){this.#closed=true;for(const [requestId,p]of this.#pending){p.reject(new Error('PGCPU1_PORT_WORKER_EXIT'));this.#records.push({requestId,status:'worker-exited'});}this.#pending.clear();this.#settleIdle();this.#port.close();}
  snapshot(){return {pendingIds:[...this.#pending.keys()],failed:this.#failed,closed:this.#closed,records:structuredClone(this.#records),physicalExecutionAuthorized:false};}
}

export function attachPgCpu1MessageEndpoint({port,nonce,context,endpoint}){
  check(port&&typeof port.on==='function'&&typeof port.postMessage==='function'&&typeof nonce==='string'&&context&&typeof endpoint?.handle==='function','SERVER_CONFIG');let closed=false,bytes=0;
  port.on('message',m=>{if(closed)return;try{check(m?.kind==='pgcpu1-request'&&m.nonce===nonce&&Object.keys(context).every(k=>m.request?.[k]===context[k])&&size(m)<=65536,'SERVER_REQUEST');bytes+=size(m);check(bytes<=64*1024*1024,'BYTES');void endpoint.handle(m.request).then(reply=>{if(closed)return;const out={kind:'pgcpu1-response',nonce,reply};check(size(out)<=65536,'SERVER_REPLY');bytes+=size(out);check(bytes<=64*1024*1024,'BYTES');port.postMessage(out);}).catch(()=>{closed=true;port.close();});}catch{closed=true;port.close();}});port.start?.();return {close(){closed=true;port.close();},snapshot:()=>({closed,bytes,physicalExecutionAuthorized:false})};
}
