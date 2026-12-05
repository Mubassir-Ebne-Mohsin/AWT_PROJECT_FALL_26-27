import test from 'node:test';import assert from 'node:assert/strict';import path from 'node:path';import {pathToFileURL} from 'node:url';import {EventEmitter} from 'node:events';import {MessageChannel} from 'node:worker_threads';import {createHash} from 'node:crypto';
import {authorityFixture} from './pgcpu1-authority-fixture-v1.mjs';
import {consumePgCpu1Attempt,beginPgCpu1Cell,closePgCpu1Cell} from '../lib/pgcpu1-execution-authority-v1.mjs';
import {createPgCpu1InjectedParentClock} from '../lib/pgcpu1-parent-clock-v1.mjs';
import {createPgCpu1ObservationGrant,verifyPgCpu1ObservationGrant,forkPgCpu1TestObservationGrant} from '../lib/pgcpu1-observation-authority-v1.mjs';
import {PgCpu1PrivateNativeTransport} from '../lib/pgcpu1-private-native-transport-v1.mjs';
import {bootPgCpu1ObservedEntry} from '../lib/pgcpu1-early-entry-v1.mjs';
import {installPgCpu1EarlyObserver} from '../lib/pgcpu1-early-observer-v1.mjs';
import {activatePgCpu1ObservedThread} from '../lib/pgcpu1-observed-thread-bootstrap-v2.mjs';
import {bootPgCpu1ObservedParent} from '../lib/pgcpu1-observed-parent-bootstrap-v1.mjs';
import {createPgCpu1ObservationClient,attachPgCpu1ObservationServer} from '../lib/pgcpu1-observation-port-v1.mjs';
import {createEarlyObservedLaunchFixture,observationLaunchSourceFixture} from './pgcpu1-private-launch-fixture-v1.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
class Clock {t=0;n=0;timers=new Map();activity=0;now=()=>this.t;set=(fn,ms)=>{const id=++this.n;this.timers.set(id,{fn,at:this.t+ms});return id;};clear=id=>this.timers.delete(id);binding(){return createPgCpu1InjectedParentClock({nowNs:()=>BigInt(Math.round(this.t*1e6)),setTimer:this.set,clearTimer:this.clear});}async drive(p){let done=false,v,e;p.then(x=>{done=true;v=x;},x=>{done=true;e=x;});for(let i=0;i<5000&&!done;i++){for(let j=0;j<5&&!done;j++)await new Promise(r=>setImmediate(r));if(done)break;const first=[...this.timers].sort((a,b)=>a[1].at-b[1].at)[0];assert(first,'pending source without watchdog');this.t=first[1].at;this.timers.delete(first[0]);first[1].fn();}assert(done,'work bound');if(e)throw e;return v;}}
function fixture({scope=true,badPrelude=false}={}){
 let config;const source=observationLaunchSourceFixture();
 const f=authorityFixture(()=>{},({p,data})=>{
  const replace=(role,b)=>{const r=p.inputs.find(x=>x.role===role);data.set(r.path,b);Object.assign(r,{bytes:b.length,sha256:hash(b)});};
  replace('node',Buffer.from('file-node'));p.runtime.nodeSha256=hash(Buffer.from('file-node'));replace('broker-binary',Buffer.from('file-broker-binary'));replace('helper-binary',Buffer.from('file-helper-binary'));replace('native-inventory',Buffer.from(source.inventoryBytes));const sourceGraph=JSON.parse(source.manifestBytes);if(badPrelude){const row=sourceGraph.files.at(-1);row.dependencies=['C:/pgcpu1-test/missing.mjs'];row.eagerDependencies=[...row.dependencies];}replace('source-closure',Buffer.from(JSON.stringify(sourceGraph)));
  const add=(role,file,text)=>{const b=Buffer.from(text);data.set(file,b);const pin={role,path:file,bytes:b.length,sha256:hash(b)};p.inputs.push(pin);return pin;};
  const parent=add('observation-parent-target','fixture/parent.mjs','export const ready=1;'),bootstrap=add('observation-worker-bootstrap','fixture/bootstrap.mjs','export const bootstrap=1;'),pkg=add('observation-package','fixture/package.json','{"type":"module"}');
  add('observation-host-binary','fixture/private-host.exe','MZ-engineering-only');add('observation-host-source','fixture/private-host.cs','host-source');add('observation-library-source','fixture/library.cs','library-source');
  const worker=p.inputs.find(x=>x.role==='worker-entry'),pin=(x,kind)=>({path:path.resolve('C:/pgcpu1-test',x.path),inputRole:x.role,sha256:x.sha256,bytes:x.bytes,kind,roles:['parent','sql-worker','resource-worker']});
  config={format:'pgcpu1-private-observation-config-v1',methodSha256:'efae13cb84d92b6e1170c069b06151a5221b5da9e7d81378811fb5304885ddb3',modules:[pin(parent,'js'),pin(bootstrap,'js'),pin(worker,'js'),pin(pkg,'package')],resolutions:[{specifier:'./parent.mjs',parentURL:pathToFileURL(path.resolve('C:/pgcpu1-test',bootstrap.path)).href,url:pathToFileURL(path.resolve('C:/pgcpu1-test',parent.path)).href,packagePaths:[path.resolve('C:/pgcpu1-test',pkg.path)]}],loaders:Object.fromEntries(['parent','worker','sampler'].map(role=>[role,{entryRole:role==='parent'?parent.role:worker.role,bootstrapRole:bootstrap.role,preludeRoles:[bootstrap.role]}])),native:{systemScopeApproved:scope}};
  add('observation-config','fixture/observation.json',JSON.stringify(config));
 });
 const authority=f.make();consumePgCpu1Attempt(authority);const permit=beginPgCpu1Cell(authority,0),reader=pin=>{const relative=path.relative(f.io.root,pin.path).replaceAll('\\','/');const b=f.data.get(relative);assert(b,'missing fixture '+relative);return b;};
 const grant=createPgCpu1ObservationGrant({executionPermit:permit,readPinned:reader}),clock=new Clock();return {f,authority,permit,grant,clock,reader,config};
}
function fakeHost(f,options={}){
 const child=new EventEmitter();child.pid=options.spawnError?undefined:900;child.stdout=new EventEmitter();child.stderr=new EventEmitter();let binding,ended=false,held=null;const requests=[];
 const emit=(type,id,op,data)=>{const frame={type,id,op,nonce:binding.nonce,runId:binding.runId,cellId:binding.cellId,generation:binding.generation,scopeToken:binding.scopeToken,sessionId:binding.sessionId,data};if(options.foreign)frame.nonce='wrong';const raw=Buffer.from(JSON.stringify(frame)+'\n');if(options.split){const at=Math.max(1,raw.length-3);child.stdout.emit('data',raw.subarray(0,at));child.stdout.emit('data',raw.subarray(at));}else child.stdout.emit('data',raw);return raw;};
 child.stdin={write(line){const m=JSON.parse(line);requests.push(m);queueMicrotask(()=>{
  if(m.type==='bootstrap'){binding=m;if(options.noHello)return;emit('hello',0,'hello',{pid:900,ownerPid:400,ownerBirth:'100',birth:'200',qpc:'1000',frequency:'1000',job:{pid:900,assignedCount:1,activeProcessLimit:1,killOnClose:true,name:'sf-pgcpu1-observer-'+m.sessionId.replaceAll('-','')}});return;}
  const id=Number(m.id);if(options.hangOp===m.op){held=m;return;}
  if(m.op==='clock')emit('response',id,m.op,{qpc:options.clockMismatch?'2000':'1000',frequency:'1000'});
  else if(m.op==='start')emit('response',id,m.op,{armedQpc:'1000',sessionId:binding.sessionId});
  else if(m.op==='intent')emit('response',id,m.op,{registered:true});
  else if(m.op==='baseline'){emit('baseline-path',id,m.op,{path:'C:/owned/core.dll'});emit('response',id,m.op,{pid:400,creationToken:'100',pathCount:1,beforeQpc:'1000',throughQpc:'1000',historyComplete:false});}
  else if(m.op==='seal'){if(options.exitBeforeReply)child.emit('exit',0,null);const raw=emit('event',id,m.op,{sequence:1,qpc:'1000',pid:400,osThreadId:1234,kind:'module',creationToken:'100',path:'\\Device\\Volume\\core.dll',intentKey:null});const proof={sessionId:binding.sessionId,sourceComplete:true,sourceFaults:[],controllerStopped:true,consumerEof:true,consumerClosed:true,consumerStatus:0,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,pendingStartup:false,pendingStop:false,pendingConsumer:false,completedQpc:'1000',eventCount:1,rawTranscriptSha256:hash(raw),...options.proof};emit('response',id,m.op,proof);}
 });return true;},end(){if(ended)return;ended=true;if(!options.noExit)queueMicrotask(()=>{child.emit('exit',0,null);child.emit('close',0,null);});}};
 let calls=0;const spawn=(file,args,opts)=>{calls++;assert.equal(opts.shell,false);assert.equal(opts.windowsHide,true);assert.deepEqual(opts.env,{});if(options.spawnError)queueMicrotask(()=>{child.emit('error',Error('spawn failed'));child.emit('exit',-2,null);child.emit('close',-2,null);});return child;};return {child,spawn,requests,respondLate(){assert(held);emit('baseline-path',Number(held.id),held.op,{path:'C:/owned/core.dll'});emit('response',Number(held.id),held.op,{pid:400,creationToken:'100',pathCount:1,beforeQpc:'1000',throughQpc:'1000',historyComplete:false});},get calls(){return calls;}};
}
async function opened(options={}){const f=fixture(options),host=fakeHost(f,options),transport=new PgCpu1PrivateNativeTransport({grant:f.grant,clock:f.clock.binding(),spawn:host.spawn,readPinned:f.reader});const opened=await f.clock.drive(transport.open({deadlineParentMs:100}));return {...f,host,transport,opened};}
function fakeObserver(f,role='parent'){
 const state=verifyPgCpu1ObservationGrant(f.grant),entry=state.loaders[role].entry;let hooks,closed=0,installed=false;const options={registerHooks:h=>{installed=true;hooks=h;return {deregister(){closed++;}};},readPinned:f.reader};const importEntry=async url=>{assert(installed,'target imported before hooks');assert.equal(url,pathToFileURL(entry.absolutePath).href);hooks.load(url,{},()=>({format:'module',source:f.reader({...entry,path:entry.absolutePath})}));return {ready:true};};return {options,importEntry,get hooks(){return hooks;},get closed(){return closed;}};
}

