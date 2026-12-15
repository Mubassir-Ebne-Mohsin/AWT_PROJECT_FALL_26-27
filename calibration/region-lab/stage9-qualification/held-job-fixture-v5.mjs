/** Entirely injected kernel/control model: not a physical process or an OS containment proof. */
import {createInjectedHeldJobPort} from './held-job-port-v5.mjs';
export const fixturePlan=Object.freeze({cellId:'held-job-offline',family:'pool-healthy',seed:1,warmupMs:0,measurementMs:10000,drainMs:1000,arrivals:Object.freeze([{id:'q0',scheduledMs:0,deadlineMs:100}])});
export function fakeClock(){let time=0,id=0;const tasks=new Map();return{now:()=>time,at(t,f){if(!Number.isFinite(t)||t<time)throw Error('FAKE_TIME');const key=++id;tasks.set(key,{t,f});return()=>{tasks.delete(key);};},step(){let next;for(const [key,x]of tasks)if(!next||x.t<next.x.t)next={key,x};if(!next)return false;tasks.delete(next.key);time=next.x.t;next.x.f();return true;},pending:()=>tasks.size,set:t=>{time=t;}};}
export async function drive(promise,clock,max=500){let ended=false,value,error;promise.then(v=>{value=v;ended=true;},e=>{error=e;ended=true;});for(let i=0;i<max&&!ended;i++){for(let n=0;n<80;n++)await Promise.resolve();if(!ended&&!clock.step())throw Error('FAKE_DEADLOCK');}if(!ended)throw Error('FAKE_BUDGET');if(error)throw error;return value;}
export function heldFixture(options={}){
 const clock=fakeClock(),context={runId:'offline-held-job',nonce:'1'.repeat(32)},root={pid:123,creationFileTime:'134000000000000000'},calls=[],job=Object.freeze({opaque:'held-job'}),messages=new Set(),exits=new Set(),errors=new Set();
 const state={active:0,rootExited:true,released:false,acquired:false,channelClosed:false,pendingCommands:0,pendingLaunches:0,foreignProcessAlive:true,sealed:false};let sequence=0;
 const emit=(kind,extra={})=>{const m={v:1,...context,...root,seq:sequence++,kind,...extra};for(const cb of messages)cb(m);return m;};
 const api={scope:'OFFLINE_HELD_JOB_API'};
 const reply=(q,v)=>({requestId:q.requestId,jobKey:q.jobKey,nonce:context.nonce,observedMs:clock.now(),...v});
 for(const name of ['createJob','configure','arm','createSuspended','assign','resume','markAcquired','fence','requestStop','terminate','snapshot','closeChannels','release'])api[name]=async q=>{
  calls.push({name,q});if(options.fail===name)throw Error('FAKE_FAILURE:'+name);if(options.hang===name)return new Promise(()=>{});
  let v={};switch(name){
   case 'createJob':v={job};break;
   case 'configure':v={policy:q.policy};if(options.policyRefused)v={policy:{...q.policy,killOnClose:false}};break;
   case 'arm':v={outsideWorkload:true,immutableCutoffs:!options.mutableCutoff,cutoffs:q.cutoffs};break;
   case 'createSuspended':state.active=1;state.rootExited=false;v={root,suspended:true};break;
   case 'assign':v={root,heldHandleVerified:true,containedBeforeExecution:!options.membershipRefused};break;
   case 'resume':v={root,resumed:true};if(options.earlyHello)emit('hello');if(options.onResume)options.onResume({emit,clock,state});break;
   case 'markAcquired':state.acquired=true;v={acquired:true};break;
   case 'fence':state.sealed=true;v={launchSealed:true,pendingLaunches:state.pendingLaunches};break;
   case 'requestStop':if(!options.leak){state.active=0;state.rootExited=true;}v={sent:true};break;
   case 'terminate':if(!options.survivor){state.active=0;state.rootExited=true;}v={terminationRequested:true};break;
   case 'snapshot':v={verified:!options.unverified,kernelMembership:true,activeProcesses:state.active,rootExited:state.rootExited,pendingCommands:state.pendingCommands,pendingLaunches:state.pendingLaunches,root:calls.some(c=>c.name==='createSuspended')?root:null};break;
   case 'closeChannels':state.channelClosed=true;v={channelsClosed:true,pendingFrames:options.pendingFrames?1:0};break;
   case 'release':state.released=true;v={released:true,scopeClosed:true,brokerResourcesClosed:true};break;
  }
  return reply(q,options.alter?options.alter(name,v,q):v);
 };
 const on=(set,cb)=>{set.add(cb);return()=>set.delete(cb);};
 const channel={onMessage:cb=>on(messages,cb),onExit:cb=>on(exits,cb),onError:cb=>on(errors,cb),close(){if(options.channelCloseFailure)throw Error('FAKE_CLOSE');state.channelClosed=true;}};
 const persist=async(kind,body)=>{if(options.persistFailure===kind)throw Error('FAKE_PERSIST');return{durable:!options.notDurable};};
 const port=createInjectedHeldJobPort({api,context,clock});
 return{clock,context,root,calls,state,emit,api,channel,persist,port,exit:info=>{for(const cb of exits)cb(info);},raw:m=>{for(const cb of messages)cb(m);},listenerCount:()=>messages.size+exits.size+errors.size};
}
export function healthyFixture(options={}){return heldFixture({...options,onResume({emit,clock,state}){clock.at(10,()=>{if(!options.earlyHello)emit('hello');emit('acquiring');emit('acquired');emit('capturing');emit('done',{digest:'a'.repeat(64),claimsCleanup:true});});options.onResume?.({emit,clock,state});}});}
