/** Injected kernel/process/clock world for the V8 managed wire shim. Entirely offline: no process, pipe, handle or Windows API. */
import {fakeClock} from './held-job-fixture-v5.mjs';
import {createReferenceWireShim} from './reference-wire-shim-v8.mjs';
import {buildPrivateProfileV8} from './windows-private-profile-v8.mjs';
export const hex=c=>c.repeat(64);
export function makeProfile(over={}){
  return buildPrivateProfileV8({runId:'wire-v8-test',nonce:'2'.repeat(32),shim:{path:'C:\\sf\\shim.exe',sha256:hex('b')},node:{path:'C:\\sf\\node.exe',sha256:hex('c')},entry:{path:'C:\\sf\\entry.mjs',sha256:hex('d')},arguments:['--run'],environment:{SF_MODE:'qual'},
    nativeSources:{kernelSha256:hex('e'),shimSha256:hex('f')},build:{compiler:'csc',framework:'net48',architecture:'x64',outputs:['shim.exe']},dependencies:[],protocol:{wire:8,held:6,frameSha256:hex('1')},...over});
}
export function createKernelFixture(options={}){
  const root=options.root??{pid:4242,creationFileTime:'134000000000000001'},calls=[];let sink=null,rootKnown=false,active=0,rootExited=true,sealed=false;
  const gate=async name=>{calls.push(name);if(options.fail===name)throw Error('FIXTURE_FAIL:'+name);if(options.hang===name)await new Promise(()=>{});};
  const out=(name,body)=>options.mutate?.[name]?options.mutate[name](body):body;
  const k={scope:'OFFLINE_WINDOWS_JOB_KERNEL_V7',calls,bound:null,setReaderSink(f){sink=f;},bindLaunch(b){k.bound=b;},
    emit:(bytes,isError=false)=>sink(Buffer.from(bytes),isError),state:()=>({active,rootExited,sealed}),
    async createJob(){await gate('createJob');return out('createJob',{nonInheritable:true,killOnClose:true});},
    async configure(policy){await gate('configure');return out('configure',{kernelVerified:true,policy});},
    async arm(c){await gate('arm');return out('arm',{outsideWorkload:true,immutableCutoffs:true,cutoffs:c});},
    async createSuspended(){await gate('createSuspended');if(options.deferCreate)await new Promise(r=>{options.resolveCreate=r;});active=1;rootExited=false;rootKnown=true;return out('createSuspended',{suspended:true,atomicJobMembership:true,root});},
    async startReaders(){await gate('startReaders');return{owned:options.readers!==false};},
    async assign(){await gate('assign');return out('assign',{containedBeforeExecution:true,heldHandleVerified:true,root});},
    async resume(){await gate('resume');options.onResume?.(k);return out('resume',{resumed:true,root});},
    async markAcquired(){await gate('markAcquired');return{acquired:true};},
    async fence(){await gate('fence');sealed=true;return{launchSealed:true,pendingLaunches:0};},
    async terminate(){await gate('terminate');if(!options.survivor){active=0;rootExited=true;}return{terminationRequested:true};},
    async requestStop(){await gate('requestStop');if(!options.leak){active=0;rootExited=true;}return{sent:true};},
    async snapshot(){await gate('snapshot');return out('snapshot',{verified:true,kernelMembership:true,activeProcesses:active,rootExited,pendingLaunches:0,pendingCommands:0,root:rootKnown?root:null});},
    async closeChannels(){await gate('closeChannels');return out('closeChannels',{channelsClosed:true,pendingFrames:0,readersJoined:true,pendingWrites:0});},
    async release(){await gate('release');return out('release',{released:true,scopeClosed:true,brokerResourcesClosed:true});},
  };
  return k;
}
/** One shim "process". All deliveries cross the fake clock so tests control latency, fragmentation and stalls. */
export function createWorld({profile=makeProfile(),options={}}={}){
  const clock=options.clock??fakeClock(),delay=options.linkDelayMs??1,kernel=createKernelFixture(options.kernel??{}),log={spawns:0,terminateHeld:0,stdinEnded:false,stdinFrames:[],exit:null,shimIo:null};
  let native=0;const nativeClock={backward:false,now(){native+=0.001;let t=clock.now()+(options.nativeOffset??1000)+native;if(nativeClock.backward)t-=options.nativeBackwardBy??50;if(options.nativeDrift)t+=clock.now()*options.nativeDrift;return t;}};
  const sets=()=>({stdout:new Set(),stdoutEnd:new Set(),stderr:new Set(),stderrEnd:new Set(),exit:new Set(),error:new Set(),drain:new Set(),stdin:new Set(),stdinEnd:new Set()});
  const s=sets(),on=(set,cb)=>{set.add(cb);return()=>set.delete(cb);};
  const chunks=buf=>{const n=options.fragment||0;if(!n||buf.length<=n)return[buf];const parts=[];for(let i=0;i<buf.length;i+=n)parts.push(buf.subarray(i,i+n));return parts;};
  const later=(f,d=delay)=>clock.at(clock.now()+d,f);
  let shim=null,writes=0;
  const io={send(buf){if(options.dropShimFrame&&options.dropShimFrame(buf))return;if(options.duplicateShimFrame&&options.duplicateShimFrame(buf))for(const p of chunks(buf))later(()=>s.stdout.forEach(f=>f(p)));for(const p of chunks(options.corruptShimFrame?options.corruptShimFrame(buf):buf))later(()=>s.stdout.forEach(f=>f(p)));},
    onStdin:cb=>on(s.stdin,cb),onStdinEnd:cb=>on(s.stdinEnd,cb),
    exit(code){log.exit=code;if(options.noExit)return;later(()=>{if(options.stderrNoise)s.stderr.forEach(f=>f(Buffer.from(options.stderrNoise)));if(!options.holdStdout)s.stdoutEnd.forEach(f=>f());s.stderrEnd.forEach(f=>f());s.exit.forEach(f=>f({code:options.exitCode??code,signal:null}));},delay+1);}};
  log.shimIo=io;
  const child={identity:()=>options.identity??{pid:7001,creationFileTime:'134000000000000777'},
    write(buf){writes++;log.stdinFrames.push(buf);for(const p of chunks(buf))later(()=>s.stdin.forEach(f=>f(p)));if(options.stallOnce===writes)return false;return true;},
    endInput(){log.stdinEnded=true;later(()=>s.stdinEnd.forEach(f=>f()),1);},
    onStdout:cb=>on(s.stdout,cb),onStdoutEnd:cb=>on(s.stdoutEnd,cb),onStderr:cb=>on(s.stderr,cb),onStderrEnd:cb=>on(s.stderrEnd,cb),onExit:cb=>on(s.exit,cb),onError:cb=>on(s.error,cb),onDrain:cb=>on(s.drain,cb),
    async terminateHeld(){log.terminateHeld++;if(options.terminateFails)throw Error('TERMINATE_HELD_FAILED');if(!log.exit&&log.exit!==0){io.exit(9);}return{requested:true};}};
  const make=()=>{shim=createReferenceWireShim({io,kernel,clock:nativeClock,identity:options.shimIdentity??child.identity(),imageSha256:options.imageSha256??profile.shim.sha256});return child;};
  let resolveSpawn=null;
  const spawner={scope:'OFFLINE_PROCESS_PORT_V8',spawn(){log.spawns++;if(options.failSpawn)return Promise.reject(Error('SPAWN_FAILED'));if(options.deferSpawn)return new Promise(r=>{resolveSpawn=()=>r(make());});return Promise.resolve(make());}};
  return{clock,profile,kernel,spawner,child,log,sets:s,get shim(){return shim;},resolveSpawn:()=>resolveSpawn(),nativeClock,
    stdoutInject:buf=>later(()=>s.stdout.forEach(f=>f(buf))),drain:()=>s.drain.forEach(f=>f())};
}
