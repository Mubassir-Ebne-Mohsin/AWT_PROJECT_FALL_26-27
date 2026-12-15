import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createHash} from 'node:crypto';
import {createFrameDecoder,encodeFrame,parseStrictJson,wireV8} from './managed-wire-frame-v8.mjs';
import {deriveClockMapping,createPhysicalClockMapping,NATIVE_CLOCK_DOMAIN,PARENT_CLOCK_DOMAIN} from './windows-clock-binding-v8.mjs';
import {buildPrivateProfileV8,argumentsSha256,environmentSha256} from './windows-private-profile-v8.mjs';
import {createInjectedManagedWireSession,createPhysicalManagedWireSession,sessionLimitsV8} from './managed-wire-session-v8.mjs';
import {createWorld,makeProfile,hex} from './wire-fixture-v8.mjs';
import {heldFixture,fixturePlan,drive} from './held-job-fixture-v5.mjs';
import {runInjectedNativeSession} from './watched-native-session-v6.mjs';
const here=new URL('.',import.meta.url);
const decode=(chunks,limit)=>{const frames=[],faults=[],d=createFrameDecoder({onFrame:f=>frames.push(f),onFault:c=>faults.push(c)});for(const c of chunks)d.push(Buffer.isBuffer(c)?c:Buffer.from(c));return{frames,faults,d};};
async function settle(clock,max=200){for(let i=0;i<max;i++){for(let j=0;j<80;j++)await Promise.resolve();if(!clock.step())return;}throw Error('SETTLE_BUDGET');}
function sample(id,send,recv,native){return{probeId:id,sendParentMs:send,recvParentMs:recv,nativeMs:native};}
const goodSamples=()=>[0,1,2,3,4].map(i=>sample(i+1,i*10,i*10+2,1000+i*10+1));
const derive=(samples=goodSamples(),over={})=>deriveClockMapping({samples,nativeDomain:NATIVE_CLOCK_DOMAIN,parentDomain:PARENT_CLOCK_DOMAIN,source:'INJECTED_TEST',...over});
// ---------- frame codec ----------
test('frame codec rejects duplicate keys, __proto__, bad tokens and oversized/invalid UTF-8/BOM/CR frames',()=>{
  for(const bad of ['{"a":1,"a":2}','{"a":{"b":1,"b":2}}','{"__proto__":1}','{"a":1}x','{"a":NaN}','{"a":9007199254740993}','{"a":"\\ud800"}','[[[[[[[[1]]]]]]]]','{"a":01}'])assert.throws(()=>parseStrictJson(bad),/WIRE_JSON_/,bad);
  assert.deepEqual(parseStrictJson('{"a":[1,2,{"b":null}],"c":true}'),{a:[1,2,{b:null}],c:true});
  const cases={WIRE_FRAME_TOO_LARGE:[Buffer.concat([Buffer.alloc(16385,0x61),Buffer.from('\n')])],WIRE_PARTIAL_FRAME_TOO_LARGE:[Buffer.alloc(16385,0x61)],WIRE_BOM:[Buffer.from([0xEF,0xBB,0xBF,0x7B,0x7D,10])],WIRE_UTF8:[Buffer.from([0x7B,0xC3,0x28,0x7D,10])],WIRE_CR:[Buffer.from('{"a":1}\r\n')],WIRE_EMPTY_FRAME:[Buffer.from('\n')],WIRE_NOT_OBJECT:[Buffer.from('[1]\n')],WIRE_CHUNK:[Buffer.alloc(65537)]};
  for(const [code,chunks]of Object.entries(cases)){const r=decode(chunks);assert.equal(r.faults[0],code,code);assert.equal(r.frames.length,0);}
  assert.equal(decode(['{"a":1,"a":2}\n']).faults[0],'WIRE_JSON_DUPLICATE_KEY');
});
test('frame decoder survives byte fragmentation, multibyte splits and is poisoned after the first fault',()=>{
  const wire=Buffer.concat([encodeFrame({a:'h\u00e9llo \u20ac',n:1}),encodeFrame({b:2})]);const one=decode([...wire].map(b=>Buffer.from([b])));
  assert.deepEqual(one.frames,[{a:'h\u00e9llo \u20ac',n:1},{b:2}]);assert.equal(one.faults.length,0);assert.equal(one.d.pendingBytes(),0);
  const partial=decode([Buffer.from('{"a":1')]);assert.equal(partial.d.pendingBytes(),6);
  const r=decode(['{"a":1,"a":2}\n','{"ok":1}\n']);assert.equal(r.frames.length,0);assert.equal(r.faults.length,1);assert.equal(r.d.push(Buffer.from('{"ok":1}\n')),false);
  assert.throws(()=>encodeFrame({x:'a'.repeat(16400)}),/WIRE_FRAME_TOO_LARGE/);
});
// ---------- private profile ----------
test('private profile requires exact ASCII/Windows-local bindings and never activates a receipt or ledger',()=>{
  const p=makeProfile();assert.equal(p.exactBinding,true);assert.deepEqual(p.activation,{receiptActivated:false,ledgerCreated:false,attemptsConsumed:0,physicalEntryPointsEnabled:false,physicalQualified:false});
  assert.equal(p.profile.argumentsSha256,argumentsSha256(['--run']));assert.equal(p.profile.environmentSha256,environmentSha256({SF_MODE:'qual'}));
  assert.equal(p.profileSha256,createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(p.profile).sort()))).digest('hex'));
  const expectedArgs=(()=>{const parts=[];for(const s of ['1','--run']){const b=Buffer.from(s),n=Buffer.alloc(4);n.writeUInt32BE(b.length);parts.push(n,b);}return createHash('sha256').update(Buffer.concat(parts)).digest('hex');})();assert.equal(p.profile.argumentsSha256,expectedArgs);
  for(const over of [{node:{path:'\\\\server\\share\\node.exe',sha256:hex('c')}},{node:{path:'C:\\sf\\..\\node.exe',sha256:hex('c')}},{entry:{path:'relative.mjs',sha256:hex('d')}},{arguments:['caf\u00e9']},{environment:{NODE_OPTIONS:'x'}},{environment:{A:'1',a:'2'}},{build:{compiler:'csc',framework:'net48',architecture:'x86',outputs:[]}},{protocol:{wire:7,held:6,frameSha256:hex('1')}},{nonce:'xyz'}])assert.throws(()=>makeProfile(over),/PROFILE_/,JSON.stringify(over).slice(0,40));
  const planned=makeProfile({shim:{path:'C:\\sf\\shim.exe',sha256:null}});assert.equal(planned.exactBinding,false);assert.deepEqual([...planned.missing],['shim.sha256']);
  assert.throws(()=>createInjectedManagedWireSession({spawner:createWorld().spawner,clock:createWorld().clock,profile:planned,publishOwned(){}}),/WIRE_SESSION_PROFILE_NOT_EXACT/);
});
// ---------- clock mapping ----------
test('clock mapping is diagnostic only, conservative for cutoffs and rejects stale/incompatible/uncertain/drifting/backward clocks',()=>{
  const m=derive();assert.equal(m.diagnostic.physicalQualified,false);assert.equal(m.diagnostic.numericalAcceptance,false);assert.equal(m.diagnostic.measuredProbeExchange,false);
  assert.ok(Math.abs(m.offsetMs-999)<1.5);const c=m.translateCutoffs(45,{start:0,setupCutoffMs:5000,runCutoffMs:16000,absoluteCutoffMs:21000});
  assert.ok(c.setupCutoffMs<=5000+m.offsetMs&&c.absoluteCutoffMs<=21000+m.offsetMs&&c.absoluteCutoffMs>c.runCutoffMs&&c.runCutoffMs>c.setupCutoffMs);
  const span=m.parentInterval(5999);assert.ok(span.lo<=5000&&span.hi>=5000);
  assert.equal(deriveClockMapping({samples:goodSamples(),nativeDomain:NATIVE_CLOCK_DOMAIN,parentDomain:PARENT_CLOCK_DOMAIN,source:'MEASURED_PROBES'}).diagnostic.measuredProbeExchange,true);
  const bad=(fn,re)=>assert.throws(fn,re);
  bad(()=>derive(goodSamples(),{nativeDomain:'WALL_CLOCK_LABEL'}),/CLOCK_DOMAIN_INCOMPATIBLE/);bad(()=>derive(goodSamples(),{source:'ECHOED_TIMESTAMP'}),/CLOCK_SOURCE/);
  bad(()=>derive(goodSamples().slice(0,2)),/CLOCK_PROBE_COUNT/);bad(()=>derive(goodSamples().map((s,i)=>i===2?{...s,recvParentMs:s.sendParentMs+25}:s)),/CLOCK_RTT_EXCESSIVE/);
  bad(()=>derive(goodSamples().map((s,i)=>i===2?{...s,nativeMs:900}:s)),/CLOCK_BACKWARD_NATIVE/);bad(()=>derive(goodSamples().map((s,i)=>i===2?{...s,recvParentMs:s.sendParentMs-1}:s)),/CLOCK_BACKWARD_PARENT/);
  bad(()=>derive([0,1,2,3,4].map(i=>sample(i+1,i*100,i*100+2,1000+i*100+1+i*i*20))),/CLOCK_INCONSISTENT_OR_DRIFT/);
  bad(()=>derive([0,1,2].map(i=>sample(i+1,i*200,i*200+60,1000+i*200+30)),{limits:{minProbes:3,maxProbes:8,maxRttMs:100,maxBaseUncertaintyMs:25,maxDriftPpm:500,validityMs:70000,maxTotalUncertaintyMs:60}}),/CLOCK_UNCERTAINTY/);
  bad(()=>derive(goodSamples(),{limits:{minProbes:3,maxProbes:8,maxRttMs:20,maxBaseUncertaintyMs:25,maxDriftPpm:500,validityMs:70000,maxTotalUncertaintyMs:5}}),/CLOCK_UNCERTAINTY_GROWTH/);
  bad(()=>m.translateCutoffs(45+70001,{start:0,setupCutoffMs:99999,runCutoffMs:99999,absoluteCutoffMs:99999}),/CLOCK_STALE/);bad(()=>m.translateCutoffs(-5,{start:0,setupCutoffMs:50,runCutoffMs:100,absoluteCutoffMs:200}),/CLOCK_PARENT_BEFORE_MAPPING/);
  bad(()=>m.translateCutoffs(45,{start:0,setupCutoffMs:45.5,runCutoffMs:100,absoluteCutoffMs:200}),/CLOCK_CUTOFF_BOUNDARY/);bad(()=>m.nativeEarly(45+80000,50),/CLOCK_OUTSIDE_VALIDITY/);
  assert.throws(createPhysicalClockMapping,/NOT_AUTHORIZED/);
});