test('observation grants are private, immutable and require fresh extra input pins',()=>{
 const f=fixture();assert.throws(()=>verifyPgCpu1ObservationGrant({...f.grant}),/PRIVATE_GRANT/);const state=verifyPgCpu1ObservationGrant(f.grant);assert(Object.isFrozen(state));assert.throws(()=>{state.testOnly=false;});assert.throws(()=>{state.config.native.systemScopeApproved=false;});
 const old=authorityFixture(),a=old.make();consumePgCpu1Attempt(a);const permit=beginPgCpu1Cell(a,0);assert.throws(()=>createPgCpu1ObservationGrant({executionPermit:permit,readPinned:()=>Buffer.from('{}')}),/ROLE:observation-config/);
});
test('native spawn and real hook installation are unavailable to test-only authority',()=>{
 const f=fixture();assert.throws(()=>new PgCpu1PrivateNativeTransport({grant:f.grant,clock:f.clock.binding(),readPinned:f.reader}),/PARENT_CLOCK_BINDING/);
 assert.throws(()=>installPgCpu1EarlyObserver({grant:f.grant,role:'parent',identity:{}}),/TEST_ONLY/);
});
test('private host handshake, clock probes and raw seal bind actual owned PID and session',async()=>{
 const f=await opened({split:true});assert.equal(f.opened.armed,true);assert.equal(f.host.requests.filter(r=>r.op==='clock').length,3);assert.equal(f.opened.clockMapping.uncertaintyMs,0);
 const baseline=await f.clock.drive(f.transport.invoke('baseline',{pid:'400'},{deadlineParentMs:100}));assert.deepEqual(baseline.paths,['C:/owned/core.dll']);
 const result=await f.clock.drive(f.transport.close({deadlineParentMs:100}));assert.equal(result.complete,true);assert.equal(result.records.length,1);assert.equal(result.exit.code,0);assert.equal(result.physicalOriginVerified,false);assert.equal(f.clock.timers.size,0);
 assert.throws(()=>f.transport.close({deadlineParentMs:101}),/CUTOFF_RESET/);
});
test('system scope is opt-in and malformed host identity cannot arm acquisition',async()=>{
 const f=fixture({scope:false}),host=fakeHost(f),transport=new PgCpu1PrivateNativeTransport({grant:f.grant,clock:f.clock.binding(),spawn:host.spawn,readPinned:f.reader});await assert.rejects(transport.open({deadlineParentMs:100}),/SYSTEM_SCOPE/);assert.equal(host.calls,0);
 const g=fixture(),foreign=fakeHost(g,{foreign:true}),t=new PgCpu1PrivateNativeTransport({grant:g.grant,clock:g.clock.binding(),spawn:foreign.spawn,readPinned:g.reader});await assert.rejects(g.clock.drive(t.open({deadlineParentMs:100})));assert(t.snapshot().faults.length>0);
});
test('source loss, missing EOF and a forged transcript keep cleanup incomplete',async()=>{
 for(const proof of [{eventsLost:1},{consumerEof:false},{rawTranscriptSha256:hash('forged')}]){const f=await opened({proof});const r=await f.clock.drive(f.transport.close({deadlineParentMs:100}));assert.equal(r.complete,false);assert.equal(r.exit.code,0);}
});
test('a timed-out native call stays invalid and pending ownership survives the wrapper',async()=>{
 const f=await opened({hangOp:'baseline'});await assert.rejects(f.clock.drive(f.transport.invoke('baseline',{pid:'400'},{deadlineParentMs:10})),/TIMEOUT/);assert.equal(f.transport.snapshot().pendingSources.length,1);const r=await f.clock.drive(f.transport.close({deadlineParentMs:100}));assert.equal(r.complete,false);assert.equal(r.exit.code,0);
});
test('a host that does not exit cannot pass the original cleanup cutoff',async()=>{
 const f=await opened({noExit:true});const r=await f.clock.drive(f.transport.close({deadlineParentMs:20}));assert.equal(r.complete,false);assert.equal(f.clock.t,20);assert.equal(r.exit,null);
});
test('entry imports occur after hooks, and unobserved/corrupted entries close both ports',async()=>{
 const f=fixture(),observer=fakeObserver(f),ch=new MessageChannel(),identity={imageId:'parent',role:'parent',pid:400,threadId:0,creationToken:'100',nonce:'parent-nonce',scopeToken:f.permit.context.scopeToken};
 const handle=await bootPgCpu1ObservedEntry({grant:f.grant,role:'parent',identity,port:ch.port2,importEntry:observer.importEntry,observerOptions:observer.options});assert.equal(handle.entryObserved,true);assert.equal(handle.observer.snapshot().complete,true);handle.close();ch.port1.close();assert.equal(observer.closed,1);
 const bad=fakeObserver(f),c=new MessageChannel();await assert.rejects(bootPgCpu1ObservedEntry({grant:f.grant,role:'parent',identity,port:c.port2,importEntry:async()=>({ready:true}),observerOptions:bad.options}),/UNOBSERVED/);assert.equal(bad.closed,1);c.port1.close();
});
test('an unknown module is refused before its loader runs and closed cells cannot load',()=>{
 const f=fixture(),o=fakeObserver(f),identity={imageId:'parent',role:'parent',pid:400,threadId:0,creationToken:'100',nonce:'p',scopeToken:f.permit.context.scopeToken};const observer=installPgCpu1EarlyObserver({grant:f.grant,role:'parent',identity,...o.options});let next=0;assert.throws(()=>o.hooks.load('file:///C:/unknown.mjs',{},()=>{next++;}),/UNKNOWN_MODULE/);assert.equal(next,0);closePgCpu1Cell(f.permit);assert.throws(()=>o.hooks.load('node:fs',{},()=>({})),/FENCED/);observer.close();
});
test('worker bootstrap authenticates first, installs observation, then forwards activation once',async()=>{
 const f=fixture(),calls=[],identity={imageId:'sql-worker',role:'sql-worker',pid:400,threadId:1,creationToken:'100',nonce:'worker-nonce',scopeToken:f.permit.context.scopeToken},grant=forkPgCpu1TestObservationGrant(f.grant,{role:'worker',threadId:1,nonce:'worker-nonce'}),ch=new MessageChannel();
 const message={type:'pgcpu1-activate',nonce:'worker-nonce',observationPort:ch.port2,observationIdentity:identity,ticket:{},revocationBuffer:new SharedArrayBuffer(4)};
 const h=await activatePgCpu1ObservedThread({message,role:'worker',ownerPid:400,threadId:1,workerNonce:'worker-nonce',grantFactory:()=>{calls.push('verified');return grant;},boot:async()=>{calls.push('hooks-before-target');return {close(){calls.push('closed');}};},forward:()=>calls.push('forwarded')});assert.deepEqual(calls,['verified','hooks-before-target','forwarded']);h.close();ch.port1.close();ch.port2.close();
});
test('parent bootstrap connects a private snapshot port and deregisters on cleanup',async()=>{
 const f=await opened(),o=fakeObserver(f);const parent=await bootPgCpu1ObservedParent({grant:f.grant,nativeTransport:f.transport,clock:{now:f.clock.now,setTimer:f.clock.set,clearTimer:f.clock.clear},bootOptions:{importEntry:o.importEntry,observerOptions:o.options}});const r=await f.clock.drive(parent.client.request('snapshot',{}, {deadlineParentMs:100}));assert.equal(r.entryObserved,true);assert.equal(r.identity.pid,400);parent.close();assert.equal(o.closed,1);await f.clock.drive(f.transport.close({deadlineParentMs:100}));
});
test('new launch routes both fake workers through the pinned bootstrap and private observation ports',async()=>{
 const f=await opened(),servers=[],hooks={intent:async(_,m)=>m.key,bind:async k=>k,helperStart:async k=>k,helperEnd:async()=>{},beforeExposure:async()=>{},afterDrain:async()=>{},close:async()=>({closed:true})};
 const owned=createEarlyObservedLaunchFixture({permit:f.permit,authority:f.f,clock:f.clock,options:{observationGrant:f.grant,nativeTransport:f.transport,runtimeHooks:hooks,onObservationActivation:m=>{servers.push(attachPgCpu1ObservationServer({port:m.observationPort,nonce:m.nonce,context:f.grant.context,identity:m.observationIdentity,assertActive:()=>{},observer:{snapshot:()=>({identity:m.observationIdentity,complete:true,entryObserved:true,issues:[],loadedPaths:[verifyPgCpu1ObservationGrant(f.grant).loaders.worker.entry.absolutePath],packagePaths:[]}),close(){}}}));}}});
 try{await f.clock.drive(owned.deps.launch({context:f.permit.context,binding:owned.source.binding,registerPersistent(){},registerHelper(){},finishHelper(){}}));assert.equal(owned.workers.length,2);const state=verifyPgCpu1ObservationGrant(f.grant);for(const w of owned.workers){assert.equal(w.entry,state.loaders.worker.bootstrap.absolutePath);assert.deepEqual(w.opts.execArgv,[]);assert(w.activation.observationPort);const identity=w.activation.observationIdentity;const p=owned.deps.nodeProvidersFor(identity);const r=await f.clock.drive(p.javascript({identity,deadlineParentMs:100}));assert.equal(r.complete,true);}
 await owned.deps.lockCutoff({...f.permit.context,cutoffParentMs:100});await f.clock.drive(owned.deps.stopScope({...f.permit.context,cutoffParentMs:100}));assert.equal(owned.calls.filter(x=>x==='terminate-thread').length,2);await f.clock.drive(f.transport.close({deadlineParentMs:100}));}finally{servers.forEach(s=>s.close());owned.dispose();}
});


