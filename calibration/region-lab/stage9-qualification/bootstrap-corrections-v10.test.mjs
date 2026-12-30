import {fileURLToPath} from 'node:url';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {createBootstrapHostGateV10,validateHostCoverageV10} from './bootstrap-host-gate-v10.mjs';
import {runInjectedBootstrapSupervisorV10,verifyInjectedBootstrapRecordsV10,verifyBootstrapRunV10} from './bootstrap-runtime-v10.mjs';
import {validateBootstrapCaptureV10,validateBootstrapCaseSetV10} from './bootstrap-evidence-v10.mjs';
import {buildPrivateProfileV8} from './windows-private-profile-v8.mjs';import {makeProfile} from './wire-fixture-v8.mjs';
import {fixtureV10} from './bootstrap-corrections-v10-fixture.mjs';import {fakeClock,drive} from './held-job-fixture-v5.mjs';
import {runBootstrapCaseV10,analyzeBootstrapCasesV10} from './bootstrap-qualification-v10.mjs';
import {hashV10,verifyBootstrapPacketV10} from './bootstrap-permit-v10.mjs';
import {deriveClockMapping,summarizeMapping,NATIVE_CLOCK_DOMAIN,PARENT_CLOCK_DOMAIN} from './windows-clock-binding-v8.mjs';
const packetURL=new URL('../../../docs/audit/region-lab-stage9-m4-bootstrap-corrections-20261211/runtime-qualification.proposed.json',import.meta.url);
const online=(a,b)=>({online:true,startParentMs:a,endParentMs:b,observedParentMs:b,raw:'Online\n',exit:{code:0,signal:null},streamsJoined:true});
for(const fault of ['ram','ac','deadline'])test('R1: '+fault+' during awaited pre-power prevents any case entry',async()=>{
  let time=0,ram=4096,launches=0,resourceCallback,powerCallback;const clock={now:()=>time};
  const result=await runInjectedBootstrapSupervisorV10({packet:{cases:['empty-job']},clock,snapshot:()=>({availableMiB:ram,cpus:4}),
    every:(fn,ms)=>{if(ms===100)resourceCallback=fn;else powerCallback=fn;return ms;},stopEvery(){},
    powerQuery:async()=>{const a=time;if(fault==='ram'){ram=1024;resourceCallback();}if(fault==='deadline'){time=40001;resourceCallback();}if(fault==='ac')throw Error('AC_LOST');return online(a,time);},
    makeSpawner:()=>({reconcile:async()=>({joined:true})}),runCase:async()=>{launches++;return{passed:false,error:'INJECTED_STOP'};}});
  assert.equal(launches,0);assert.equal(result.cases.length,0);assert.equal(result.analysis.bootstrapScreenPassed,false);assert.ok(result.failure);assert.equal(result.scope,'INJECTED_SUPERVISOR_NOT_PHYSICAL');
});
test('R1: ownership callback failure is fenced at actual spawn boundary',async()=>{
  const clock=fakeClock();let ram=4096;const gate=createBootstrapHostGateV10({clock,snapshot:()=>({availableMiB:ram,cpus:4})});gate.observePower(online(0,0));
  const f=fixtureV10({clock,assertLaunch:()=>gate.assertLaunch(),onOwned:()=>{ram=1024;gate.resource();}});
  const r=await drive(runBootstrapCaseV10({name:'empty-job',spawner:f.spawner,clock,publishOwned(){}}),clock);
  assert.equal(f.calls,0);assert.equal(r.passed,false);assert.match(r.error,/RESOURCE_GATE/);
});
test('R1: AC failure remains latched after a later online observation',()=>{const clock=fakeClock(),g=createBootstrapHostGateV10({clock,snapshot:()=>({availableMiB:4096,cpus:4})});g.fail('POWER_CHECK:AC_LOST');assert.throws(()=>g.observePower(online(0,0)),/AC_LOST/);assert.throws(()=>g.assertLaunch(),/AC_LOST/);});
test('R1: stale power and elapsed original deadline cannot authorize spawn',()=>{for(const t of [2001,40000]){const clock=fakeClock(),g=createBootstrapHostGateV10({clock,snapshot:()=>({availableMiB:4096,cpus:4})});g.observePower(online(0,0));clock.set(t);assert.throws(()=>g.assertLaunch(),/POWER_STALE|SCREEN_DEADLINE/);}});
let fixturePromise;
async function screen(){return fixturePromise??=makeScreen();}
async function makeScreen(){
  const packet=JSON.parse(fs.readFileSync(packetURL)),profiles=packet.profiles.map(buildPrivateProfileV8),clock=fakeClock(),cases=[],resources=[],power=[];
  for(const [i,name]of packet.cases.entries()){
    const a=clock.now();clock.set(a+1);power.push({...online(a,a+1),phase:'pre',caseIndex:i});resources.push({availableMiB:4096,cpus:4,observedParentMs:clock.now()});
    const f=fixtureV10({profile:profiles[i],clock,fragment:i===1?7:0,rawNegative:i>=2});const c=await drive(runBootstrapCaseV10({name,spawner:f.spawner,clock,publishOwned(){}}),clock,4000);assert.equal(c.passed,true,JSON.stringify(c));cases.push(c);
    const b=clock.now();clock.set(b+1);power.push({...online(b,b+1),phase:'post',caseIndex:i});resources.push({availableMiB:4096,cpus:4,observedParentMs:clock.now()});
  }
  const host={format:'S9_M4_BOOTSTRAP_V10_HOST',startParentMs:0,endParentMs:clock.now(),deadlineParentMs:40000,resources,power,failure:null};return {packet,profiles,cases,host};
}
test('R2: all five injected captures replay successfully without physical acceptance',async()=>{const s=await screen();assert.equal(validateBootstrapCaseSetV10(s.cases,s.profiles,'INJECTED_TEST_NOT_PHYSICAL').acceptance,false);assert.equal(validateHostCoverageV10(s.host,s.cases).consistent,true);});
for(const [id,mutate,pattern]of [
 ['missing raw',c=>{delete c.processEvidence.raw;},/RAW_SUMMARY_MISSING/],
 ['missing transcript',c=>{delete c.processEvidence.capture;},/RAW_CAPTURE_REQUIRED/],
 ['raw hash',c=>{c.processEvidence.capture.sha256='0'.repeat(64);},/RAW_CAPTURE_REQUIRED/],
 ['raw identity',c=>{const cap=c.processEvidence.capture,r=cap.events.find(e=>e.kind==='stdout'),f=JSON.parse(Buffer.from(r.b64,'base64'));f.pid=9999;r.b64=Buffer.from(JSON.stringify(f)+'\n').toString('base64');c.processEvidence.raw[0].b64=r.b64;cap.sha256=hashV10(JSON.stringify(cap.events));},/RAW_IDENTITY/],
 ['reply summary',c=>{c.result.commands[3].reply.body.activeProcesses=1;},/RAW_CONTROL_SUMMARY/],
 ['clock sample',c=>{c.result.session.clockSamples[0].nativeMs+=1;},/RAW_CLOCK_CONTRADICTION/],
 ['native sequence',c=>{const cap=c.processEvidence.capture,r=cap.events.find(e=>e.kind==='stdout'),f=JSON.parse(Buffer.from(r.b64,'base64'));f.seq=9;r.b64=Buffer.from(JSON.stringify(f)+'\n').toString('base64');c.processEvidence.raw[0].b64=r.b64;cap.sha256=hashV10(JSON.stringify(cap.events));},/RAW_NATIVE_SEQUENCE/],
 ['process close',c=>{const cap=c.processEvidence.capture;cap.events.pop();cap.sha256=hashV10(JSON.stringify(cap.events));},/CAPTURE_JOIN/]
])test('R2 rejects '+id+' even with rehashed mutable records',async()=>{const s=await screen(),c=structuredClone(s.cases[0]);mutate(c);assert.throws(()=>validateBootstrapCaptureV10(c,s.profiles[0],'INJECTED_TEST_NOT_PHYSICAL'),pattern);});
test('R2 rejects injected session diagnostics under a physical capture claim',async()=>{const s=await screen(),c=structuredClone(s.cases[0]);c.processEvidence.mode=c.processEvidence.capture.mode='PHYSICAL_CAPTURE_NOT_QUALIFIED';assert.throws(()=>validateBootstrapCaptureV10(c,s.profiles[0]),/SESSION_PROVENANCE/);});
for(const fault of ['identical power times','missing post check','resource gap','failed host'])test('R2 rejects host coverage: '+fault,async()=>{const s=await screen(),h=structuredClone(s.host);if(fault==='identical power times')h.power.forEach(p=>{p.startParentMs=p.endParentMs=p.observedParentMs=0;});if(fault==='missing post check')h.power.pop();if(fault==='resource gap')h.resources=[h.resources[0]];if(fault==='failed host')h.failure='RESOURCE_GATE';assert.throws(()=>validateHostCoverageV10(h,s.cases),/HOST_/);});
async function records(){
  const s=await screen(),cases=structuredClone(s.cases);for(const c of cases){c.processEvidence.mode=c.processEvidence.capture.mode='PHYSICAL_CAPTURE_NOT_QUALIFIED';if(c.result.session){const d=c.result.session;d.scope='PHYSICAL_CAPTURE_NOT_QUALIFIED';d.mapping=summarizeMapping(deriveClockMapping({samples:d.clockSamples,nativeDomain:NATIVE_CLOCK_DOMAIN,parentDomain:PARENT_CLOCK_DOMAIN,source:'MEASURED_PROBES'}));}}
  const map=new Map(),put=(n,x)=>map.set(n,Buffer.from(JSON.stringify(x,null,2)+'\n')),packetHash=hashV10(JSON.stringify(s.packet,null,2)+'\n');
  // Entirely IN MEMORY modeled format. This is never loaded/consumed as authority or written as an ACTIVE receipt.
  put('receipt.json',{format:'S9_M4_BOOTSTRAP_V10_OWNER_RECEIPT',status:'ACTIVE',mode:'PHYSICAL',packetSha256:packetHash,runId:s.packet.runId,attemptsAuthorized:1,automaticRetry:false,rebuild:false,workloadLaunch:false,ownerAuthorization:'IN MEMORY UNIT MODEL ONLY - NO OWNER AUTHORIZATION'});
  const receiptHash=hashV10(map.get('receipt.json'));
  put('attempt.json',{format:'S9_M4_BOOTSTRAP_V10_ATTEMPT',mode:'PHYSICAL',attempt:1,attemptConsumed:true,startedUtc:'2026-12-11T00:00:00Z',runId:s.packet.runId,packetSha256:packetHash,receiptSha256:receiptHash});
  put('registration.json',{format:'S9_M4_BOOTSTRAP_V10_REGISTRATION',mode:'PHYSICAL',attemptConsumedBeforePreflight:true,packet:s.packet,packetSha256:packetHash,receiptSha256:receiptHash});cases.forEach((c,i)=>put('case-'+i+'.json',c));put('host.json',s.host);put('analysis.json',analyzeBootstrapCasesV10(cases));rehash(map);return map;
}
function rehash(map){const registration=JSON.parse(map.get('registration.json'));map.set('artifacts.json',Buffer.from(JSON.stringify({format:'S9_M4_BOOTSTRAP_V10_ARTIFACTS',packetSha256:registration.packetSha256,files:[...map].filter(([n])=>n!=='artifacts.json').map(([name,b])=>({name,sha256:hashV10(b)}))})));}
test('R2: shared saved-run parser accepts a consistent in-memory model only as offline evidence',async()=>{const r=verifyInjectedBootstrapRecordsV10(await records());assert.equal(r.verifiedOffline,true);assert.equal(r.verified,false);assert.equal(r.bootstrapScreenPassed,false);assert.equal(r.acceptance,false);});
for(const [name,file,mutate,pattern]of [
 ['synthetic attempt','attempt.json',x=>{x.format='SYNTHETIC_REVIEW_FIXTURE_NOT_AN_ACTUAL_ATTEMPT';},/ATTEMPT_LINEAGE/],
 ['receipt mismatch','attempt.json',x=>{x.receiptSha256='0'.repeat(64);},/REGISTRATION_RECEIPT_BINDING/],
 ['injected session','case-0.json',x=>{x.result.session.scope='INJECTED_TEST_NOT_PHYSICAL';},/SESSION_PROVENANCE/],
 ['raw omission','case-0.json',x=>{delete x.processEvidence.raw;},/RAW_SUMMARY_MISSING/],
 ['host snapshot fabrication','host.json',x=>{x.power.forEach(p=>{p.startParentMs=p.endParentMs=p.observedParentMs=0;});},/HOST_POWER_BRACKET/]
])test('R2 saved records reject '+name+' after all artifact hashes are recomputed',async()=>{const map=await records(),x=JSON.parse(map.get(file));mutate(x);map.set(file,Buffer.from(JSON.stringify(x)));rehash(map);assert.throws(()=>verifyInjectedBootstrapRecordsV10(map),pattern);});
test('V9 reviewed counterexample cannot pass the new physical verifier',()=>{const d=new URL('../../../docs/audit/region-lab-stage9-m4-bootstrap-review-20261211/synthetic-capture-NOT-PHYSICAL/',import.meta.url);assert.throws(()=>verifyBootstrapRunV10(fileURLToPath(d)),/ARTIFACT_FORMAT/);});
test('corrected inactive packet verifies byte pins only',()=>{const p=JSON.parse(fs.readFileSync(packetURL));assert.equal(verifyBootstrapPacketV10(p).nativeExecuted,false);});

test('R1: a latched failure before the power microtask prevents helper entry too',async()=>{
 let ram=4096,callback,queries=0;const work=runInjectedBootstrapSupervisorV10({packet:{cases:['empty-job']},clock:{now:()=>0},snapshot:()=>({availableMiB:ram,cpus:4}),every:(fn,ms)=>{if(ms===100)callback=fn;return ms;},stopEvery(){},powerQuery:async()=>{queries++;return online(0,0);},makeSpawner:()=>{throw Error('NO_SPAWNER');}});
 ram=1024;callback();const result=await work;assert.equal(queries,0);assert.equal(result.analysis.bootstrapScreenPassed,false);
});
