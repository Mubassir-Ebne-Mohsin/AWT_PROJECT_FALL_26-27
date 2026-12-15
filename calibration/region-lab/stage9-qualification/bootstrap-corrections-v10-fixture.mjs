/** Offline EventEmitter/clock/native-reference fixture. No ChildProcess, Worker, native/helper or host query. */
import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';
import {createWorld,makeProfile} from './wire-fixture-v8.mjs';import {createInjectedSpawnerV10} from './private-spawner-v10.mjs';import {encodeFrame} from './managed-wire-frame-v8.mjs';
export function fixtureV10({profile=makeProfile(),clock,rawNegative=false,fragment=0,assertLaunch=()=>{},onOwned=()=>{},options={}}={}){
  const w=createWorld({profile,options:{clock,fragment,kernel:options.kernel??{}}});clock=w.clock;
  const child=new EventEmitter();child.pid=7001;child.stdin=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();let ended=false,calls=0,kills=0;
  const close=(code,signal=null)=>{if(ended)return;ended=true;child.stdout.emit('end');child.stderr.emit('end');child.emit('exit',code,signal);child.emit('close',code,signal);};
  child.stdin.write=b=>{if(rawNegative){const text=b.toString();clock.at(clock.now()+1,()=>{const duplicate=text.includes('"v":8,"v":8'),code=duplicate?2:4,reason=duplicate?'InvalidDataException:STRICT_JSON':'EMERGENCY';child.stdout.emit('data',encodeFrame({v:8,ch:'shim',seq:1,nativeMs:3,kind:'fault',code:reason,raw:reason}));close(code);});return true;}return w.child.write(b);};
  child.stdin.end=()=>{if(rawNegative)clock.at(clock.now()+1,()=>{child.stdout.emit('data',encodeFrame({v:8,ch:'shim',seq:1,nativeMs:3,kind:'fault',code:'PARENT_LOST',raw:'PARENT_LOST'}));close(3);});else w.child.endInput();};
  child.kill=()=>{kills++;clock.at(clock.now()+1,()=>close(9,'SIGKILL'));return true;};
  for(const [name,emitter,event]of [['onStdout',child.stdout,'data'],['onStderr',child.stderr,'data'],['onStdoutEnd',child.stdout,'end'],['onStderrEnd',child.stderr,'end'],['onDrain',child.stdin,'drain']])w.child[name](b=>emitter.emit(event,b));
  w.child.onExit(x=>{ended=true;child.emit('exit',x.code,x.signal);child.emit('close',x.code,x.signal);});
  const spawner=createInjectedSpawnerV10({profile,clock,fragmentWrites:fragment?7:0,assertLaunch,publishOwned:onOwned,spawn(file,args,config){
    calls++;assert.equal(file,profile.shim.path);assert.deepEqual(args,['--qualification-wire-v8']);assert.equal(config.shell,false);assert.equal(config.windowsHide,true);assert.equal(config.detached,false);
    if(rawNegative)clock.at(clock.now()+1,()=>child.stdout.emit('data',encodeFrame({v:8,ch:'shim',seq:0,nativeMs:0,kind:'ready',pid:7001,creationFileTime:'134000000000000777',protocolVersion:8,imageSha256:profile.shim.sha256,clockDomain:'NATIVE_STOPWATCH_ELAPSED_MS'})));
    else w.spawner.spawn();return child;
  }});
  return{w,spawner,clock,get calls(){return calls;},get kills(){return kills;}};
}