test('process exit before stdout drains does not discard the final native evidence',async()=>{const f=await opened({exitBeforeReply:true});const r=await f.clock.drive(f.transport.close({deadlineParentMs:100}));assert.equal(r.complete,true);assert.equal(r.exit.streamsClosed,true);assert.equal(r.records.length,1);});

test('observation client disconnect deregisters hooks even without a close RPC',async()=>{const f=fixture(),observer=fakeObserver(f),channel=new MessageChannel(),identity={imageId:'parent',role:'parent',pid:400,threadId:0,creationToken:'100',nonce:'disconnect',scopeToken:f.permit.context.scopeToken};const h=await bootPgCpu1ObservedEntry({grant:f.grant,role:'parent',identity,port:channel.port2,importEntry:observer.importEntry,observerOptions:observer.options});channel.port1.close();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));assert.equal(observer.closed,1);h.close();});


test('spawn failure before a PID exists is retained and cannot escape as an unhandled error',async()=>{const f=fixture(),host=fakeHost(f,{spawnError:true}),t=new PgCpu1PrivateNativeTransport({grant:f.grant,clock:f.clock.binding(),spawn:host.spawn,readPinned:f.reader});await assert.rejects(f.clock.drive(t.open({deadlineParentMs:100})),/CHILD/);assert(t.snapshot().faults.some(x=>x==='CHILD_ERROR'));assert.equal(t.snapshot().exit.code,-2);});

