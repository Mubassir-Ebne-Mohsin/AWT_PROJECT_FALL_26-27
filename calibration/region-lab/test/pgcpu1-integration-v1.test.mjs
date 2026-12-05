import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGCPU1_PROPOSAL_SHA256,PGCPU1_CHECKSUM,PGCPU1_SETTINGS,pgCpu1Hash} from '../lib/pgcpu1-spec-v1.mjs';
import {PgCpu1SyntheticAllocator} from '../lib/pgcpu1-allocator-v1.mjs';
import {pgCpu1ClockBounds,pgCpu1WorkerToParentInterval} from '../lib/pgcpu1-clock-v1.mjs';
import {verifyPgCpu1SyntheticBundle,assertPgCpu1PhysicalStartAllowed} from '../lib/pgcpu1-provenance-v1.mjs';
import {pgCpu1Correlation,analyzePgCpu1SyntheticQualification} from '../lib/pgcpu1-qualification-v1.mjs';
const proposalBytes=fs.readFileSync(new URL('../m4-postgres-cpu1-method.proposed.json',import.meta.url));
const proposal=JSON.parse(proposalBytes);
const result=()=>({rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]});
function proof(){return {origin:'synthetic-engineering',parentDomain:'parent',workerDomain:'worker',assumption:'constant-offset-equal-rate',
  samples:Array.from({length:37},(_,i)=>{const t=-100+i*2000;return {parentSendMs:t,workerReceiveMs:t+.05,workerSendMs:t+.1,parentReceiveMs:t+.15};})};}