// ---------- session / shim integration (injected process, stream, clock and kernel ports) ----------
import {heldJobPolicy} from './held-job-port-v5.mjs';
function setup(worldOptions={},limits=sessionLimitsV8,profileOver={}){
  const order=[],owned=[],world=createWorld({profile:makeProfile(profileOver),options:worldOptions});
  const spawner={scope:'OFFLINE_PROCESS_PORT_V8',spawn:(...a)=>{order.push('spawn');return world.spawner.spawn(...a);}};
  const session=createInjectedManagedWireSession({spawner,clock:world.clock,profile:world.profile,publishOwned:o=>{order.push('owned');owned.push(o);},limits});
  return{world,session,order,owned};
}
async function boot(...a){const s=setup(...a);s.started=await drive(s.session.start(),s.world.clock,5000);return s;}
function client(s){
  const p=s.world.profile,jobKey=p.runId+':'+p.nonce,jobId=createHash('sha256').update(jobKey+'|'+p.profileSha256).digest('hex'),replies=[],errors=[];let id=0,token=null,root=null;
  s.session.transport.onData(b=>replies.push(JSON.parse(b.toString())));s.session.transport.onError(e=>errors.push(e.message));
  const raw=(method,payload={},extra={})=>{const now=s.world.clock.now(),q={v:6,kind:'request',runId:p.runId,nonce:p.nonce,jobKey,profileSha256:p.profileSha256,requestId:++id,method,requestedMs:now,deadlineMs:now+5000,jobId:token,root,payload,...extra};if(method==='createJob')token=jobId;return{q,ok:s.session.transport.write(Buffer.from(JSON.stringify(q)+'\n'))};};
  const step=async(method,payload,extra)=>{const r=raw(method,payload,extra);await settle(s.world.clock);const reply=replies.find(x=>x.requestId===r.q.requestId);if(method==='createSuspended'&&reply?.ok)root=reply.body.root;return{...r,reply};};
  const cutoffs=()=>{const now=s.world.clock.now();return{start:now,setupCutoffMs:now+5000,runCutoffMs:now+16000,absoluteCutoffMs:now+21000};};
  const prepare=async()=>{await step('createJob');await step('configure',{policy:heldJobPolicy});await step('arm',{cutoffs:cutoffs()});return step('createSuspended');};
  const full=async()=>{await prepare();for(const m of ['assign','resume','markAcquired','fence','requestStop','snapshot','closeChannels'])await step(m);return step('release');};
  return{raw,step,prepare,full,replies,errors,cutoffs,jobId};
}
async function lifecycle(worldOptions={},limitsOver={}){
  const f=heldFixture({}),seen={event:[],stderr:[]};
  const hook=k=>{f.clock.at(f.clock.now()+10,()=>{k.emit('workload-event\n');k.emit('workload-warn\n',true);f.emit('hello');f.emit('acquiring');f.emit('acquired');f.emit('capturing');f.emit('done',{digest:'d'.repeat(64),claimsCleanup:true});});};
  const s=setup({clock:f.clock,kernel:{root:f.root,onResume:hook},...worldOptions},{...sessionLimitsV8,...limitsOver},f.context);
  s.session.events.onEvent(b=>seen.event.push(b));s.session.events.onStderr(b=>seen.stderr.push(b));
  s.started=await drive(s.session.start(),f.clock,50000);
  s.run=await drive(runInjectedNativeSession({transport:s.session.transport,clock:f.clock,context:f.context,profile:s.world.profile.profile,plan:fixturePlan,channel:f.channel,persist:f.persist}),f.clock,50000);
  return{...s,f,seen};
}
test('owned ordered lifecycle: ownership before spawn, bootstrap, V6 adapter + V5 watchdog, separated channels and joined shutdown',async()=>{
  const r=await lifecycle();assert.equal(r.run.sourceLifecycleClosed,true);assert.equal(r.run.physicalProvenanceVerified,false);assert.equal(r.run.acceptance,false);
  assert.deepEqual(r.order.slice(0,2),['owned','spawn']);assert.equal(r.owned[0].state(),'BOUND');r.session.assertClean();
  const d=r.session.diagnostics();assert.equal(d.joined.exit.code,0);assert.equal(d.joined.stdout&&d.joined.stderr,true);assert.equal(d.pending,0);assert.equal(d.pendingWrites,0);assert.equal(d.mapping.physicalQualified,false);assert.equal(d.mapping.measuredProbeExchange,false);
  assert.equal(Buffer.concat(r.seen.event).toString(),'workload-event\n');assert.equal(Buffer.concat(r.seen.stderr).toString(),'workload-warn\n');assert.equal(d.rawStderrBytes,0);
  const c=r.world.kernel.calls;assert.ok(c.indexOf('createJob')<c.indexOf('configure')&&c.indexOf('configure')<c.indexOf('arm')&&c.indexOf('arm')<c.indexOf('createSuspended')&&c.indexOf('createSuspended')<c.indexOf('startReaders')&&c.indexOf('startReaders')<c.indexOf('assign')&&c.indexOf('assign')<c.indexOf('resume'));
  assert.equal(r.world.log.terminateHeld,0);assert.equal(r.world.kernel.bound.profile.argumentsSha256,r.world.profile.profile.argumentsSha256);assert.equal(r.world.log.exit,0);assert.equal(r.f.clock.pending(),0);
});
test('fragmented 13-byte delivery in both directions completes the same lifecycle',async()=>{const r=await lifecycle({fragment:13});assert.equal(r.run.sourceLifecycleClosed,true);r.session.assertClean();});
test('bootstrap rejects wrong image hash, wrong child identity and reconciles the shim without a PID kill',async()=>{
  const a=setup({imageSha256:hex('9')});await assert.rejects(drive(a.session.start(),a.world.clock,5000),/BOOTSTRAP_IDENTITY_MISMATCH/);await settle(a.world.clock);
  assert.equal(a.world.log.stdinEnded,true);assert.equal(a.world.log.exit,4);assert.equal(a.session.diagnostics().joined.exit.code,4);assert.equal(a.world.kernel.calls.length,0);
  const b=setup({shimIdentity:{pid:9,creationFileTime:'134000000000000999'}});await assert.rejects(drive(b.session.start(),b.world.clock,5000),/BOOTSTRAP_IDENTITY_MISMATCH/);
  const c=setup({imageSha256:hex('9'),noExit:true});await assert.rejects(drive(c.session.start(),c.world.clock,5000),/BOOTSTRAP_IDENTITY_MISMATCH/);await settle(c.world.clock);assert.equal(c.world.log.terminateHeld,1);assert.equal(c.session.diagnostics().joined.exit,null);
});
test('wrong run/nonce/profile bindings in shim replies are rejected, retained and never forwarded as success',async()=>{
  const bad=(match,fn)=>buf=>{const t=buf.toString();return t.includes(match)?Buffer.from(fn(t)):buf;};
  const hello=await (async()=>{const s=setup({corruptShimFrame:bad('"kind":"hello"',t=>t.replace('2'.repeat(32),'3'.repeat(32)))});await assert.rejects(drive(s.session.start(),s.world.clock,5000),/BOOTSTRAP_HELLO_MISMATCH/);return s;})();assert.ok(hello.session.diagnostics().faults.includes('BOOTSTRAP_HELLO_MISMATCH'));
  for(const [from,to,why] of [[('2').repeat(32),('3').repeat(32),'nonce'],['"runId":"wire-v8-test"','"runId":"other-run"','run'],[makeProfile().profileSha256,hex('a'),'profile']]){
    const s=await boot({corruptShimFrame:bad('"method":"createJob"',t=>t.replace(from,to))});const c=client(s);const r=c.raw('createJob');assert.equal(r.ok,true);await settle(s.world.clock);
    assert.ok(s.session.diagnostics().faults.includes('WIRE_REPLY_BINDING'),why);assert.equal(c.replies.length,0);assert.equal(c.errors[0],'WIRE_REPLY_BINDING');assert.throws(()=>s.session.assertClean(),/NOT_CLOSED/);
  }
});
test('duplicate, replayed and unexpected frames fault the session and emergency-stop the shim',async()=>{
  const dup=await boot({duplicateShimFrame:b=>b.toString().includes('"method":"createJob"')});const c=client(dup);c.raw('createJob');await settle(dup.world.clock);assert.ok(dup.session.diagnostics().faults.includes('WIRE_FRAME_HEADER'));assert.equal(dup.world.log.exit,4);
  const un=await boot();const cl=client(un);const n=un.session.diagnostics().decoder.frames;
  un.world.stdoutInject(encodeFrame({v:8,ch:'control',seq:n,nativeMs:1e9,kind:'reply',reply:{v:6,requestId:999},requestId:999}));await settle(un.world.clock);assert.ok(un.session.diagnostics().faults.includes('WIRE_UNEXPECTED_REPLY'));assert.equal(un.world.log.exit,4);void cl;
  const gap=await boot();gap.world.stdoutInject(encodeFrame({v:8,ch:'event',seq:gap.session.diagnostics().decoder.frames+3,nativeMs:1e9,kind:'data',offset:0,bytes:1,b64:'YQ=='}));await settle(gap.world.clock);assert.ok(gap.session.diagnostics().faults.includes('WIRE_FRAME_HEADER'));
});
test('malformed, oversized and truncated shim output poisons the session; stdin to shim stays bounded',async()=>{
  for(const [bytes,code]of [[Buffer.from('not json\n'),'WIRE_JSON_TOKEN'],[Buffer.alloc(20000,0x61),'WIRE_PARTIAL_FRAME_TOO_LARGE'],[Buffer.from([0x7B,0xC3,0x28,0x7D,10]),'WIRE_UTF8'],[Buffer.from('{"a":1,"a":2}\n'),'WIRE_JSON_DUPLICATE_KEY']]){
    const s=await boot();s.world.stdoutInject(bytes);await settle(s.world.clock);assert.ok(s.session.diagnostics().faults.includes(code),code);assert.throws(()=>client(s).raw('createJob'),/WIRE_SESSION_NOT_BOUND/);assert.equal(s.world.log.exit,4);}
  const t=await boot();t.world.stdoutInject(Buffer.from('{"v":8'));await settle(t.world.clock);t.world.sets.stdoutEnd.forEach(f=>f());assert.ok(t.session.diagnostics().faults.includes('WIRE_PARTIAL_AT_EOF'));
  const big=await boot();assert.throws(()=>big.session.transport.write(Buffer.alloc(20000,0x20)),/WIRE_SESSION_FRAME/);
});
test('backpressure: a refused write returns false, drain recovers, a stalled write faults at its original budget',async()=>{
  const a=await boot({stallOnce:8});const ca=client(a);assert.equal(ca.raw('createJob').ok,false);assert.equal(a.session.diagnostics().pendingWrites,1);assert.equal(ca.raw('configure').ok,false);a.world.drain();assert.equal(a.session.diagnostics().pendingWrites,0);await settle(a.world.clock);assert.deepEqual(a.session.diagnostics().faults,[]);
  const b=await boot({stallOnce:8});const cb=client(b);const t0=b.world.clock.now();cb.raw('createJob');await settle(b.world.clock);assert.ok(b.session.diagnostics().faults.includes('WIRE_WRITE_STALLED'));assert.ok(b.world.clock.now()>=t0+sessionLimitsV8.stallMs);assert.equal(b.world.log.exit,4);
  const c=await boot();const cc=client(c);for(let i=0;i<16;i++)assert.equal(cc.raw('snapshot').ok,true);assert.equal(cc.raw('snapshot').ok,false);
});
test('shim reconciles on parent loss (EOF) and on explicit emergency; both fence, terminate the Job capability and join before exit',async()=>{
  const a=await boot();const ca=client(a);await ca.prepare();a.world.child.endInput();await settle(a.world.clock);assert.equal(a.world.log.exit,3);assert.ok(a.world.kernel.calls.includes('terminate'));assert.equal(a.world.kernel.state().active,0);assert.equal(a.session.diagnostics().joined.exit.code,3);assert.equal(a.session.diagnostics().bye,false);assert.throws(()=>a.session.assertClean());
  const b=await boot();const cb=client(b);await cb.prepare();const pl=b.session.transport.parentLost();await settle(b.world.clock);await pl;assert.equal(b.world.log.exit,4);assert.equal(b.world.kernel.state().active,0);assert.ok(b.session.diagnostics().faults.includes('SHIM_EXIT_UNEXPECTED'));
});
test('late child creation after handshake timeout is adopted, fenced and joined; spawn failure and publish failure acquire nothing',async()=>{
  const s=setup({deferSpawn:true});const p=s.session.start();await assert.rejects(drive(p,s.world.clock,5000),/BOOTSTRAP_TIMEOUT/);assert.deepEqual(s.order,['owned','spawn']);assert.equal(s.world.log.stdinEnded,false);
  s.world.resolveSpawn();const joined=await Promise.race([s.owned[0].reconcile(),settle(s.world.clock).then(()=>s.owned[0].reconcile())]);await settle(s.world.clock);const j=await s.owned[0].reconcile();
  assert.equal(j.childPresent,true);assert.equal(s.session.diagnostics().lateChild,true);assert.equal(s.world.log.stdinEnded,true);assert.equal(s.session.diagnostics().joined.exit.code,4);assert.equal(s.world.kernel.calls.length,0);void joined;
  const f=setup({failSpawn:true});await assert.rejects(drive(f.session.start(),f.world.clock,5000),/SPAWN_FAILED/);assert.deepEqual(f.order,['owned','spawn']);assert.deepEqual(await f.owned[0].reconcile(),{childPresent:false});
  const world=createWorld();const g=createInjectedManagedWireSession({spawner:world.spawner,clock:world.clock,profile:world.profile,publishOwned(){throw Error('PUBLISH_FAILED');}});await assert.rejects(g.start(),/PUBLISH_FAILED/);assert.equal(world.log.spawns,0);
});
test('missing or contradictory native proof is retained as raw failure and never becomes success or cleanup',async()=>{
  const cases=[['snapshot',b=>({...b,verified:false}),'WINDOWS_HOST_SNAPSHOT_UNVERIFIED'],['snapshot',b=>({...b,root:{pid:1,creationFileTime:'1'}}),'WINDOWS_HOST_SNAPSHOT_UNVERIFIED'],['assign',b=>({...b,heldHandleVerified:false}),'WINDOWS_HOST_STATE'],['createSuspended',b=>({...b,atomicJobMembership:false}),'WINDOWS_HOST_STATE'],['createSuspended',b=>({...b,root:{pid:0,creationFileTime:'x'}}),'WINDOWS_HOST_STATE'],['closeChannels',b=>({...b,pendingWrites:1}),'WINDOWS_HOST_STATE'],['closeChannels',b=>({...b,readersJoined:false}),'WINDOWS_HOST_STATE'],['release',b=>({...b,released:false}),'WINDOWS_HOST_STATE']];
  for(const [method,fn,raw]of cases){const s=await boot({kernel:{mutate:{[method]:fn}}});const c=client(s);const r=await c.full().catch(()=>null);void r;await settle(s.world.clock);const d=s.session.diagnostics();
    assert.ok(d.rawFailures.some(x=>x.includes(raw)),method);assert.equal(c.replies.some(x=>x.method===method&&x.ok===true),false,method);assert.equal(d.bye,false);assert.throws(()=>s.session.assertClean());}
});
test('registration failure and partial acquisition fence and terminate the Job; late creation after parent loss is fenced before exit',async()=>{
  for(const kernel of [{fail:'startReaders'},{readers:false},{fail:'createSuspended'},{fail:'configure'}]){const s=await boot({kernel});const c=client(s);await c.prepare();await settle(s.world.clock);assert.ok(s.world.kernel.calls.includes('terminate'),JSON.stringify(kernel));assert.equal(s.world.kernel.state().active,0);assert.ok(s.session.diagnostics().rawFailures.length>0);assert.equal(s.session.diagnostics().bye,false);}
  const world={kernel:{deferCreate:true}};const s=await boot(world);const c=client(s);await c.step('createJob');await c.step('configure',{policy:heldJobPolicy});await c.step('arm',{cutoffs:c.cutoffs()});c.raw('createSuspended');await settle(s.world.clock);
  s.world.child.endInput();await settle(s.world.clock);assert.equal(s.world.log.exit,null);assert.ok(s.world.kernel.calls.includes('terminate'));
  world.kernel.resolveCreate();await settle(s.world.clock);assert.equal(s.world.log.exit,3);assert.equal(s.world.kernel.state().active,0);assert.ok(s.world.kernel.calls.filter(x=>x==='terminate').length>=2);
});
test('clock contradiction, native-window and backward-native replies fault; stale mapping and boundary cutoffs are refused before native work',async()=>{
  const bad=fn=>buf=>{const t=buf.toString();return t.includes('"method":"configure"')&&t.includes('"kind":"reply"')?Buffer.from(t.replace(/"observedMs":([0-9.]+)/,(m,x)=>'"observedMs":'+fn(Number(x)))):buf;};
  for(const [fn,code]of [[x=>x+3000,'WIRE_REPLY_CLOCK_CONTRADICTION'],[x=>5,'WIRE_REPLY_NATIVE_WINDOW']]){const s=await boot({corruptShimFrame:bad(fn)});const c=client(s);await c.step('createJob');await c.step('configure',{policy:heldJobPolicy});assert.ok(s.session.diagnostics().faults.includes(code),code);assert.equal(c.replies.some(x=>x.method==='configure'),false);}
  const b=await boot();const cb=client(b);await cb.step('createJob');b.world.nativeClock.backward=true;cb.raw('configure',{policy:heldJobPolicy});await settle(b.world.clock);assert.ok(b.session.diagnostics().faults.length>0);assert.equal(cb.replies.some(x=>x.method==='configure'&&x.ok),false);
  const st=await boot();const cs=client(st);st.world.clock.set(st.world.clock.now()+80000);assert.throws(()=>cs.raw('createJob'),/CLOCK_STALE/);assert.ok(st.session.diagnostics().faults.includes('CLOCK_STALE'));
  const bd=await boot();const cd=client(bd);await cd.step('createJob');await cd.step('configure',{policy:heldJobPolicy});const now=bd.world.clock.now();assert.throws(()=>cd.raw('arm',{cutoffs:{start:now,setupCutoffMs:now+0.5,runCutoffMs:now+10,absoluteCutoffMs:now+20}}),/CLOCK_CUTOFF_BOUNDARY/);
  const q=await boot();assert.throws(()=>client(q).raw('createJob',{}, {deadlineMs:q.world.clock.now()}),/WIRE_SESSION_REQUEST_TIME/);
});
test('handshake rejects excessive RTT/uncertainty and clock drift; no bound session is produced',async()=>{
  const rtt=setup({linkDelayMs:12});await assert.rejects(drive(rtt.session.start(),rtt.world.clock,5000),/CLOCK_RTT_EXCESSIVE/);assert.equal(rtt.owned[0].state(),'FAILED');
  const drift=await boot({nativeDrift:0.01});const cd=client(drift);drift.world.clock.set(10000);cd.raw('createJob');await settle(drift.world.clock);assert.ok(drift.session.diagnostics().faults.includes('WIRE_REPLY_CLOCK_CONTRADICTION'));assert.equal(cd.replies.length,0);
  const slow=setup({linkDelayMs:1000});await assert.rejects(drive(slow.session.start(),slow.world.clock,5000),/BOOTSTRAP_TIMEOUT|CLOCK_RTT_EXCESSIVE/);
});
test('unexpected process exit and raw shim stderr are faults; pending commands are never completed by inference',async()=>{
  const a=await boot();const ca=client(a);ca.raw('createJob');a.world.sets.exit.forEach(f=>f({code:1,signal:null}));const d=a.session.diagnostics();assert.ok(d.faults.includes('SHIM_EXIT_UNEXPECTED'));assert.ok(d.rawFailures.includes('{"code":1,"signal":null}'));assert.equal(d.pending,0);assert.equal(ca.errors[0],'SHIM_EXIT_UNEXPECTED');assert.throws(()=>a.session.assertClean());
  const b=await boot();b.world.sets.stderr.forEach(f=>f(Buffer.from('boom')));assert.equal(b.session.diagnostics().rawStderrBytes,4);assert.ok(b.session.diagnostics().faults.includes('SHIM_RAW_STDERR'));
});
test('event and stderr channels are bounded, contiguous, chunked and digested separately',async()=>{
  const s=await boot();const got=[];s.session.events.onEvent(b=>got.push(b));s.world.kernel.emit(Buffer.alloc(7000,97));await settle(s.world.clock);assert.equal(Buffer.concat(got).length,7000);assert.equal(s.session.diagnostics().offsets.event,7000);assert.equal(s.session.diagnostics().digests.event,createHash('sha256').update(Buffer.alloc(7000,97)).digest('hex'));assert.deepEqual(s.session.diagnostics().faults,[]);
  const t=await boot({},{...sessionLimitsV8,eventBytes:10});t.world.kernel.emit(Buffer.alloc(20,97));await settle(t.world.clock);assert.ok(t.session.diagnostics().faults.includes('WIRE_EVENT_BUDGET'));
  const u=await boot({},{...sessionLimitsV8,stderrBytes:5});u.world.kernel.emit(Buffer.alloc(9,98),true);await settle(u.world.clock);assert.ok(u.session.diagnostics().faults.includes('WIRE_STDERR_BUDGET'));
});
test('close() is bound to the ORIGINAL release deadline and never resets the cleanup budget',async()=>{
  const s=await boot({holdStdout:true});const c=client(s);const r=await c.full();assert.equal(r.reply.ok,true);const deadline=r.q.deadlineMs;
  let rejected=null;const p=s.session.transport.close().catch(e=>{rejected=e.message;});await settle(s.world.clock);await p;assert.equal(rejected,'SESSION_CLOSE_TIMEOUT');assert.equal(s.world.clock.now(),deadline);assert.ok(s.session.diagnostics().faults.includes('SESSION_CLOSE_TIMEOUT'));assert.equal(s.session.diagnostics().joined.stdout,false);
  const ok=await boot();const co=client(ok);await co.full();assert.deepEqual(await ok.session.transport.close(),{closed:true,pendingWrites:0});ok.session.assertClean();
  const early=await boot();await assert.rejects(early.session.transport.close(),/CLOSE_BEFORE_RELEASE/);
});
// ---------- shim-side guards (clients bypassed) ----------
async function rawShim(options={}){
  const w=createWorld({options}),c=await w.spawner.spawn(),out=[];const d=createFrameDecoder({onFrame:f=>out.push(f),onFault:()=>{}});c.onStdout(b=>d.push(b));let seq=0;
  const send=(obj,s=seq++)=>c.write(encodeFrame({v:8,seq:s,...obj}));const p=w.profile,burst=list=>c.write(Buffer.concat(list.map(o=>encodeFrame({v:8,seq:seq++,...o}))));
  const handshake=async()=>{send({ch:'shim',kind:'hello',runId:p.runId,nonce:p.nonce,profileSha256:p.profileSha256});send({ch:'shim',kind:'bind',bind:p.bindFrame});await settle(w.clock);};
  return{w,c,out,send,burst,handshake,p,faults:()=>out.filter(f=>f.kind==='fault').map(f=>f.code),done:async()=>{await settle(w.clock);return w.log.exit;}};
}
const req=(r,method,extra={})=>({ch:'control',kind:'request',request:{v:6,kind:'request',runId:r.p.runId,nonce:r.p.nonce,jobKey:r.p.runId+':'+r.p.nonce,profileSha256:r.p.profileSha256,requestId:1,method,requestedMs:0,deadlineMs:5000,jobId:null,root:null,payload:{},...extra}});
test('shim enforces binding, state, sequence, framing and admission itself (client validation bypassed)',async()=>{
  let r=await rawShim();r.send(req(r,'createJob'));assert.equal(await r.done(),2);assert.ok(r.faults().includes('WIRE_STATE_CONTROL'));assert.equal(r.w.kernel.calls.length,0);
  r=await rawShim();await r.handshake();r.send(req(r,'createJob',{nonce:'9'.repeat(32)}));assert.equal(await r.done(),2);assert.equal(r.w.kernel.calls.length,0);
  r=await rawShim();await r.handshake();r.send(req(r,'createJob',{requestId:1}));await settle(r.w.clock);assert.equal(r.w.kernel.calls[0],'createJob');r.send(req(r,'configure',{requestId:2,jobKey:'x:y',jobId:'0'.repeat(64)}));assert.equal(await r.done(),2);assert.ok(r.w.kernel.calls.includes('terminate'));
  r=await rawShim();await r.handshake();r.send(req(r,'createJob'),99);assert.equal(await r.done(),2);assert.ok(r.faults().includes('WIRE_SEQUENCE'));
  r=await rawShim();r.c.write(Buffer.from('{"v":8,"seq":0,"ch":"shim","kind":"hello","kind":"x"}\n'));assert.equal(await r.done(),2);assert.ok(r.faults().includes('WIRE_JSON_DUPLICATE_KEY'));
  r=await rawShim();r.c.write(Buffer.alloc(20000,0x61));assert.equal(await r.done(),2);assert.ok(r.faults().includes('WIRE_PARTIAL_FRAME_TOO_LARGE'));
  r=await rawShim();await r.handshake();r.burst(Array.from({length:17},(_,i)=>req(r,'snapshot',{requestId:i+1})));assert.equal(await r.done(),2);assert.ok(r.faults().includes('COMMAND_ADMISSION_EXCEEDED'));
  r=await rawShim();r.send({ch:'shim',kind:'hello',runId:r.p.runId,nonce:r.p.nonce,profileSha256:r.p.profileSha256});r.send({ch:'shim',kind:'bind',bind:{...r.p.bindFrame,arguments:['--other']}});assert.equal(await r.done(),2);assert.ok(r.faults().includes('BOOTSTRAP_PROFILE_MISMATCH'));assert.equal(r.w.kernel.calls.length,0);
  r=await rawShim();r.send({ch:'shim',kind:'hello',runId:'Bad Run',nonce:r.p.nonce,profileSha256:r.p.profileSha256});assert.equal(await r.done(),2);
});
test('physical entry points stay disabled',()=>{assert.throws(createPhysicalManagedWireSession,/NOT_BUILT_NOT_QUALIFIED_NOT_AUTHORIZED/);});