test('observation request timeout is bounded and identity mismatch closes the observer',async()=>{const f=fixture(),ch=new MessageChannel(),identity={imageId:'parent',role:'parent',pid:400,threadId:0,creationToken:'100',nonce:'private',scopeToken:f.permit.context.scopeToken};const client=createPgCpu1ObservationClient({port:ch.port1,nonce:'private',context:f.grant.context,identity,clock:{now:f.clock.now,setTimer:f.clock.set,clearTimer:f.clock.clear}});await assert.rejects(f.clock.drive(client.request('snapshot',{}, {deadlineParentMs:10})),/TIMEOUT/);assert.equal(client.snapshot().pending,0);client.close();ch.port2.close();const c=new MessageChannel();let closed=0;const server=attachPgCpu1ObservationServer({port:c.port2,nonce:'private',context:f.grant.context,identity,assertActive:()=>{},observer:{snapshot:()=>({}),close:()=>closed++}});c.port1.postMessage({type:'pgcpu1-observation-request',nonce:'foreign',context:f.grant.context,identity,id:1,op:'snapshot'});try{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));assert.equal(closed,1);assert.equal(server.snapshot().closed,true);}finally{c.port1.close();server.close();}});


test('clock intervals must intersect before the native start command is sent',async()=>{const f=fixture(),host=fakeHost(f,{clockMismatch:true}),t=new PgCpu1PrivateNativeTransport({grant:f.grant,clock:f.clock.binding(),spawn:host.spawn,readPinned:f.reader});await assert.rejects(f.clock.drive(t.open({deadlineParentMs:100})),/CLOCK_INTERSECTION/);assert.equal(host.requests.filter(r=>r.op==='start').length,0);});