function makeCell(config,{count=420,demand=1,timeout=false}={}){
  let t=0;const plan=Array.from({length:count},(_,i)=>({id:`r${i}`,scheduledMs:10000+i*100}));
  const state=new PgCpu1SyntheticAllocator({mode:'synthetic-engineering',runId:`qual-integration-${config.cellId}`,clockDomain:'worker',plan,now:()=>t});
  for(const r of plan){t=r.scheduledMs;const c=state.offer(r.id).commands[0];t+=timeout?1100:demand;state.complete({...c,result:result()});state.observeClient(r.id);}
  t=Math.max(t,70000);state.advance();state.stopAccepting();
  return {origin:'synthetic-engineering',runId:'qual-integration',...config,state:state.snapshot(),
    setup:[0,1].map(i=>({id:`c${i}`,settings:{...PGCPU1_SETTINGS},oracleResult:result()})),clockProof:proof(),
    hostSamples:Array.from({length:72},(_,i)=>({parentMs:i*1000-100,availableMiB:4096,logicalCpus:12,acPower:'Online'})),
    cleanup:{workerStopped:true,clusterStopped:true,listenerAbsent:true,unresolvedContainers:0,unresolvedJobs:0,elapsedMs:10}};
}
const baseCells=proposal.qualification.cells.map(c=>makeCell(c));
function pack(cells=structuredClone(baseCells)){
  const registration={format:'pgcpu1-synthetic-registration-v1',origin:'synthetic-engineering',phase:'qualification',runId:'qual-integration',
    proposalSha256:PGCPU1_PROPOSAL_SHA256,sourceInventorySha256:'c'.repeat(64),
    cells:cells.map(c=>({cellId:c.cellId,seed:c.seed,rps:c.rps,clockDomain:'worker',parentClockDomain:'parent',plan:c.state.plan}))};
  const registrationBytes=JSON.stringify(registration),artifacts=Object.fromEntries(cells.map(c=>[`cells/${c.cellId}.json`,JSON.stringify(c)]));
  const manifest={format:'pgcpu1-synthetic-manifest-v1',origin:'synthetic-engineering',phase:'qualification',runId:'qual-integration',
    proposalSha256:PGCPU1_PROPOSAL_SHA256,sourceInventorySha256:'c'.repeat(64),registrationSha256:pgCpu1Hash(registrationBytes),
    files:Object.entries(artifacts).map(([name,b])=>({name,sha256:pgCpu1Hash(b),bytes:Buffer.byteLength(b)}))};
  const manifestBytes=JSON.stringify(manifest);
  return {bundle:{proposalBytes,registrationBytes,manifestBytes,artifacts},trust:{runId:'qual-integration',sourceInventorySha256:'c'.repeat(64),
    registrationSha256:pgCpu1Hash(registrationBytes),manifestSha256:pgCpu1Hash(manifestBytes),excludedRunIds:['old-exposed'],excludedSeeds:[101,202,303],excludedArtifactHashes:[]}};
}
const analyze=cells=>{const {bundle,trust}=pack(cells);return analyzePgCpu1SyntheticQualification(bundle,trust);};
test('clock bounds are intervals and never assert a verified physical clock',()=>{
  const b=pgCpu1ClockBounds(proof(),0,70000);assert(b.offsetLowerMs<0&&b.offsetUpperMs>0);assert(b.uncertaintyWidthMs<.11);
  assert.equal(b.physicalClockVerified,false);const t=pgCpu1WorkerToParentInterval(20,b);assert(t.lowerMs<20&&t.upperMs>20);assert.throws(()=>pgCpu1WorkerToParentInterval(70001,b),/TRANSLATION/);
});
test('bad probe order, missing coverage, gaps and inconsistent offsets rejected',()=>{
  for(const edit of [p=>p.samples[0].parentReceiveMs=p.samples[0].parentSendMs-1,p=>p.samples[1].workerReceiveMs=NaN,
    p=>p.samples.shift(),p=>p.samples.splice(1,1),p=>p.samples[1].workerReceiveMs+=20]){
    const p=proof();edit(p);assert.throws(()=>pgCpu1ClockBounds(p,0,70000),/PGCPU1_CLOCK_/);
  }
});
test('provenance binds every registered cell, exact byte digest, length and root plan',()=>{
  const {bundle,trust}=pack();assert.equal(verifyPgCpu1SyntheticBundle(bundle,trust).cells.length,9);
  const first=Object.keys(bundle.artifacts)[0];bundle.artifacts[first]+=' ';assert.throws(()=>verifyPgCpu1SyntheticBundle(bundle,trust),/FILE_LENGTH/);
});
test('registration/manifest changes and exposed identities/hashes fail closed',()=>{
  for(const kind of ['registration','manifest','run','seed','hash','sources']){
    const {bundle,trust}=pack();if(kind==='registration')bundle.registrationBytes+=' ';if(kind==='manifest')bundle.manifestBytes+=' ';
    if(kind==='run')trust.excludedRunIds.push('qual-integration');if(kind==='seed')trust.excludedSeeds.push(82009);
    if(kind==='hash')trust.excludedArtifactHashes.push(trust.manifestSha256);if(kind==='sources')trust.sourceInventorySha256='d'.repeat(64);
    assert.throws(()=>verifyPgCpu1SyntheticBundle(bundle,trust),/PGCPU1_PROVENANCE_/);
  }
});
test('missing cells, unknown artifact paths, swapped cell context and plan mismatches rejected',()=>{
  const {bundle,trust}=pack();delete bundle.artifacts[Object.keys(bundle.artifacts)[0]];assert.throws(()=>verifyPgCpu1SyntheticBundle(bundle,trust),/MANIFEST_COUNT/);
  const cells=structuredClone(baseCells);cells[0].state.plan[0].scheduledMs+=1;
  const x=pack();const y=pack(cells);x.bundle.artifacts=y.bundle.artifacts;const m=JSON.parse(y.bundle.manifestBytes);m.registrationSha256=x.trust.registrationSha256;x.bundle.manifestBytes=JSON.stringify(m);x.trust.manifestSha256=pgCpu1Hash(x.bundle.manifestBytes);
  assert.throws(()=>verifyPgCpu1SyntheticBundle(x.bundle,x.trust),/CELL_PLAN/);
  const z=pack();z.bundle.artifacts['../outside']=z.bundle.artifacts[Object.keys(z.bundle.artifacts)[0]];assert.throws(()=>verifyPgCpu1SyntheticBundle(z.bundle,z.trust),/MANIFEST_COUNT/);
});
test('all nine synthetic cells yield108 mandatory contrasts and54 dependence checks',()=>{
  const r=analyze();assert.equal(r.classification,'candidate_for_fresh_fitting_only');assert.equal(r.contrasts.length,108);
  assert.equal(r.summaries.reduce((n,c)=>n+c.correlations.length,0),54);assert.equal(r.flags.length,0);
  assert.equal(r.acceptance,false);assert.equal(r.canFit,false);assert.equal(r.physicalExecutionAuthorized,false);assert.equal(r.stage8Complete,false);
});
test('load variation fails all applicable metrics without averaging cases away',()=>{
  const cells=structuredClone(baseCells);cells[2]=makeCell(proposal.qualification.cells[2],{demand:5});
  const r=analyze(cells);assert.equal(r.classification,'candidate_unsupported');assert(r.flags.some(f=>f.kind==='stability'&&f.rps===256));
  assert(r.contrasts.some(c=>c.metric==='leaseLower'&&!c.pass));assert(r.contrasts.some(c=>c.metric==='leaseUpper'&&!c.pass));
});
test('inconclusive precedence retains numerical failures in other valid cells',()=>{
  const cells=structuredClone(baseCells);cells[2]=makeCell(proposal.qualification.cells[2],{demand:5});cells[8].cleanup.listenerAbsent=false;
  const r=analyze(cells);assert.equal(r.classification,'inconclusive');assert(r.flags.some(f=>f.kind==='stability'));
});
test('insufficient per-client/global/paired support stays inconclusive',()=>{
  const cells=structuredClone(baseCells);cells[0]=makeCell(proposal.qualification.cells[0],{count:399});
  const r=analyze(cells);assert.equal(r.classification,'inconclusive');assert(r.issues.some(i=>i.reason.startsWith('SAMPLE_MINIMUM')));
});
test('host RAM/CPU/AC/monitoring coverage and gaps cannot be bypassed',()=>{
  for(const edit of [c=>c.hostSamples[0].availableMiB=2047,c=>c.hostSamples[5].availableMiB=1535,c=>c.hostSamples[5].logicalCpus=3,
    c=>c.hostSamples[5].acPower='Offline',c=>c.hostSamples.splice(2,3),c=>c.hostSamples.pop()]){
    const cells=structuredClone(baseCells);edit(cells[0]);assert.equal(analyze(cells).classification,'inconclusive');
  }
});
test('cleanup, setup and clock-domain failures remain inconclusive',()=>{
  for(const edit of [c=>c.cleanup.elapsedMs=5001,c=>c.cleanup.unresolvedContainers=1,c=>c.setup[0].settings.jit='on',
    c=>c.clockProof.workerDomain='foreign',c=>c.clockProof.samples.splice(1,3)]){
    const cells=structuredClone(baseCells);edit(cells[0]);assert.equal(analyze(cells).classification,'inconclusive');
  }
});
test('Pearson handles unavailable, constant and strongly dependent sequences',()=>{
  assert.equal(pgCpu1Correlation([1],[1],2).status,'unavailable');assert.equal(pgCpu1Correlation([1,1],[2,2],2).status,'constant');
  assert.equal(pgCpu1Correlation([1,2,3],[2,4,6],2).r,1);assert.equal(pgCpu1Correlation([1,2,3],[6,4,2],2).r,-1);
  assert.throws(()=>pgCpu1Correlation([NaN],[1],2),/CORRELATION_INPUT/);
});
test('chronological trends and cross-client dependence trigger refusal',()=>{
  const config=proposal.qualification.cells[0];let t=0;const plan=Array.from({length:420},(_,i)=>({id:`r${i}`,scheduledMs:10000+i*100}));
  const state=new PgCpu1SyntheticAllocator({mode:'synthetic-engineering',runId:`qual-integration-${config.cellId}`,clockDomain:'worker',plan,now:()=>t});
  for(let i=0;i<plan.length;i++){const p=plan[i];t=p.scheduledMs;const c=state.offer(p.id).commands[0];t+=1+i/1000;state.complete({...c,result:result()});state.observeClient(p.id);}t=70000;state.advance();state.stopAccepting();
  const cells=structuredClone(baseCells);cells[0].state=state.snapshot();const r=analyze(cells);assert.equal(r.classification,'candidate_unsupported');
  assert(r.flags.some(f=>f.kind==='dependence'&&f.sequence==='c0/c1-index'));assert(r.flags.some(f=>f.kind==='dependence'&&f.sequence==='pooled'));
});
test('physical start is unavailable and synthetic results never promote fitting',()=>{
  assert.throws(()=>assertPgCpu1PhysicalStartAllowed({approved:true}),/PHYSICAL_BINDING_UNAVAILABLE/);
  const r=analyze();assert.equal(r.canFit,false);assert.equal(r.productionCalibrated,false);assert.equal(r.origin,'synthetic-engineering');
});

