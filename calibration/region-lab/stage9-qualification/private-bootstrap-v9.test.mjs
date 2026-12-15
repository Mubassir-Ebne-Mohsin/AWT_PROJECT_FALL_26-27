import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createInjectedSpawnerV9,createPhysicalSpawnerV9} from './private-spawner-v9.mjs';
import {createPrivateManagedWireSessionV9} from './managed-wire-session-v9.mjs';
import {runBootstrapCaseV9,analyzeBootstrapCasesV9} from './bootstrap-qualification-v9.mjs';
import {hashV9,loadBootstrapPermitV9,consumeBootstrapPermitV9,assertConsumedBootstrapV9,claimBootstrapCaseV9,verifyBootstrapPacketV9} from './bootstrap-permit-v9.mjs';
import {createWorld,makeProfile} from './wire-fixture-v8.mjs';
import {fakeClock,drive} from './held-job-fixture-v5.mjs';
import {encodeFrame} from './managed-wire-frame-v8.mjs';
const packetURL=new URL('../../../docs/audit/region-lab-stage9-m4-private-bootstrap-20261211/runtime-qualification.proposed.json',import.meta.url);
function fixture(options={}){
  const w=createWorld({options:{fragment:options.fragment??0,kernel:options.kernel??{}}}),clock=w.clock;
  const child=new EventEmitter();child.pid=options.pid??7001;child.stdin=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();
  let owned=false,calls=0,kills=0,ended=false;
  const close=(code,signal=null)=>{if(ended)return;ended=true;child.stdout.emit('end');child.stderr.emit('end');child.emit('exit',code,signal);if(!options.holdClose)child.emit('close',code,signal);};
  child.stdin.write=b=>{if(options.rawNegative){const text=b.toString();clock.at(clock.now()+1,()=>{const duplicate=text.includes('"v":8,"v":8'),code=duplicate?2:4,reason=duplicate?'InvalidDataException:STRICT_JSON':'EMERGENCY';child.stdout.emit('data',encodeFrame({v:8,ch:'shim',seq:1,nativeMs:3,kind:'fault',code:reason,raw:reason}));close(code);});return true;}return w.child.write(b);};
  child.stdin.end=()=>{if(options.rawNegative){clock.at(clock.now()+1,()=>{child.stdout.emit('data',encodeFrame({v:8,ch:'shim',seq:1,nativeMs:3,kind:'fault',code:'PARENT_LOST',raw:'PARENT_LOST'}));close(3);});}else w.child.endInput();};
  child.kill=()=>{kills++;clock.at(clock.now()+1,()=>close(9,'SIGKILL'));return !options.killRefused;};
  for(const [name,emitter,event] of [['onStdout',child.stdout,'data'],['onStderr',child.stderr,'data'],['onStdoutEnd',child.stdout,'end'],['onStderrEnd',child.stderr,'end'],['onDrain',child.stdin,'drain']])w.child[name](b=>{if(name==='onStdout'&&options.noReady)return;emitter.emit(event,options.corruptReady&&name==='onStdout'?Buffer.from('{}\n'):b);});
  w.child.onExit(x=>{ended=true;child.emit('exit',x.code,x.signal);if(!options.holdClose)child.emit('close',x.code,x.signal);});
  const spawner=createInjectedSpawnerV9({profile:w.profile,clock,fragmentWrites:options.fragment?7:0,publishOwned(){owned=true;},spawn(file,args,config){
    assert.equal(owned,true);calls++;assert.equal(file,w.profile.shim.path);assert.deepEqual(args,['--qualification-wire-v8']);assert.equal(config.shell,false);assert.equal(config.windowsHide,true);assert.equal(config.detached,false);assert.deepEqual(config.stdio,['pipe','pipe','pipe']);assert.deepEqual(config.env,w.profile.environment);
    if(options.throwSpawn)throw Error('injected');
    if(options.rawNegative)clock.at(clock.now()+1,()=>child.stdout.emit('data',encodeFrame({v:8,ch:'shim',seq:0,nativeMs:0,kind:'ready',pid:7001,creationFileTime:'134000000000000777',protocolVersion:8,imageSha256:w.profile.shim.sha256,clockDomain:'NATIVE_STOPWATCH_ELAPSED_MS'})));
    else w.spawner.spawn();
    return child;
  }});
  return{w,clock,child,spawner,get calls(){return calls;},get kills(){return kills;}};
}
const acquire=f=>f.spawner.spawn({scope:'PRIVATE_PROCESS_PORT_V9',profileSha256:f.w.profile.profileSha256,shim:f.w.profile.shim});
test('physical factory refuses unbranded and cloned authority before spawn',()=>{for(const p of [{scope:'CONSUMED_PRIVATE_BOOTSTRAP_V9'},null])assert.throws(()=>createPhysicalSpawnerV9({permit:p,index:0}),/CONSUMED_PRIVATE/);});
test('private session refuses a copied/spoofed spawner',()=>{const f=fixture();assert.throws(()=>createPrivateManagedWireSessionV9({spawner:{...f.spawner},profile:f.w.profile,clock:f.clock,publishOwned(){}}),/PRIVATE_SPAWNER_BRAND/);assert.equal(f.calls,0);});
test('private pipe bootstrap replays ready only after subscribers attach',async()=>{const f=fixture(),s=createPrivateManagedWireSessionV9({spawner:f.spawner,profile:f.w.profile,clock:f.clock,publishOwned(){}});await drive(s.start(),f.clock);assert.equal(s.diagnostics().state,'BOUND');assert.equal(s.diagnostics().scope,'INJECTED_TEST_NOT_PHYSICAL');await drive(f.spawner.reconcile(),f.clock);});
test('empty Job lifecycle joins real-shaped process events without workload launch',async()=>{const f=fixture(),r=await drive(runBootstrapCaseV9({name:'empty-job',spawner:f.spawner,clock:f.clock,publishOwned(){}}),f.clock,2000);assert.equal(r.passed,true,JSON.stringify(r));assert.equal(f.kills,0);assert.equal(r.processEvidence.subscriptions,0);assert.equal(f.w.kernel.calls.includes('createSuspended'),false);});
test('seven-byte parent writes and fragmented reads preserve lifecycle',async()=>{const f=fixture({fragment:7}),r=await drive(runBootstrapCaseV9({name:'fragmented-empty-job',spawner:f.spawner,clock:f.clock,publishOwned(){}}),f.clock,4000);assert.equal(r.passed,true,JSON.stringify(r));assert.equal(f.kills,0);});
for(const name of ['duplicate-json','parent-eof','emergency'])test('negative '+name+' retains expected fault/exit without calling it clean release',async()=>{const f=fixture({rawNegative:true}),r=await drive(runBootstrapCaseV9({name,spawner:f.spawner,clock:f.clock,publishOwned(){}}),f.clock);assert.equal(r.passed,true,JSON.stringify(r));assert.equal(r.result.kind,'EXPECTED_NATIVE_REFUSAL_NOT_CLEAN_RELEASE');assert.equal(f.kills,0);});
for(const [label,option,code]of [['identity',{pid:8000},'BOOTSTRAP_ATTESTATION'],['malformed',{corruptReady:true},'BOOTSTRAP_ATTESTATION'],['no ready',{noReady:true},'BOOTSTRAP_READY_TIMEOUT'],['spawn exception',{throwSpawn:true},'SPAWN_FAILED']])test(label+' is refused and reconciled through held child',async()=>{const f=fixture(option);await assert.rejects(drive(acquire(f),f.clock),new RegExp(code));const j=await drive(f.spawner.reconcile(),f.clock);assert.equal(j.joined,true);assert.equal(f.calls,1);assert.equal(f.kills,option.throwSpawn?0:1);});
test('missing process close never becomes successful cleanup',async()=>{const f=fixture({noReady:true,holdClose:true});await assert.rejects(drive(acquire(f),f.clock),/BOOTSTRAP_READY_TIMEOUT/);const j=await drive(f.spawner.reconcile(),f.clock);assert.equal(j.joined,false);assert.ok(j.faults.includes('PROCESS_JOIN_UNCONFIRMED'));});
test('bootstrap write gate forbids workload creation even after genuine pipe acquisition',async()=>{const f=fixture(),port=await drive(acquire(f),f.clock);assert.throws(()=>port.write(encodeFrame({v:8,ch:'control',seq:0,kind:'request',request:{method:'createSuspended'}})),/BOOTSTRAP_WORKLOAD_LAUNCH_FORBIDDEN/);await drive(f.spawner.reconcile(),f.clock);});
test('single-use spawner refuses a second physical-shaped acquisition',async()=>{const f=fixture();await drive(acquire(f),f.clock);assert.throws(()=>acquire(f),/SPAWNER_REQUEST/);await drive(f.spawner.reconcile(),f.clock);assert.equal(f.calls,1);});
test('snapshot survivor cannot pass the empty Job case',async()=>{const f=fixture({kernel:{mutate:{snapshot:b=>({...b,activeProcesses:1})}}}),r=await drive(runBootstrapCaseV9({name:'empty-job',spawner:f.spawner,clock:f.clock,publishOwned(){}}),f.clock,2000);assert.equal(r.passed,false);assert.equal(r.error,'EMPTY_JOB_PROOF');});
test('all five cases are mandatory and failed evidence cannot average away',()=>{assert.equal(analyzeBootstrapCasesV9([]).bootstrapScreenPassed,false);assert.equal(analyzeBootstrapCasesV9([{name:'empty-job',passed:true}]).acceptance,false);});
test('inactive packet verification reads bytes only; exact pins remain required',()=>{const p=JSON.parse(fs.readFileSync(packetURL));assert.equal(verifyBootstrapPacketV9(p).nativeExecuted,false);const missing=structuredClone(p);missing.pins=missing.pins.filter(x=>!x.path.endsWith('bootstrap-runtime-v9.mjs'));assert.throws(()=>verifyBootstrapPacketV9(missing),/MISSING_RUNTIME_IMPORT_PIN/);p.shim.sha256='0'.repeat(64);assert.throws(()=>verifyBootstrapPacketV9(p),/BUILD2_BINARY/);});
test('temporary test receipts cannot cross into physical authority; durable attempt cannot repeat',()=>{
  const packetPath=fileURLToPath(packetURL),bytes=fs.readFileSync(packetURL),p=JSON.parse(bytes),dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-bootstrap-test-'));
  const receiptPath=path.join(dir,'test-receipt.json');const receipt={format:'S9_M4_BOOTSTRAP_V9_OWNER_RECEIPT',status:'ACTIVE',mode:'OFFLINE_BINDING_TEST',packetSha256:hashV9(bytes),runId:p.runId,attemptsAuthorized:1,automaticRetry:false,rebuild:false,workloadLaunch:false,ownerAuthorization:'OFFLINE TEST ONLY NOT OWNER AUTHORITY'};
  fs.writeFileSync(receiptPath,JSON.stringify(receipt));
  const config={packetPath,packetSha256:hashV9(bytes),receiptPath,outputRoot:dir,mode:'OFFLINE_BINDING_TEST'};
  const permit=loadBootstrapPermitV9(config),token=consumeBootstrapPermitV9(permit);
  assert.throws(()=>assertConsumedBootstrapV9({...token}),/CONSUMED_PRIVATE/);
  assert.throws(()=>assertConsumedBootstrapV9(token,'PHYSICAL'),/CONSUMED_PRIVATE/);
  assert.throws(()=>{assertConsumedBootstrapV9(token).mode='PHYSICAL';},TypeError);
  assert.throws(()=>createPhysicalSpawnerV9({permit:token,index:0}),/CONSUMED_PRIVATE/);
  assert.throws(()=>consumeBootstrapPermitV9(permit),/EEXIST|PRIVATE_PERMIT/);
  assert.throws(()=>consumeBootstrapPermitV9(loadBootstrapPermitV9(config)),/EEXIST/);
  claimBootstrapCaseV9(token,0);assert.throws(()=>claimBootstrapCaseV9(token,0),/CASE_NOT_AUTHORIZED/);
  receipt.status='INACTIVE';fs.writeFileSync(receiptPath,JSON.stringify(receipt));assert.throws(()=>loadBootstrapPermitV9(config),/OWNER_RECEIPT/);
});

test('complete injected screen analysis passes and rejects altered empty-job proof',async()=>{
 const cases=[];for(const name of ['empty-job','fragmented-empty-job','duplicate-json','parent-eof','emergency']){const f=fixture({fragment:name==='fragmented-empty-job'?7:0,rawNegative:!name.endsWith('empty-job')&&name!=='empty-job'});cases.push(await drive(runBootstrapCaseV9({name,spawner:f.spawner,clock:f.clock,publishOwned(){}}),f.clock,4000));}
 const a=analyzeBootstrapCasesV9(cases);assert.equal(a.bootstrapScreenPassed,true,JSON.stringify(a));assert.equal(a.acceptance,false);
 const broken=structuredClone(cases);broken[0].result.commands.find(x=>x.method==='snapshot').reply.body.activeProcesses=1;assert.equal(analyzeBootstrapCasesV9(broken).bootstrapScreenPassed,false);
});