test('registered resolution metadata is pinned and unknown resolutions are rejected before lookup',()=>{const f=fixture(),o=fakeObserver(f),identity={imageId:'parent',role:'parent',pid:400,threadId:0,creationToken:'100',nonce:'resolve',scopeToken:f.permit.context.scopeToken},s=verifyPgCpu1ObservationGrant(f.grant),observer=installPgCpu1EarlyObserver({grant:f.grant,role:'parent',identity,...o.options}),r=s.config.resolutions[0];assert.equal(o.hooks.resolve(r.specifier,{parentURL:r.parentURL},()=>({url:r.url})).url,r.url);let called=0;assert.throws(()=>o.hooks.resolve('./unknown.mjs',{parentURL:r.parentURL},()=>{called++;return {url:r.url};}),/UNREGISTERED_RESOLUTION/);assert.equal(called,0);assert.deepEqual(observer.snapshot().packagePaths,r.packagePaths);observer.close();});

test('timer setup failure rejects and clears the private observation request',async()=>{const f=fixture(),c=new MessageChannel(),identity={imageId:'parent',role:'parent',pid:400,threadId:0,creationToken:'100',nonce:'timer',scopeToken:f.permit.context.scopeToken},client=createPgCpu1ObservationClient({port:c.port1,nonce:'timer',context:f.grant.context,identity,clock:{now:()=>0,setTimer:()=>{throw Error('timer');},clearTimer:()=>{}}});await assert.rejects(client.request('snapshot',{}, {deadlineParentMs:10}),/TIMER/);assert.equal(client.snapshot().pending,0);client.close();c.port2.close();});


