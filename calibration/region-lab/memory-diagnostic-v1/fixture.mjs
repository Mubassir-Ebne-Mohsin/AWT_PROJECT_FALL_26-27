/** Pure reference-wire/EventEmitter fixture; never executes a child, helper or listener. */
import {EventEmitter} from 'node:events';import {createHash} from 'node:crypto';
import {createWorld,makeProfile} from '../stage9-qualification/wire-fixture-v8.mjs';import {createInjectedSpawnerV18} from './spawner.mjs';
import {retainsWorkAfterStopV18} from '../stage9-qualification/workload-lifecycle-v18.mjs';
export function workloadFixtureV18(cell,{badDigest=false,badPid=false,survivor=false,cleanExitAfterStop=false,clock:injectedClock}={}){
 let stopped=false,forced=false,crashed=false,retained=false;const w=createWorld({profile:makeProfile(),options:{clock:injectedClock,kernel:{survivor,mutate:{snapshot:p=>{if(stopped&&!retained&&!forced)return p;if(survivor&&forced)return {...p,activeProcesses:1,rootExited:true};if(['stall','crash-descendant','leak-after-done','orphan-after-intermediate-exit'].includes(cell.mode)&&!forced)return {...p,activeProcesses:stopped?1:2,rootExited:(stopped&&!retainsWorkAfterStopV18({mode:cell.mode,role:'root',code:0}))||crashed};return p;}}}}}),clock=w.clock;
 const stop=w.kernel.requestStop,terminate=w.kernel.terminate;w.kernel.requestStop=async()=>{stopped=true;if(!cleanExitAfterStop&&retainsWorkAfterStopV18({mode:cell.mode,role:'root',code:0})){retained=true;return {sent:true};}return stop();};w.kernel.terminate=async()=>{forced=true;return terminate();};
 let cs=0,ds=0;const hash=createHash('sha256'),send=(stream,kind,fields={})=>{const b=Buffer.from(JSON.stringify({v:18,runId:w.profile.runId,nonce:w.profile.nonce,pid:badPid?4243:4242,stream,seq:stream==='control'?cs++:ds++,kind,...fields})+'\n');if(stream==='data')hash.update(b);w.kernel.emit(b);};
 w.kernel.onResume=null;
 // The reference fixture captures options at construction; wrap resume to schedule only after the native transition.
 const resume=w.kernel.resume;w.kernel.resume=async()=>{const result=await resume();const origin=clock.now(),at=(t,f)=>clock.at(origin+t,f);
   if(cell.mode==='no-hello')return result;
   at(10,()=>send('control','hello'));at(20,()=>send('control','acquiring'));at(30,()=>send('control','acquired'));at(40,()=>send('control','capturing'));
   if(['stall','crash-descendant','leak-after-done','orphan-after-intermediate-exit'].includes(cell.mode))at(50,()=>send('control','descendant-started',{reportedPid:4244}));
   if(cell.mode==='orphan-after-intermediate-exit')at(100,()=>send('control','intermediate-closed',{reportedLeafPid:4244}));
   const duration=cell.kind==='http'?20100:cell.kind==='power'?3100:3000;
   for(let t=250;t<duration;t+=250)at(t,()=>send('control','heartbeat'));
   if(cell.mode==='stall')return result;
   if(cell.mode==='crash-descendant'){at(800,()=>{crashed=true;});return result;}
   at(duration,()=>{if(cell.kind==='http'){for(let i=0;i<2000;i++)send('data','root',{row:{id:'q'+i,scheduledMs:i*10,sentMs:i*10+1,endMs:i*10+3,status:200,bodyVerified:true,outcome:'success'}});send('data','summary',{row:{requests:2000,lateResponses:0,resources:{closed:true,requests:0,sockets:0,observerEvents:cell.variant==='B'?8000:0,variant:cell.variant}}});}
     if(cell.kind==='power'){for(let i=0;i<30;i++)send('data','power',{row:{index:i,startMs:i*100,endMs:(i+1)*100,ac:true,exitCode:0,helperClosed:true}});send('data','summary',{row:{powerSamples:30}});}
     send('control','done',{digest:badDigest?'0'.repeat(64):hash.digest('hex'),claimsCleanup:true});});return result;};
 const child=new EventEmitter();child.pid=7001;for(const k of ['stdin','stdout','stderr'])child[k]=new EventEmitter();
 child.stdin.write=b=>w.child.write(b);child.stdin.end=()=>w.child.endInput();child.kill=()=>{w.child.terminateHeld();return true;};
 for(const [name,target,event]of [['onStdout','stdout','data'],['onStderr','stderr','data'],['onStdoutEnd','stdout','end'],['onStderrEnd','stderr','end'],['onDrain','stdin','drain']])w.child[name](b=>child[target].emit(event,b));w.child.onExit(x=>{child.emit('exit',x.code,x.signal);child.emit('close',x.code,x.signal);});
 const spawner=createInjectedSpawnerV18({profile:w.profile,clock,publishOwned(){},spawn(){w.spawner.spawn();return child;}});return{w,clock,spawner};
}
export async function driveV18(p,clock,steps=40000){let value,error,done=false;p.then(x=>{value=x;done=true;},e=>{error=e;done=true;});for(let i=0;i<steps&&!done;i++){for(let j=0;j<100;j++)await Promise.resolve();if(!done&&!clock.step())throw Error('FIXTURE_NO_PROGRESS');}if(!done)throw Error('FIXTURE_STEP_LIMIT');if(error)throw error;return value;}
