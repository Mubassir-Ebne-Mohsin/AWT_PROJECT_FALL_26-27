import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validateM4FittingEvidence } from '../lib/m4-fitting-lineage-v1.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
function corpus(n=200) {
  const ctx={runId:'future-synthetic-fit',cellId:'single-fit',seed:5009,
    protocolSha256:'a'.repeat(64),sourceInventorySha256:'b'.repeat(64),clockDomain:'synthetic-session-1'};
  const wrap=(kind,rows)=>({format:`m4-${kind}-validation-v1`,origin:'synthetic',phase:'fitting',...ctx,rows});
  const rootPlan=Array.from({length:n},(_,i)=>({id:`r${i}`,scheduledMs:i*100}));
  const roots=rootPlan.map(r=>({...r,sentMs:r.scheduledMs+1,terminalMs:r.scheduledMs+27,status:'success',statusCode:200,
    serverBeginMs:r.scheduledMs+3,serverEndMs:r.scheduledMs+23}));
  const admissions=rootPlan.map(r=>({rootId:r.id,jobId:`j${r.id}`,resourceId:'cpu',slotId:'s0',enqueuedMs:r.scheduledMs+4}));
  const spans=admissions.map((a,i)=>({...a,clockDomain:ctx.clockDomain,reservedMs:i*100+5,processingStartMs:i*100+6,
    processingEndMs:i*100+11,completionReceivedMs:i*100+13,slotReleasedMs:i*100+14}));
  return {registration:{format:'m4-fitting-validation-registration-v1',origin:'synthetic',phase:'fitting',...ctx,
    windowStartMs:0,windowEndMs:n*100,deadlineMs:100,rootPlan,
    resources:[{id:'cpu',kind:'worker',role:'foreground',slots:['s0']}]},
    roots:wrap('roots',roots),admissions:wrap('admissions',admissions),spans:wrap('spans',spans)};
}
function packed(c=corpus()) {
  const bytes=Object.fromEntries(Object.entries(c).map(([k,v])=>[k,JSON.stringify(v)]));
  const trust={expectedSha256:Object.fromEntries(Object.entries(bytes).map(([k,v])=>[k,sha(v)])),
    forbiddenRunIds:['exposed-diagnostic'],forbiddenSeeds:[101,202,303],forbiddenArtifactSha256:[]};
  return {bytes,trust};
}
const run=c=>{const {bytes,trust}=packed(c);return validateM4FittingEvidence(bytes,trust);};
const reject=(edit,pattern=/M4_LINEAGE_/)=>{const c=corpus();edit(c);assert.throws(()=>run(c),pattern);};