test('the bootstrap prefix must close over every declared eager dependency',()=>{assert.throws(()=>fixture({badPrelude:true}),/PRELUDE_MEMBER/);});


test('a late fulfilled native RPC never repairs its expired wrapper',async()=>{const f=await opened({hangOp:'baseline'});await assert.rejects(f.clock.drive(f.transport.invoke('baseline',{pid:'400'},{deadlineParentMs:10})),/TIMEOUT/);f.host.respondLate();assert.equal(f.transport.snapshot().pendingSources.length,0);const r=await f.clock.drive(f.transport.close({deadlineParentMs:100}));assert.equal(r.complete,false);assert(r.snapshot.faults.includes('RPC_TIMEOUT'));});

test('transformed module bytes cannot become a complete early entry',()=>{const f=fixture(),o=fakeObserver(f),state=verifyPgCpu1ObservationGrant(f.grant),identity={imageId:'parent',role:'parent',pid:400,threadId:0,creationToken:'100',nonce:'bytes',scopeToken:f.permit.context.scopeToken},observer=installPgCpu1EarlyObserver({grant:f.grant,role:'parent',identity,...o.options});assert.throws(()=>o.hooks.load(pathToFileURL(state.loaders.parent.entry.absolutePath).href,{},()=>({format:'module',source:'export const changed=1;'})),/TRANSFORMED_SOURCE/);assert.equal(observer.snapshot().complete,false);observer.close();});
