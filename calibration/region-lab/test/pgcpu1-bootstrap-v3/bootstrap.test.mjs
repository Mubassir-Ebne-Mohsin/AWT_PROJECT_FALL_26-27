import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {fixture,enc,sha} from './fixture.mjs';import {graph,identity} from './base-fixture.mjs';
import {validateActiveCapProofV3,assertActiveCapProofV3,activeCapStrictlyUnreachedV3} from '../../lib/pgcpu1-active-cap-proof-v3.mjs';
import {validateActiveCapProofV2} from '../../lib/pgcpu1-active-cap-proof-v2.mjs';
import {BOOTSTRAP_CHRONOLOGY_V3_SHA256} from '../../lib/pgcpu1-bootstrap-admission-v3.mjs';
function verify(f){const input=f.sealInput(),g=graph(f.f);return {proof:validateActiveCapProofV3({policy:f.f.policy,graph:g,evidenceBytes:input.limitBytes,evidenceSha256:input.limitSha256,...input}),g,input};}
test('V3 admits real post-birth setup only with complete admission proof and no physical claim',()=>{const f=fixture(),{proof,g}=verify(f);assert.equal(f.limits.bootstrap.birthQpc,'1');assert.equal(f.limits.jobs.at(-1).beforeCreationQpc,'2');assert.equal(proof.metadataConsistent,true);assert.equal(proof.complete,false);assert.equal(proof.physicalQualified,false);assert.doesNotThrow(()=>assertActiveCapProofV3(proof,f.f.policy,g));assert.throws(()=>assertActiveCapProofV3({...proof},f.f.policy,g),/PRIVATE_ACTIVE_CAP_V3/);assert.equal(sha(f.chronologyBytes),BOOTSTRAP_CHRONOLOGY_V3_SHA256);});
test('original V2 proof still refuses the same post-birth setup',()=>{const f=fixture();f.sealInput();const data=structuredClone(f.limits);data.format='pgcpu1-active-cap-evidence-v2';delete data.chronologySha256;delete data.admissionSha256;delete data.admissionTraceSha256;const b=enc(data);assert.throws(()=>validateActiveCapProofV2({policy:f.f.policy,graph:graph(f.f),evidenceBytes:b,evidenceSha256:sha(b)}),/V2_LIMIT_HOST_WINDOW/);});
for(const [name,change,reason]of [
 ['missing initial broker',f=>f.admission.firstSnapshot.totalProcesses=0,/FIRST_ACCOUNTING/],
 ['extra initial process',f=>f.admission.firstSnapshot.totalProcesses=2,/FIRST_ACCOUNTING/],
 ['inactive broker',f=>f.admission.firstSnapshot.activeProcesses=0,/FIRST_ACCOUNTING/],
 ['terminated early child',f=>f.admission.firstSnapshot.totalTerminatedProcesses=1,/FIRST_ACCOUNTING/],
 ['assignment precedes cap setup',f=>f.admission.assignmentStartQpc='1',/ADMISSION_ORDER/],
 ['reversed assignment interval',f=>f.admission.assignmentEndQpc='1',/ADMISSION_ORDER/],
 ['accounting before assignment',f=>f.admission.firstSnapshot.startedQpc='2',/ADMISSION_ORDER/],
 ['accounting after fence',f=>f.admission.firstSnapshot.completedQpc='940',/ADMISSION_ORDER/],
 ['child before initial snapshot',f=>f.admission.firstSnapshot.completedQpc='6',/TRACE_WINDOW|CHILD_BEFORE_SNAPSHOT/],
 ['trace starts after broker birth',f=>f.prefix.armedQpc='2',/TRACE_WINDOW/],
 ['trace ends before initial snapshot',f=>f.prefix.throughQpc='3',/TRACE_WINDOW/],
 ['uncertain broker birth crosses arm',f=>f.prefix.brokerBirth.uncertaintyQpc='2',/TRACE_WINDOW/],
 ['wrong broker epoch',f=>f.prefix.brokerBirth.identity={...f.prefix.brokerBirth.identity,creationFileTime:'77'},/TRACE_WINDOW/],
 ['wrong admission Job',f=>f.admission.containerId='other',/ADMISSION_SCOPE/],
 ['foreign admission plan',f=>f.admission.planSha256='b'.repeat(64),/ADMISSION_SCOPE/],
 ['foreign admission context',f=>f.admission.context={...f.admission.context,generation:'foreign'},/ADMISSION_SCOPE/],
 ['foreign trace context',f=>f.prefix.context={...f.prefix.context,generation:'foreign'},/TRACE_SCOPE/],
 ['foreign trace schema',f=>f.prefix.schemaSha256='b'.repeat(64),/TRACE_SCOPE/],
 ['unknown early process',f=>f.prefix.children.push({identity:identity(9,'other'),parent:f.p.broker,qpc:'2',uncertaintyQpc:'0'}),/CHILD_JOIN/],
 ['missing known prefix child',f=>f.prefix.throughQpc='5',/MISSING_CHILD/],
 ['unknown outer Job',f=>f.limits.unknownOuterJobs=1,/LIMIT_SCOPE/],
 ['limit reset',f=>f.limits.jobs.at(-1).limitSetCount=2,/LIMIT_IMMUTABLE/],
 ['child Job cap installed late',f=>f.limits.jobs[0].beforeCreationQpc='6',/LIMIT_WINDOW/],
 ['backdated bootstrap cap',f=>f.limits.jobs.at(-1).beforeCreationQpc='0',/ADMISSION_ORDER|TRACE_WINDOW/]
])test('V3 refuses '+name,()=>{const f=fixture();change(f);assert.throws(()=>verify(f),reason);});
for(const field of ['continuousFromArmed','controllerStopped','consumerEof','consumerClosed'])test('refuses incomplete prefix '+field,()=>{const f=fixture();f.prefix.source[field]=false;assert.throws(()=>verify(f),/TRACE_SOURCE/);});
for(const field of ['eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','unknownEvents','unresolvedEvents','consumerStatus'])test('refuses prefix diagnostic '+field,()=>{const f=fixture();f.prefix.source[field]=1;assert.throws(()=>verify(f),/TRACE_SOURCE/);});
test('later prefix children join exact roots and descendants, without requiring pre-birth Job installation',()=>{const f=fixture();f.prefix.throughQpc='60';f.prefix.children=[{identity:f.f.i,parent:f.p.broker,qpc:'5',uncertaintyQpc:'0'}, {identity:f.f.prep,parent:f.f.i,qpc:'60',uncertaintyQpc:'0'}];assert.doesNotThrow(()=>verify(f));f.prefix.children[1].parent=f.p.broker;assert.throws(()=>verify(f),/CHILD_JOIN/);});
test('strict lifetime cap still refuses equality',()=>{assert.equal(activeCapStrictlyUnreachedV3(1025,1025),false);assert.equal(activeCapStrictlyUnreachedV3(1024,1025),true);});
test('changed chronology bytes or substituted admission hash cannot pass',()=>{const f=fixture(),input=f.sealInput(),g=graph(f.f);const args={policy:f.f.policy,graph:g,evidenceBytes:input.limitBytes,evidenceSha256:input.limitSha256,...input};assert.throws(()=>validateActiveCapProofV3({...args,chronologyBytes:Buffer.concat([input.chronologyBytes,Buffer.from(' ')])}),/CHRONOLOGY_PIN/);assert.throws(()=>validateActiveCapProofV3({...args,admissionBytes:Buffer.from('{}\n')}),/ADMISSION_BYTES/);});
test('V3 private pipe/capture/provider lifecycle consumes native admission and seals the corrected proof',async()=>{const f=fixture();await f.ready();assert.equal(f.requests.find(x=>x.op==='bind').payload.chronologyRevisionSha256,BOOTSTRAP_CHRONOLOGY_V3_SHA256);f.feed();await f.launch();const r=await f.lifecycle.finalize({cutoffMs:1000});assert.deepEqual(r.faults,[]);assert.equal(f.lifecycle.sealEvidence(f.sealInput()).metadataConsistent,true);assert.equal(f.lifecycle.accounting(f.f.i.containerId).complete,false);assert.equal(f.lifecycle.raw().seal.admissionBytes.equals(enc(f.admission)),true);assert.equal(f.clock.pendingTimers,0);});
test('native admission cannot be replaced after raw evidence collection',async()=>{const f=fixture();await f.ready();f.feed();await f.launch();await f.lifecycle.finalize({cutoffMs:1000});f.admission.firstSnapshot.totalProcesses=2;assert.throws(()=>f.lifecycle.sealEvidence(f.sealInput()),/LIFECYCLE_ADMISSION_JOIN/);});
const native=n=>readFileSync(new URL('../../native/'+n+'.cs',import.meta.url),'utf8');
test('native TEXT: actual assignment bounds and immediate exact-one accounting',()=>{const s=native('pgcpu1-job-evidence-emitter-v3');assert.match(s,/assignmentStartQpc=Stopwatch.GetTimestamp\(\);Need\(AssignProcessToJobObject/);assert.match(s,/assignmentEndQpc=Stopwatch.GetTimestamp\(\)/);assert.match(s,/a.TotalProcesses==1&&a.ActiveProcesses==1&&a.TotalTerminatedProcesses==0/);assert.match(s,/!admissionStarted/);assert.match(s,/ADMISSION_BINDING/);});
test('native TEXT: V4 host requires chronology pin and assigns before hello/child creation',()=>{const s=native('pgcpu1-acquisition-private-host-v4');assert.match(s,/CHRONOLOGY_V3_PIN/);assert.match(s,/bootstrapEvidence.AssignBootstrapOnce\(GetCurrentProcess\(\)\)/);assert.match(s,/bootstrapEvidence.Admission\(CoverageHash,PlanHash,Context,Broker\)/);const a=s.indexOf('bootstrapEvidence.AssignBootstrapOnce'),b=s.indexOf('Emit(0,"hello"');assert.ok(a>=0&&b>a);});

test('admission trace cannot carry an extra context field or duplicate child',()=>{const f=fixture();f.prefix.context={...f.prefix.context,other:'value'};assert.throws(()=>verify(f),/FIELDS/);const h=fixture();h.prefix.throughQpc='5';const child={identity:h.f.i,parent:h.p.broker,qpc:'5',uncertaintyQpc:'0'};h.prefix.children=[child,child];assert.throws(()=>verify(h),/CHILD_JOIN/);});
test('prefix must cover broker birth uncertainty and the whole first snapshot',()=>{const f=fixture();f.prefix.brokerBirth.uncertaintyQpc='1';f.prefix.armedQpc='1';assert.throws(()=>verify(f),/TRACE_WINDOW/);});

test('a known child before first accounting completion is refused even when present in the prefix',()=>{const f=fixture();f.admission.firstSnapshot.completedQpc='6';f.prefix.throughQpc='6';f.prefix.children=[{identity:f.f.i,parent:f.p.broker,qpc:'5',uncertaintyQpc:'0'}];assert.throws(()=>verify(f),/EARLY_CHILD|CHILD_BEFORE_SNAPSHOT/);});
test('internally valid replacement assignment interval cannot replace collected native admission',async()=>{const f=fixture();await f.ready();f.feed();await f.launch();await f.lifecycle.finalize({cutoffMs:1000});f.admission.assignmentStartQpc='3';assert.throws(()=>f.lifecycle.sealEvidence(f.sealInput()),/LIFECYCLE_ADMISSION_JOIN/);});

test('admission and prefix timestamps must explicitly use QPC',()=>{const f=fixture();f.admission.clockType='FILETIME';assert.throws(()=>verify(f),/ADMISSION_SCOPE/);const g=fixture();g.prefix.clockType='FILETIME';assert.throws(()=>verify(g),/TRACE_SCOPE/);});
