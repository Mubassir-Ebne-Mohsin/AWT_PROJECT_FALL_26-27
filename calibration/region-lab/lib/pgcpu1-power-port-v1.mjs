const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_POWER_PORT_${c}`);};
const matches=(a,b)=>['runId','generation','scopeToken'].every(k=>a?.[k]===b[k]);
export function createPgCpu1PowerDelegate({port,nonce,context}){
  const pending=new Map(),seen=new Set();let failed=false;
  port.on('message',m=>{try{check(m?.kind==='pgcpu1-power-result'&&m.nonce===nonce&&matches(m,context)&&Buffer.byteLength(JSON.stringify(m))<=32768&&pending.has(m.requestId)&&!seen.has(m.requestId),'REPLY');seen.add(m.requestId);const p=pending.get(m.requestId);pending.delete(m.requestId);m.ok===true?p.resolve(m.value):p.reject(new Error('PGCPU1_POWER_PORT_SOURCE'));}catch{failed=true;for(const p of pending.values())p.reject(new Error('PGCPU1_POWER_PORT_PROTOCOL'));}});
  port.on('close',()=>{failed=true;for(const p of pending.values())p.reject(new Error('PGCPU1_POWER_PORT_CLOSED'));});port.start?.();
  return {request({requestId,deadlineParentMs}){check(!failed&&Number.isSafeInteger(requestId)&&requestId>0&&!seen.has(requestId)&&!pending.has(requestId)&&pending.size<8&&Number.isFinite(deadlineParentMs),'REQUEST');let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});pending.set(requestId,{resolve,reject});try{port.postMessage({kind:'pgcpu1-power-request',...context,nonce,requestId,deadlineParentMs});}catch{failed=true;reject(new Error('PGCPU1_POWER_PORT_SEND'));}return promise;},snapshot:()=>({pendingIds:[...pending.keys()],failed}),close:()=>port.close()};
}
export function attachPgCpu1PowerService({port,nonce,context,runPower}){
  const seen=new Set(),active=new Set();let closed=false;
  port.on('message',m=>{if(closed)return;try{check(m?.kind==='pgcpu1-power-request'&&m.nonce===nonce&&matches(m,context)&&Number.isSafeInteger(m.requestId)&&m.requestId>0&&!seen.has(m.requestId)&&seen.size<50000&&active.size<8&&Buffer.byteLength(JSON.stringify(m))<=4096,'REQUEST');seen.add(m.requestId);active.add(m.requestId);
    void Promise.resolve().then(()=>runPower(m)).then(value=>{active.delete(m.requestId);if(!closed)port.postMessage({kind:'pgcpu1-power-result',...context,nonce,requestId:m.requestId,ok:true,value});},()=>{active.delete(m.requestId);if(!closed)port.postMessage({kind:'pgcpu1-power-result',...context,nonce,requestId:m.requestId,ok:false});}).catch(()=>{closed=true;port.close();});
  }catch{closed=true;port.close();}});port.start?.();return {snapshot:()=>({activeIds:[...active],closed}),close(){closed=true;port.close();}};
}
