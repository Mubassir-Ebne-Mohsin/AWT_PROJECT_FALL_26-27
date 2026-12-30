/** Bounded native-protocol adapter. Only injected I/O is constructible; Windows host is not yet implemented/qualified. */
import {createHash} from 'node:crypto';
const methods=Object.freeze(['createJob','configure','arm','createSuspended','assign','resume','markAcquired','requestStop','fence','terminate','snapshot','closeChannels','release']);
const cleanup=new Set(['requestStop','fence','terminate','snapshot','closeChannels','release']);
export const nativeWireLimits=Object.freeze({frameBytes:16384,chunkBytes:65536,pending:16,commands:10000});
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
export function createInjectedNativeJobAdapter({transport,clock,context,profile}){
 if(transport?.scope!=='OFFLINE_HELD_JOB_WIRE_V6'||!['write','emergency','onData','onClose','onError','close'].every(k=>typeof transport[k]==='function')||!['now','at'].every(k=>typeof clock?.[k]==='function'))throw Error('NATIVE_WIRE_OFFLINE_BINDING');
 if(!exact(context,['runId','nonce'])||!/^[a-z][a-z0-9-]{0,95}$/.test(context.runId)||!/^[a-f0-9]{32}$/.test(context.nonce))throw Error('NATIVE_WIRE_CONTEXT');
 if(!exact(profile,['nodeExecutableSha256','entrySha256','argumentsSha256','environmentSha256','protocolSha256'])||Object.values(profile).some(x=>typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x)))throw Error('NATIVE_WIRE_PROFILE');
 const ctx=Object.freeze({...context}),profileSha256=createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(profile).sort()))).digest('hex'),jobKey=ctx.runId+':'+ctx.nonce;
 const handles=new WeakMap(),pending=new Map(),unconfirmed=new Set(),faults=[],wireEvidence=[],decoder=new TextDecoder('utf-8',{fatal:true});let text='',lastId=0,lastTime=-1,released=false,closed=false,closing=false;
 const recordFault=message=>{if(faults.length<64&&!faults.includes(message))faults.push(message);};
 const now=()=>{const t=clock.now();if(!Number.isFinite(t)||t<lastTime)throw Error('NATIVE_WIRE_CLOCK');lastTime=t;return t;};
 function poison(message){text='';recordFault(message);for(const [id,p]of pending){try{p.cancel();}catch{recordFault('TIMER_CANCEL');}pending.delete(id);unconfirmed.add(id);p.reject(Error(message));}}
 function envelope(q,name){return{v:6,kind:'request',runId:ctx.runId,nonce:ctx.nonce,jobKey,profileSha256,requestId:q.requestId,method:name,requestedMs:q.requestedMs,deadlineMs:q.deadlineMs,jobId:q.job===null?null:handles.get(q.job)??null,root:q.root??null,payload:Object.fromEntries(Object.entries(q).filter(([k])=>!['context','job','jobKey','root','requestId','requestedMs','deadlineMs'].includes(k)))};}
 function receive(bytes){if(closed){poison('DATA_AFTER_CLOSE');return;}try{
  if(!Buffer.isBuffer(bytes)||bytes.length>nativeWireLimits.chunkBytes)throw Error('NATIVE_WIRE_CHUNK');text+=decoder.decode(bytes,{stream:true});
  let end;while((end=text.indexOf('\n'))>=0){const line=text.slice(0,end);text=text.slice(end+1);if(Buffer.byteLength(line)>nativeWireLimits.frameBytes)throw Error('NATIVE_WIRE_FRAME');const r=JSON.parse(line);
   if(!exact(r,['v','kind','runId','nonce','jobKey','profileSha256','requestId','method','observedMs','clockDomain','ok','body'])||r.v!==6||r.kind!=='reply'||r.runId!==ctx.runId||r.nonce!==ctx.nonce||r.jobKey!==jobKey||r.profileSha256!==profileSha256||r.clockDomain!=='PARENT_MONOTONIC_MS_MAPPED'||r.ok!==true||!r.body||typeof r.body!=='object'||Array.isArray(r.body))throw Error('NATIVE_WIRE_REPLY_BINDING');
   const p=pending.get(r.requestId);if(!p)throw Error(unconfirmed.has(r.requestId)?'NATIVE_WIRE_LATE_REPLY':'NATIVE_WIRE_UNEXPECTED_REPLY');
   if(r.method!==p.method||!Number.isFinite(r.observedMs)||r.observedMs<p.requestedMs||r.observedMs>now()||r.observedMs>p.deadlineMs||now()>p.deadlineMs)throw Error('NATIVE_WIRE_REPLY_TIME_OR_METHOD');
   pending.delete(r.requestId);try{p.cancel();}catch{unconfirmed.add(r.requestId);p.reject(Error('NATIVE_WIRE_TIMER_CANCEL'));throw Error('NATIVE_WIRE_TIMER_CANCEL');}wireEvidence.push({requestId:r.requestId,method:r.method,rawSha256:createHash('sha256').update(line).digest('hex')});p.resolve(r);
  }if(Buffer.byteLength(text)>nativeWireLimits.frameBytes)throw Error('NATIVE_WIRE_PARTIAL_FRAME');
 }catch(e){poison(e.message);}}
 const subscriptions=[];try{for(const [method,callback]of [['onData',receive],['onClose',()=>{if(!closed){closed=true;if(!closing)poison('NATIVE_WIRE_EARLY_CLOSE');}}],['onError',e=>poison('NATIVE_WIRE_IO:'+String(e?.message??e))]]){const unsubscribe=transport[method](callback);if(typeof unsubscribe!=='function')throw Error('NATIVE_WIRE_SUBSCRIPTION_REQUIRED');subscriptions.push(unsubscribe);}}catch(error){closed=true;const failures=[error];for(const unsubscribe of subscriptions.reverse())try{unsubscribe();}catch(e){failures.push(e);}throw new AggregateError(failures,'NATIVE_WIRE_REGISTRATION_FAILED');}
 function rpc(name,q){return new Promise((resolve,reject)=>{try{
  if(released||closed)throw Error('NATIVE_WIRE_CLOSED');if(faults.length&&!cleanup.has(name))throw Error('NATIVE_WIRE_POISONED');
  if(!exact(q.context,['runId','nonce'])||q.context.runId!==ctx.runId||q.context.nonce!==ctx.nonce||q.jobKey!==jobKey||!Number.isSafeInteger(q.requestId)||q.requestId<=lastId||q.requestId>nativeWireLimits.commands||pending.size>=nativeWireLimits.pending||!Number.isFinite(q.requestedMs)||q.requestedMs>now()||!Number.isFinite(q.deadlineMs)||q.deadlineMs<=now())throw Error('NATIVE_WIRE_REQUEST_BINDING');
  if(q.job!==null&&!handles.has(q.job))throw Error('NATIVE_WIRE_FOREIGN_HANDLE');if(q.job===null&&!['createJob','fence','terminate','snapshot'].includes(name))throw Error('NATIVE_WIRE_JOB_REQUIRED');
  if(name==='release'&&(unconfirmed.size||pending.size||faults.length))throw Error('NATIVE_WIRE_RELEASE_UNCONFIRMED');
  const request=envelope(q,name),frame=JSON.stringify(request)+'\n';if(Buffer.byteLength(frame)>nativeWireLimits.frameBytes)throw Error('NATIVE_WIRE_REQUEST_SIZE');lastId=q.requestId;
  const p={method:name,requestedMs:q.requestedMs,deadlineMs:q.deadlineMs,resolve,reject,cancel:null};p.cancel=clock.at(q.deadlineMs,()=>{if(pending.delete(q.requestId)){unconfirmed.add(q.requestId);recordFault('NATIVE_WIRE_TIMEOUT');reject(Error('NATIVE_WIRE_TIMEOUT'));}});pending.set(q.requestId,p);
  try{if(transport.write(Buffer.from(frame))!==true)throw Error('NATIVE_WIRE_BACKPRESSURE');}catch(e){poison(e.message);}
 }catch(e){reject(e);}});}
 async function joinClose(deadline){return new Promise((resolve,reject)=>{let finished=false;const finish=(error,value)=>{if(finished)return;finished=true;try{cancel();}catch(e){recordFault('CLOSE_TIMER_CANCEL');error=e;}error?reject(error):resolve(value);};let cancel=()=>{};try{closing=true;cancel=clock.at(deadline,()=>finish(Error('NATIVE_WIRE_CLOSE_TIMEOUT')));Promise.resolve(transport.close()).then(p=>{if(text.length||decoder.decode().length)throw Error('NATIVE_WIRE_UNDRAINED_FRAME');if(!exact(p,['closed','pendingWrites'])||p.closed!==true||p.pendingWrites!==0||now()>deadline)throw Error('NATIVE_WIRE_CLOSE_UNVERIFIED');closed=true;for(const unsubscribe of subscriptions){if(typeof unsubscribe!=='function')throw Error('NATIVE_WIRE_UNSUBSCRIBE');unsubscribe();}finish(null,p);}).catch(e=>finish(e));}catch(e){finish(e);}});}
 const api={scope:'OFFLINE_HELD_JOB_API'};
 for(const name of methods)api[name]=async q=>{
  if(name==='terminate'&&q.clockInvalid===true){const frame=Buffer.from(JSON.stringify({...envelope(q,name),clockInvalid:true})+'\n');if(frame.length>nativeWireLimits.frameBytes)throw Error('NATIVE_WIRE_EMERGENCY_SIZE');transport.emergency(frame);recordFault('NATIVE_WIRE_EMERGENCY_UNCONFIRMED');throw Error('NATIVE_WIRE_EMERGENCY_UNCONFIRMED');}
  const r=await rpc(name,q);let body={...r.body};
  if(name==='createJob'){if(typeof body.jobId!=='string'||!/^[a-f0-9]{64}$/.test(body.jobId))throw Error('NATIVE_WIRE_JOB_TOKEN');const handle=Object.freeze({capability:'PRIVATE_HELD_NATIVE_JOB'});handles.set(handle,body.jobId);delete body.jobId;body.job=handle;}
  if(name==='closeChannels'&&text.length)body={...body,channelsClosed:false,pendingFrames:Math.max(body.pendingFrames??0,1)};
  if(name==='snapshot'&&(pending.size||unconfirmed.size||faults.length))body={...body,verified:false,pendingCommands:Math.max(body.pendingCommands??0,pending.size+unconfirmed.size)};
  if(name==='release'){await joinClose(q.deadlineMs);if(faults.length||pending.size||unconfirmed.size)throw Error('NATIVE_WIRE_RELEASE_UNCONFIRMED');released=true;}
  return{...body,requestId:r.requestId,jobKey,nonce:ctx.nonce,observedMs:r.observedMs};
 };
 return Object.freeze({api:Object.freeze(api),profileSha256,diagnostics:()=>({scope:'INJECTED_NATIVE_WIRE_V6_NOT_PHYSICAL',pending:pending.size,unconfirmed:[...unconfirmed],faults:[...faults],closed,released,evidence:structuredClone(wireEvidence)}),assertClean(){if(pending.size||unconfirmed.size||faults.length||!released||!closed)throw Error('NATIVE_WIRE_NOT_CLOSED');return true;}});
}
export function createPhysicalNativeJobAdapter(){throw Error('NATIVE_CONTROL_HOST_AND_CLOCK_MAPPING_NOT_IMPLEMENTED_OR_QUALIFIED');}
