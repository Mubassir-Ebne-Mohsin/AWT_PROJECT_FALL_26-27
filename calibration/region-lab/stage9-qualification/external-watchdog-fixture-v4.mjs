import assert from 'node:assert/strict';
import {createManualRuntime} from './manual-runtime.mjs';import {createExternalWatchdog} from './external-watchdog-v4.mjs';
export const NONCE='0123456789abcdef0123456789abcdef',RUN='run-1',ROOT=2000;
export const plan=()=>({cellId:'wd',family:'pool-healthy',seed:1,warmupMs:0,measurementMs:10000,drainMs:1000,arrivals:[{id:'r0',scheduledMs:0,deadlineMs:100}]});
export async function drive(r,p,steps=700){let settled=false,value,error;p.then(v=>{settled=true;value=v;},e=>{settled=true;error=e;});for(let i=0;i<steps&&!settled;i++){for(let j=0;j<60;j++)await Promise.resolve();if(!settled)r.runUntil(r.now()+50);}if(error)throw error;assert(settled,'watchdog must resolve inside its original cutoffs');return value;}
export function fixture(o={}){
  const clock=createManualRuntime(),table=new Map(),calls={spawn:0,killTree:0,killPid:0,snapshot:0,close:0},records=[],sent=[],cb={};let seq=0,nextPid=3000,wd;
  const add=(pid,parent,image,marker=null)=>{table.set(pid,{pid,parentPid:parent,createdAt:clock.now()+1,image,marker});return pid;};
  const descend=root=>{const out=[root];let g=true;while(g){g=false;for(const e of table.values())if(!out.includes(e.pid)&&out.includes(e.parentPid)){out.push(e.pid);g=true;}}return out;};
  const exitSoon=()=>clock.at(clock.now()+10,()=>cb.exit?.({code:null,signal:'SIGKILL'}));
  const proc={
    spawn(){calls.spawn++;if(o.spawnThrows){if(o.partialSpawn)add(ROOT,1,'node.exe',NONCE);throw Error('EAGAIN');}add(ROOT,1,'node.exe',NONCE);
      return{pid:o.handlePid??ROOT,onMessage:f=>{cb.msg=f;},onExit:f=>{cb.exit=f;},onError:f=>{cb.error=f;},closeChannel:()=>{calls.close++;},send:m=>{sent.push(m);o.onSend?.(m);if(m.kind==='stop'&&!o.ignoreStop)clock.at(clock.now()+20,()=>{for(const p of o.leakOnStop?[ROOT]:descend(ROOT))table.delete(p);cb.exit?.({code:0,signal:null});});}};},
    async snapshot(){calls.snapshot++;if(o.snapshotFailFirst&&calls.snapshot===1)throw Error('CIM_FIRST_FAILED');if(o.snapshotFail)throw Error('CIM_FAILED');if(o.snapshotUnverified)return{verified:false,entries:[]};return{verified:true,entries:[...table.values()].map(e=>({...e}))};},
    async killTree(){calls.killTree++;if(o.killTreeHangs)return new Promise(()=>{});if(o.killTreeIneffective)return;if(table.has(ROOT)){for(const p of descend(ROOT).filter(p=>p===ROOT||!o.survivesTreeKill?.includes(p)))table.delete(p);exitSoon();}},
    async killPid({pid,createdAt}){calls.killPid++;if(o.unkillable?.includes(pid))return;if(table.get(pid)?.createdAt===createdAt)table.delete(pid);},
  };
  const persist={record(kind,payload){records.push([kind,structuredClone(payload)]);if(o.persistFail?.includes(kind))throw Error('DISK_FULL');return{durable:kind==='terminal'?o.nonDurable!==true:true};}};
  const msg=(kind,extra={})=>({v:1,runId:RUN,nonce:NONCE,pid:ROOT,seq:seq++,kind,...extra});
  const deliver=m=>wd.receive(m);
  const script=({beatsUntil=Infinity,acquiredAt=300,doneAt=null,doneClaim=true,probeAt=null})=>{clock.at(10,()=>deliver(msg('hello')));clock.at(20,()=>deliver(msg('phase',{phase:'acquiring'})));if(acquiredAt!==null)clock.at(acquiredAt,()=>deliver(msg('phase',{phase:'acquired'})));
    for(let t=250;t<=Math.min(beatsUntil,15900);t+=250)clock.at(t,()=>deliver(msg('heartbeat')));
    if(probeAt!==null)clock.at(probeAt,()=>{if(table.has(ROOT))add(nextPid++,ROOT,'powershell.exe');});
    if(doneAt!==null)clock.at(doneAt,()=>deliver(msg('done',{claimsCleanup:doneClaim,digest:'a'.repeat(64)})));};
  wd=createExternalWatchdog({plan:plan(),clock:o.flip?{now:()=>o.flip.on?Math.max(0,clock.now()-300):clock.now(),at:clock.at}:clock,proc,persist,runId:RUN,nonce:NONCE,selfPid:1});
  return{clock,table,calls,records,sent,cb,wd,msg,deliver,script,add,run:()=>drive(clock,wd.run())};
}

export const RUN_ID=RUN,ROOT_PID=ROOT;
