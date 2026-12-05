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
class Clock {t=0;n=0;timers=new Map();activity=0;now=()=>this.t;set=(fn,ms)=>{const id=++this.n;this.timers.set(id,{fn,at:this.t+ms});return id;};clear=id=>this.timers.delete(id);binding(){return createPgCpu1InjectedParentClock({nowNs:()=>BigInt(Math.round(this.t*1e6)),setTimer:this.set,clearTimer:this.clear});}async drive(p){let done=false,v,e;p.then(x=>{done=true;v=x;},x=>{done=true;e=x;});for(let i=0;i<5000&&!done;i++){for(let j=0;j<40&&!done;j++)await new Promise(r=>setImmediate(r));if(done)break;const first=[...this.timers].sort((a,b)=>a[1].at-b[1].at)[0];assert(first,'pending source without watchdog');this.t=first[1].at;this.timers.delete(first[0]);first[1].fn();}assert(done,'work bound');if(e)throw e;return v;}}
function fixture({scope=true,badPrelude=false}={}){
 let config;const source=observationLaunchSourceFixture();
 const f=authorityFixture(()=>{},({p,data})=>{
  const replace=(role,b)=>{const r=p.inputs.find(x=>x.role===role);data.set(r.path,b);Object.assign(r,{bytes:b.length,sha256:hash(b)});};
  replace('node',Buffer.from('file-node'));p.runtime.nodeSha256=hash(Buffer.from('file-node'));replace('broker-binary',Buffer.from('file-broker-binary'));replace('helper-binary',Buffer.from('file-helper-binary'));replace('native-inventory',Buffer.from(source.inventoryBytes));const sourceGraph=JSON.parse(source.manifestBytes);if(badPrelude){const row=sourceGraph.files.at(-1);row.dependencies=['C:/pgcpu1-test/missing.mjs'];row.eagerDependencies=[...row.dependencies];}replace('source-closure',Buffer.from(JSON.stringify(sourceGraph)));
  const add=(role,file,text)=>{const b=Buffer.from(text);data.set(file,b);const pin={role,path:file,bytes:b.length,sha256:hash(b)};p.inputs.push(pin);return pin;};
  for(const n of ['initdb','postgres','pg_ctl','createdb'])add('pg-'+n,'fixture/pg-'+n+'.exe','fake-pg-'+n);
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
  else if(m.op==='baseline'){emit('baseline-path',id,m.op,{path:'C:/owned/core.dll'});emit('response',id,m.op,{pid:Number(m.payload.pid),creationToken:Number(m.payload.pid)===900?'200':Number(m.payload.pid)===400?'100':String(Number(m.payload.pid)*10),pathCount:1,beforeQpc:String(1000+f.clock.t),throughQpc:String(1000+f.clock.t),historyComplete:false});}
  else if(m.op==='seal'){if(options.exitBeforeReply)child.emit('exit',0,null);const digest=createHash('sha256');for(const record of (options.records??[{sequence:1,qpc:'1001',pid:400,osThreadId:1234,kind:'module',creationToken:'100',path:'\\Device\\Volume\\core.dll',intentKey:null},{sequence:2,qpc:'1001',pid:900,osThreadId:4321,kind:'module',creationToken:'200',path:'\\Device\\Volume\\core.dll',intentKey:null}]))digest.update(emit('event',id,m.op,record));const proof={sessionId:binding.sessionId,sourceComplete:true,sourceFaults:[],controllerStopped:true,consumerEof:true,consumerClosed:true,consumerStatus:0,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,pendingStartup:false,pendingStop:false,pendingConsumer:false,completedQpc:String(1000+f.clock.t),eventCount:(options.records??[1,2]).length,rawTranscriptSha256:digest.digest('hex'),...options.proof};emit('response',id,m.op,proof);}
 });return true;},end(){if(ended)return;ended=true;if(!options.noExit)queueMicrotask(()=>{child.emit('exit',0,null);child.emit('close',0,null);});}};
 let calls=0;const spawn=(file,args,opts)=>{calls++;assert.equal(opts.shell,false);assert.equal(opts.windowsHide,true);assert.deepEqual(opts.env,{});if(options.spawnError)queueMicrotask(()=>{child.emit('error',Error('spawn failed'));child.emit('exit',-2,null);child.emit('close',-2,null);});return child;};return {child,spawn,requests,respondLate(){assert(held);emit('baseline-path',Number(held.id),held.op,{path:'C:/owned/core.dll'});emit('response',Number(held.id),held.op,{pid:400,creationToken:'100',pathCount:1,beforeQpc:'1000',throughQpc:'1000',historyComplete:false});},get calls(){return calls;}};
}
async function opened(options={}){const f=fixture(options),host=fakeHost(f,options),transport=new PgCpu1PrivateNativeTransport({grant:f.grant,clock:f.clock.binding(),spawn:host.spawn,readPinned:f.reader});const opened=await f.clock.drive(transport.open({deadlineParentMs:100}));return {...f,host,transport,opened};}
function fakeObserver(f,role='parent'){
 const state=verifyPgCpu1ObservationGrant(f.grant),entry=state.loaders[role].entry;let hooks,closed=0,installed=false;const options={registerHooks:h=>{installed=true;hooks=h;return {deregister(){closed++;}};},readPinned:f.reader};const importEntry=async url=>{assert(installed,'target imported before hooks');assert.equal(url,pathToFileURL(entry.absolutePath).href);hooks.load(url,{},()=>({format:'module',source:f.reader({...entry,path:entry.absolutePath})}));return {ready:true};};return {options,importEntry,get hooks(){return hooks;},get closed(){return closed;}};
}


export {fixture,Clock,fakeHost,fakeObserver,hash};
