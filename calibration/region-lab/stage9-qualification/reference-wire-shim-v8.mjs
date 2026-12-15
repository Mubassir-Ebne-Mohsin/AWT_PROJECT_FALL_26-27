/**
 * JavaScript conformance twin of native/WindowsWireShimV8.cs. It is NOT the executable and proves nothing about C# compilation,
 * ABI or Windows behaviour; it fixes the observable wire/state contract that the C# shim must implement. SOURCE/OFFLINE ONLY.
 */
import {createInjectedWindowsControlHost} from './windows-control-host-v7.mjs';
import {createFrameDecoder,encodeFrame,wireV8} from './managed-wire-frame-v8.mjs';
import {NATIVE_CLOCK_DOMAIN} from './windows-clock-binding-v8.mjs';
import {argumentsSha256,environmentSha256,profileDigest} from './windows-private-profile-v8.mjs';
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const fatal=/WINDOWS_HOST_(REQUEST|CAPABILITY)/;
export const shimExitCodes=Object.freeze({clean:0,protocol:2,parentLost:3,emergency:4,native:5});
export function createReferenceWireShim({io,kernel,clock,identity,imageSha256}){
  if(typeof io?.send!=='function'||typeof io.onStdin!=='function'||typeof io.onStdinEnd!=='function'||typeof io.exit!=='function'||typeof clock?.now!=='function'||typeof kernel?.setReaderSink!=='function')throw Error('REFERENCE_SHIM_BINDING');
  let seq=0,expect=0,state='AWAIT_HELLO',host=null,context=null,profileSha256=null,exited=false,inflight=0,offsets={event:0,stderr:0},released=false,teardownPromise=null;const faults=[],commands=new Set();
  const send=(ch,kind,extra={})=>{if(exited)return false;try{io.send(encodeFrame({v:8,ch,seq:seq++,nativeMs:clock.now(),kind,...extra}));return true;}catch(e){faults.push('SEND:'+e.message);return false;}};
  const exit=code=>{if(!exited){exited=true;io.exit(code);}};
  function teardown(code,reason,raw=reason){
    if(teardownPromise)return teardownPromise;faults.push(reason);
    teardownPromise=(async()=>{send('shim','fault',{code:reason,raw:String(raw).slice(0,256)});if(host){try{await host.parentLost();}catch(e){faults.push('FORCE:'+String(e.message).slice(0,128));}}await Promise.allSettled([...commands]);exit(code);})();return teardownPromise;
  }
  kernel.setReaderSink((bytes,isError)=>{
    const ch=isError?'stderr':'event';if(state!=='BOUND'||released){faults.push('READER_OUT_OF_STATE');return;}
    for(let i=0;i<bytes.length;i+=wireV8.payloadBytes){const part=bytes.subarray(i,i+wireV8.payloadBytes);send(ch,'data',{offset:offsets[ch],bytes:part.length,b64:Buffer.from(part).toString('base64')});offsets[ch]+=part.length;}
  });
  async function control(frame){
    if(frame.kind==='emergency'&&exact(frame,['v','ch','seq','kind']))return void teardown(shimExitCodes.emergency,'EMERGENCY');
    if(state!=='BOUND'||released||frame.kind!=='request'||!exact(frame,['v','ch','seq','kind','request']))return void teardown(shimExitCodes.protocol,'WIRE_STATE_CONTROL');
    if(inflight>=16)return void teardown(shimExitCodes.protocol,'COMMAND_ADMISSION_EXCEEDED');
    inflight++;const q=frame.request;
    try{
      const reply=await host.handle(q);
      send('control','reply',{reply:{...reply,clockDomain:NATIVE_CLOCK_DOMAIN}});
      if(q.method==='release'){released=true;if(inflight!==1)faults.push('RELEASE_WITH_PENDING');inflight--;if(!faults.length){send('shim','bye',{faults:0});exit(shimExitCodes.clean);}else teardown(shimExitCodes.native,'RELEASE_FAULTS');return;}
    }catch(e){
      const raw=String(e?.message??e).slice(0,256);send('control','reply',{requestId:q?.requestId??null,method:q?.method??null,reply:null,error:{code:'DISPATCH_REJECTED',raw}});
      if(fatal.test(raw))teardown(shimExitCodes.protocol,raw);
    }finally{if(!released)inflight--;}
  }
  function shimFrame(frame){
    if(frame.kind==='hello'&&state==='AWAIT_HELLO'&&exact(frame,['v','ch','seq','kind','runId','nonce','profileSha256'])&&/^[a-z][a-z0-9-]{0,95}$/.test(frame.runId)&&/^[a-f0-9]{32}$/.test(frame.nonce)&&/^[a-f0-9]{64}$/.test(frame.profileSha256)){
      context={runId:frame.runId,nonce:frame.nonce};profileSha256=frame.profileSha256;state='AWAIT_BIND';send('shim','hello',{runId:context.runId,nonce:context.nonce,profileSha256});return;
    }
    if(frame.kind==='bind'&&state==='AWAIT_BIND'&&exact(frame,['v','ch','seq','kind','bind'])&&exact(frame.bind,['node','entry','arguments','environment','profile'])&&exact(frame.bind.profile,['nodeExecutableSha256','entrySha256','argumentsSha256','environmentSha256','protocolSha256'])){
      const b=frame.bind;let argHash,envHash;try{argHash=argumentsSha256(b.arguments);envHash=environmentSha256(b.environment);}catch(e){return void teardown(shimExitCodes.protocol,String(e.message));}
      if(argHash!==b.profile.argumentsSha256||envHash!==b.profile.environmentSha256||profileDigest(b.profile)!==profileSha256||!exact(b.node,['path'])||!exact(b.entry,['path']))return void teardown(shimExitCodes.protocol,'BOOTSTRAP_PROFILE_MISMATCH');
      try{host=createInjectedWindowsControlHost({kernel,clock,context,profileSha256});kernel.bindLaunch?.(structuredClone(b));}catch(e){return void teardown(shimExitCodes.protocol,String(e.message));}
      state='BOUND';send('shim','bound',{argumentsSha256:argHash,environmentSha256:envHash,profileSha256});return;
    }
    if(frame.kind==='clock'&&state==='BOUND'&&exact(frame,['v','ch','seq','kind','probeId'])&&Number.isSafeInteger(frame.probeId)){send('shim','clock',{probeId:frame.probeId});return;}
    teardown(shimExitCodes.protocol,'WIRE_STATE_SHIM');
  }
  const decoder=createFrameDecoder({
    onFrame(frame){
      if(exited||teardownPromise)return;
      if(frame.v!==8||!Number.isSafeInteger(frame.seq)||frame.seq!==expect++)return void teardown(shimExitCodes.protocol,'WIRE_SEQUENCE');
      if(frame.ch==='shim')return shimFrame(frame);if(frame.ch==='control'){const run=control(frame);commands.add(run);run.finally(()=>commands.delete(run));return;}teardown(shimExitCodes.protocol,'WIRE_CHANNEL');
    },
    onFault:code=>void teardown(shimExitCodes.protocol,code),
  });
  io.onStdin(chunk=>void decoder.push(chunk));
  io.onStdinEnd(()=>{if(!released&&!teardownPromise)void teardown(shimExitCodes.parentLost,'PARENT_LOST');});
  send('shim','ready',{pid:identity.pid,creationFileTime:identity.creationFileTime,protocolVersion:wireV8.version,imageSha256,clockDomain:NATIVE_CLOCK_DOMAIN});
  return Object.freeze({diagnostics:()=>({scope:'REFERENCE_WIRE_SHIM_V8_NOT_EXECUTABLE',state,exited,inflight,released,faults:[...faults],hostFaults:host?.diagnostics().faults??[],decoder:decoder.stats()}),settled:()=>teardownPromise});
}