test('complete pinned corpus validates resource accounting and nested residual once',()=>{
  const out=run(corpus());assert.equal(out.declaredLineageValid,true);assert.equal(out.activationEligible,false);
  assert.equal(out.residualEligible,true);assert.equal(out.residualCandidates.length,200);
  assert.deepEqual(out.residualCandidates[0],{rootId:'r0',serverMs:20,observedMs:27,residualMs:7});
  const s=out.resourceSpans[0];assert.equal(s.occupiedMs,9);assert.equal(s.processingMs,5);assert.equal(s.queueWaitMs,1);
  assert.equal(s.dispatchMs+s.processingMs+s.completionMessagingMs+s.releaseTailMs,s.occupiedMs);
  assert.deepEqual(out.counts,{offered:200,sent:200,successful:200,timeouts:0,errors:0,notSent:0,admitted:200,completeResourceSpans:200});
});
test('exact external byte hashes are checked before parsing, including whitespace',()=>{
  for(const name of ['registration','roots','admissions','spans']){
    const {bytes,trust}=packed();bytes[name]+=' ';assert.throws(()=>validateM4FittingEvidence(bytes,trust),new RegExp(`HASH_${name}`));
  }
});
test('known exposed run, seed or artifact digest cannot be declared fresh',()=>{
  for(const kind of ['run','seed','artifact']){
    const {bytes,trust}=packed();if(kind==='run')trust.forbiddenRunIds.push('future-synthetic-fit');
    if(kind==='seed')trust.forbiddenSeeds.push(5009);if(kind==='artifact')trust.forbiddenArtifactSha256.push(trust.expectedSha256.spans);
    assert.throws(()=>validateM4FittingEvidence(bytes,trust),/EXPOSED_/);
  }
});
test('diagnostic, held-out and non-synthetic registrations are refused',()=>{
  for(const phase of ['heldout','diagnostic','pilot'])reject(c=>c.registration.phase=phase,/REGISTRATION/);
  reject(c=>c.registration.origin='measured',/REGISTRATION/);
});
test('every artifact binds run/cell/seed/protocol/source/clock and fitting role',()=>{
  for(const name of ['roots','admissions','spans'])for(const field of ['runId','cellId','seed','protocolSha256','sourceInventorySha256','clockDomain','phase','origin'])
    reject(c=>c[name][field]=field==='seed'?5008:'foreign',/ARTIFACT_LINEAGE/);
});
test('unknown or cross-thread span clocks never receive inferred translation',()=>{
  reject(c=>c.spans.rows[0].clockDomain='worker-local',/SPAN_LINEAGE/);
  reject(c=>delete c.spans.rows[0].clockDomain,/SCHEMA/);
});
test('missing, duplicate, reordered, foreign or altered scheduled roots rejected',()=>{
  reject(c=>c.roots.rows.pop(),/COMPLETE_COUNTS/);
  reject(c=>c.roots.rows[1]=c.roots.rows[0],/ROOT_IDENTITY/);
  reject(c=>c.roots.rows.reverse(),/ROOT_IDENTITY/);
  reject(c=>c.roots.rows[0].id='foreign',/ROOT_IDENTITY/);
  reject(c=>c.roots.rows[0].scheduledMs=.01,/ROOT_IDENTITY/);
});
test('root plan duplicates, decreasing order, nonfinite or out-of-window schedules rejected',()=>{
  reject(c=>c.registration.rootPlan[1].id='r0',/ROOT_PLAN/);
  reject(c=>c.registration.rootPlan.reverse(),/ROOT_PLAN/);
  reject(c=>c.registration.rootPlan[0].scheduledMs=NaN,/ROOT_PLAN/);
  reject(c=>c.registration.rootPlan[199].scheduledMs=20000,/ROOT_PLAN/);
});
test('each admitted job requires exactly one complete identically bound span',()=>{
  reject(c=>c.spans.rows.pop(),/COMPLETE_COUNTS/);
  reject(c=>c.spans.rows[1]={...c.spans.rows[0]},/SPAN_LINEAGE/);
  reject(c=>c.spans.rows.reverse(),/SPAN_LINEAGE/);
  reject(c=>c.spans.rows[0].jobId='wrong',/SPAN_LINEAGE/);
  reject(c=>c.spans.rows[0].rootId='wrong',/SPAN_LINEAGE/);
  reject(c=>c.spans.rows[0].enqueuedMs=3,/SPAN_LINEAGE/);
});
test('admission lineage cannot reference duplicate jobs, unknown roots/resources or slots',()=>{
  reject(c=>c.admissions.rows[1].jobId=c.admissions.rows[0].jobId,/ADMISSION/);
  reject(c=>c.admissions.rows[0].rootId='unknown',/ADMISSION/);
  reject(c=>c.admissions.rows[0].resourceId='unknown',/ADMISSION/);
  reject(c=>c.admissions.rows[0].slotId='unknown',/ADMISSION/);
  reject(c=>c.admissions.rows[0].enqueuedMs=2,/ADMISSION/);
});
test('missing, inverted, nonfinite or unbounded resource spans fail closed',()=>{
  reject(c=>delete c.spans.rows[0].processingEndMs,/SCHEMA/);
  reject(c=>c.spans.rows[0].processingEndMs=5,/SPAN_INTERVAL/);
  reject(c=>c.spans.rows[0].slotReleasedMs=Infinity,/SPAN_INTERVAL/);
  reject(c=>c.spans.rows[0].slotReleasedMs=60006,/SPAN_INTERVAL/);
});
test('foreground span cannot extend outside complete server envelope',()=>{
  reject(c=>c.spans.rows[0].slotReleasedMs=24,/FOREGROUND_CONTAINMENT/);
});
test('background ACK jobs may outlive foreground without being subtracted from residual',()=>{
  const c=corpus();c.registration.resources[0].role='background';
  c.spans.rows[0].slotReleasedMs=80;
  const out=run(c);assert.equal(out.resourceSpans[0].occupiedMs,75);
  assert.equal(out.residualCandidates[0].residualMs,7);
});
test('same-slot background overlaps rejected; independent slots do not overlap',()=>{
  const c=corpus();c.registration.resources[0].role='background';c.spans.rows[0].slotReleasedMs=110;
  assert.throws(()=>run(c),/SLOT_OVERLAP/);
  c.registration.resources[0].slots.push('s1');c.admissions.rows[1].slotId='s1';c.spans.rows[1].slotId='s1';
  assert.equal(run(c).declaredLineageValid,true);
});
test('timeout work remains recorded but residual channel refuses favorable survivors',()=>{
  const c=corpus();const r=c.roots.rows[199],s=c.spans.rows[199],t=r.scheduledMs;
  Object.assign(r,{status:'timeout',statusCode:null,terminalMs:t+100,serverEndMs:t+140});
  Object.assign(s,{processingEndMs:t+110,completionReceivedMs:t+112,slotReleasedMs:t+114});
  const out=run(c);assert.equal(out.residualEligible,false);assert.equal(out.resourceSpans.length,200);
  assert.equal(out.resourceSpans[199].slotReleasedMs,t+114);assert.equal(out.counts.timeouts,1);
  assert.deepEqual(out.residualCandidates,[]);assert(out.reasons.includes('NON_SUCCESS:r199:timeout'));
});
test('dropping timed-out work span is rejected even with all client records retained',()=>{
  const c=corpus();Object.assign(c.roots.rows[199],{status:'timeout',statusCode:null,terminalMs:20000});
  c.spans.rows.pop();assert.throws(()=>run(c),/COMPLETE_COUNTS/);
});
test('observed errors and not-sent roots remain visible and ineligible, never silently filtered',()=>{
  const c=corpus();Object.assign(c.roots.rows[199],{status:'error',statusCode:500});
  let out=run(c);assert.equal(out.residualEligible,false);assert.equal(out.counts.errors,1);assert.equal(out.resourceSpans.length,200);
  Object.assign(c.roots.rows[199],{status:'not_sent',statusCode:null,sentMs:null,serverBeginMs:null,serverEndMs:null,terminalMs:20000});
  c.admissions.rows.pop();c.spans.rows.pop();out=run(c);assert.equal(out.counts.offered,200);assert.equal(out.counts.notSent,1);assert.equal(out.residualEligible,false);
});
test('warmup excluded only by registered scheduled-time window; all spans retained',()=>{
  const c=corpus(201);c.registration.windowStartMs=100;
  const out=run(c);assert.equal(out.residualCandidates.length,200);assert.equal(out.residualCandidates[0].rootId,'r1');assert.equal(out.resourceSpans.length,201);
});
test('insufficient successful residuals and wholly-zero channels refuse eligibility',()=>{
  assert.equal(run(corpus(199)).residualEligible,false);
  const c=corpus();for(const r of c.roots.rows){r.sentMs=r.scheduledMs;r.serverBeginMs=r.scheduledMs;r.terminalMs=r.serverEndMs;}
  const out=run(c);assert.equal(out.residualEligible,false);assert(out.reasons.includes('UNRESOLVED_ZERO_CHANNEL'));
});
test('invalid server chronology and negative residual are rejected without flooring',()=>{
  reject(c=>c.roots.rows[0].serverEndMs=28,/OBSERVED_RESPONSE/);
  reject(c=>c.roots.rows[0].serverBeginMs=0,/SERVER_INTERVAL/);
  reject(c=>c.roots.rows[0].serverEndMs=2,/SERVER_INTERVAL/);
});
test('late success, changed timeout instant, sent-after-deadline and false HTTP success rejected',()=>{
  reject(c=>c.roots.rows[0].terminalMs=100,/OBSERVED_RESPONSE/);
  reject(c=>Object.assign(c.roots.rows[0],{status:'timeout',statusCode:null,terminalMs:99}),/TIMEOUT/);
  reject(c=>c.roots.rows[0].sentMs=100,/SERVER_INTERVAL/);
  reject(c=>c.roots.rows[0].statusCode=500,/OBSERVED_RESPONSE/);
});
test('undeclared residual/IPC adjustments and demand claims cannot add overhead twice',()=>{
  reject(c=>c.roots.rows[0].additionalIpcMs=6,/SCHEMA/);
  reject(c=>c.spans.rows[0].claimedDemandMs=18,/SCHEMA/);
  const out=run(corpus());assert.equal(out.residualCandidates[0].residualMs+out.residualCandidates[0].serverMs,27);
});
test('PostgreSQL or unknown resource types cannot use this worker validator as a fit',()=>{
  reject(c=>c.registration.resources[0].kind='postgres',/RESOURCE/);
});
test('JSON/schema/hash/budgets and exposure-registry malformed inputs fail closed',()=>{
  const {bytes,trust}=packed();const bad='{';bytes.roots=bad;trust.expectedSha256.roots=sha(bad);
  assert.throws(()=>validateM4FittingEvidence(bytes,trust),/JSON/);
  reject(c=>c.registration.resources[0].slots.push('s0'),/RESOURCE/);
  reject(c=>c.registration.deadlineMs=0,/WINDOW/);
  reject(c=>c.registration.rootPlan=[],/PLAN/);
  const x=packed();x.trust.forbiddenSeeds=[NaN];assert.throws(()=>validateM4FittingEvidence(x.bytes,x.trust),/EXPOSURE_REGISTRY/);
  const y=packed();y.bytes.roots=' '.repeat(4*1024*1024+1);assert.throws(()=>validateM4FittingEvidence(y.bytes,y.trust),/BYTE_BUDGET/);
});
test('output is deterministic, preserves source order and cannot mutate input bytes',()=>{
  const {bytes,trust}=packed(),before=JSON.stringify({bytes,trust});Object.freeze(bytes);
  assert.deepEqual(validateM4FittingEvidence(bytes,trust),validateM4FittingEvidence(bytes,trust));
  assert.equal(JSON.stringify({bytes,trust}),before);
  assert.deepEqual(validateM4FittingEvidence(bytes,trust).resourceSpans.map(s=>s.jobId),corpus().admissions.rows.map(a=>a.jobId));
});