test('host monitoring must cover the complete translated worker interval, not just nominal parent end',()=>{const cells=structuredClone(baseCells);for(const s of cells[0].clockProof.samples){s.workerReceiveMs-=1000;s.workerSendMs-=1000;}assert.equal(analyze(cells).classification,'inconclusive');});

test('wide or inconsistent clock-offset brackets never collapse to an assumed point',()=>{const a=proof();for(const s of a.samples)s.parentReceiveMs=s.parentSendMs+5;assert.throws(()=>pgCpu1ClockBounds(a,0,70000),/OFFSET_INTERSECTION/);const b=proof();b.samples[3].workerReceiveMs+=20;b.samples[3].workerSendMs+=20;assert.throws(()=>pgCpu1ClockBounds(b,0,70000),/OFFSET_INTERSECTION/);});
test('400 resource rows can still lack the200 lagged cross-client pairs required by the method',()=>{const cells=structuredClone(baseCells);cells[0]=makeCell(proposal.qualification.cells[0],{count:400});const r=analyze(cells);assert.equal(r.classification,'inconclusive');assert(r.issues.some(i=>i.reason.startsWith('DEPENDENCE_UNAVAILABLE:c0/c1-index')));});
test('self-consistently rehashed held-out registration/manifest cannot masquerade as qualification',()=>{const {bundle,trust}=pack();const r=JSON.parse(bundle.registrationBytes),m=JSON.parse(bundle.manifestBytes);r.phase='heldout';m.phase='heldout';bundle.registrationBytes=JSON.stringify(r);trust.registrationSha256=pgCpu1Hash(bundle.registrationBytes);m.registrationSha256=trust.registrationSha256;bundle.manifestBytes=JSON.stringify(m);trust.manifestSha256=pgCpu1Hash(bundle.manifestBytes);assert.throws(()=>verifyPgCpu1SyntheticBundle(bundle,trust),/CONTEXT/);});

test('completed resource work from a timed-out client remains in qualification statistics',()=>{const cells=structuredClone(baseCells),r=cells[0].state.roots[0];r.status='timeout';r.terminalMs=r.deadlineAtMs;const out=analyze(cells);assert.equal(out.classification,'candidate_for_fresh_fitting_only');assert.equal(out.summaries[0].completeMeasuredSpans,420);assert.equal(out.summaries[0].statistics.pooled.queryElapsed.count,420);});
