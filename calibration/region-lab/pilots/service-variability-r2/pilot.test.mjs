import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RULES, VERSION, hash, validatePlan, validateFit, percentile } from './contract.mjs';
import { CELL_ORDER, SEED_TABLE, PREDICTION_SEEDS, makePlan, verifyGeneratedPlan, targetDuration, heldoutDurationMs } from './plan.mjs';
import { createReference, replaySynthetic } from './reference.mjs';
import { collectSynthetic, syntheticMonitoring, decodeRows, verifyCollection } from './collector.mjs';
import { fitService, compareMetrics, evaluateCampaign } from './analysis.mjs';
import { buildScenario, predict } from './adapter.mjs';
import { createBinding, verifyBaseline } from './binding.mjs';

const copy = v => structuredClone(v);
const reseal = (value, key) => { const v=copy(value); delete v[key]; return { ...v, [key]: hash(v) }; };
const collection = plan => collectSynthetic(plan, replaySynthetic(plan), syntheticMonitoring(plan));
const fitPlans = Object.fromEntries(['C','V'].map(f=>[f,makePlan(`fit/${f}`)]));
const captures = Object.fromEntries(['C','V'].map(f=>[f,collection(fitPlans[f])]));
const fits = Object.fromEntries(['C','V'].map(f=>[f,fitService(fitPlans[f], captures[f])]));
function mini(arrivals) {
  const { planHash, ...body } = copy(fitPlans.V); void planHash;
  const roots=arrivals.map((r,id)=>({id,scheduledMs:r[0],targetMs:r[1],stubTargetMs:r[2]??5}));
  return validatePlan({ ...body, arrivals: roots, planHash: hash({...body,arrivals:roots}) });
}
const metrics = () => ({ offered: 2000, successes: 2000, failures: 0, unresolved: 0, throughputRps: 40, errorRate: 0, p50Ms: 20, p95Ms: 100 });
function campaign() {
  return CELL_ORDER.slice(2).map(cellId=>({cellId,provenance:'SYNTHETIC_OFFLINE',seeds:[...PREDICTION_SEEDS],measured:metrics(),M:PREDICTION_SEEDS.map(()=>({...metrics(),p95Ms:cellId.includes('/V/')?130:100})),D:PREDICTION_SEEDS.map(()=>({...metrics(),p95Ms:cellId.includes('/V/')?105:100}))}));
}

test('all 20 cells and independent seed identities are fixed and disjoint',()=>{
  assert.equal(CELL_ORDER.length,20);assert.equal(new Set(Object.values(SEED_TABLE)).size,20);
  assert.deepEqual(PREDICTION_SEEDS,[314159,271828,161803]);
  assert.equal(makePlan('fit/C').planHash,fitPlans.C.planHash);
  assert.throws(()=>makePlan('heldout/V/0.50/4',fits.V),/UNREGISTERED/);
});
test('generated stream verification rejects rehashed arrival or seed edits',()=>{
  assert.equal(verifyGeneratedPlan(fitPlans.V).planHash,fitPlans.V.planHash);
  const changed=copy(fitPlans.V);changed.arrivals[0].scheduledMs+=.01;
  assert.throws(()=>verifyGeneratedPlan(reseal(changed,'planHash')),/STREAM/);
  const seed=copy(fitPlans.C);seed.streamSeed++;
  assert.throws(()=>verifyGeneratedPlan(reseal(seed,'planHash')),/STREAM/);
});
test('target duration populations are bounded, variable, stable and not production RNG imports',()=>{
  const values=Array.from({length:1000},(_,id)=>targetDuration('V',17,id));
  assert(values.every(x=>x>=1&&x<=200));assert(new Set(values).size>900);
  assert.equal(targetDuration('C',17,1),20);assert.equal(values[7],targetDuration('V',17,7));
  assert.throws(()=>targetDuration('unknown',0,0),/FAMILY/);
  for(const name of ['reference.mjs','plan.mjs'])assert(!fs.readFileSync(new URL(name,import.meta.url),'utf8').includes('@/modules/'));
});
test('schemas reject unknown fields, nonfinite numbers and tampered hashes',()=>{
  assert.throws(()=>validatePlan({...fitPlans.C,apiKey:'not-a-secret'}));
  assert.throws(()=>validatePlan({...fitPlans.C,rateRps:Infinity}));
  assert.throws(()=>validatePlan({...fitPlans.C,planHash:'0'.repeat(64)}),/PLAN_HASH/);
});
test('raw rows decode with strict fields, byte and population budgets',()=>{
  const row=captures.C.rows[0];assert.deepEqual(decodeRows([JSON.stringify(row)]),[row]);
  assert.throws(()=>decodeRows([JSON.stringify({...row,ownerId:'forbidden'})]));
  assert.throws(()=>decodeRows(['x'.repeat(RULES.maxRowBytes+1)]),/ROW_BYTES/);
  function* huge(){for(let i=0;i<=RULES.maxRoots;i++)yield JSON.stringify(row);}
  assert.throws(()=>decodeRows(huge()),/RAW_BUDGET/);
});
test('nearest-rank quantiles use actual observations and preserve all errors',()=>{
  assert.equal(percentile([100,1,2,3],.5),2);assert.equal(percentile([100,1,2,3],.95),100);
  assert.throws(()=>percentile([], .95),/QUANTILE/);
  assert.equal(captures.C.metrics.offered,captures.C.metrics.successes+captures.C.metrics.failures+captures.C.metrics.unresolved);
});
test('independent reference matches hand-computed FIFO occupancy',()=>{
  const p=mini([[0,20],[1,30],[100,10]]), r=replaySynthetic(p);
  assert.deepEqual(r.rows.map(x=>[x.serviceStartMs,x.serviceEndMs,x.stubStartMs,x.stubEndMs,x.appReleaseMs,x.terminalMs]),[[0,20,20,25,25,25],[25,55,55,60,60,60],[100,110,110,115,115,115]]);
  assert.equal(r.remainingBusy,false);assert.equal(r.remainingQueued,0);
  assert.equal(r.physicalExecuted,false);
});
test('timeout retains processing slot, removes queued work, and never duplicates terminals',()=>{
  const p=mini([...Array.from({length:13},(_,i)=>[i/10,200]),[2100,20]]), r=replaySynthetic(p);
  const timed=r.rows.find(x=>x.outcome==='DEADLINE'&&x.serviceStartMs!==null);
  assert(timed);assert(timed.serviceEndMs>timed.terminalMs);
  assert(r.rows.some(x=>x.outcome==='DEADLINE'&&x.serviceStartMs===null));
  assert(r.rows.at(-1).serviceStartMs>=timed.serviceEndMs);
  assert.equal(r.remainingBusy,false);
});
test('finite queue rejects new roots without allocating a service slot',()=>{
  const p=mini(Array.from({length:105},(_,i)=>[i/100,200])), r=replaySynthetic(p);
  const rejected=r.rows.filter(x=>x.outcome==='QUEUE_FULL');
  assert.equal(rejected.length,4);assert(rejected.every(x=>x.serviceStartMs===null));
});
test('deadline wins same-time service completion at occupied-slot boundary',()=>{
  // Nine 205ms holds then 160+5ms end exactly at the last root's 2010ms deadline.
  const p=mini([...Array.from({length:9},(_,i)=>[i*.001,200]),[10,160]]),r=replaySynthetic(p);
  assert.equal(r.rows.at(-1).terminalMs,2010);assert.equal(r.rows.at(-1).stubEndMs,2010);assert.equal(r.rows.at(-1).outcome,'DEADLINE');
  assert(r.rows.every(x=>x.outcome!=='SUCCESS'||x.terminalMs<x.scheduledMs+2000));
});
test('injected early wakeup rearms instead of dispatching early',()=>{
  let now=0;const queue=[];const p=mini([[100,20]]);
  const ref=createReference(p,{now:()=>now,schedule:(at,priority,fn)=>queue.push({at,priority,fn})});
  now=99;queue[0].fn();assert.equal(queue.length,2);
  now=100;queue[1].fn();assert(queue.some(x=>x.at===120));
  assert.throws(()=>ref.stop(),/EARLY_CAPTURE_STOP/);
});
test('injected backward clock is rejected',()=>{
  let now=100;const queue=[];createReference(mini([[100,20]]),{now:()=>now,schedule:(at,priority,fn)=>queue.push({at,priority,fn})});
  queue[0].fn();now=99;assert.throws(()=>queue.find(x=>x.at===120).fn(),/CLOCK_REGRESSION/);
});
test('late generator trips unchanged lateness gates while retaining every root',()=>{
  const capture=collectSynthetic(fitPlans.C,replaySynthetic(fitPlans.C,{dispatchLagMs:6}),syntheticMonitoring(fitPlans.C));
  assert(capture.failures.includes('GENERATOR_LAG'));assert.equal(capture.rows.length,fitPlans.C.arrivals.length);
  assert.throws(()=>fitService(fitPlans.C,capture),/INVALID_FIT/);
});
test('missing, duplicate, early and overlapping roots are rejected',()=>{
  const p=fitPlans.C,r=replaySynthetic(p),m=syntheticMonitoring(p);
  assert.throws(()=>collectSynthetic(p,{...r,rows:r.rows.slice(1)},m),/ROOT_COUNT/);
  const duplicate=copy(r);duplicate.rows[1]=duplicate.rows[0];assert.throws(()=>collectSynthetic(p,duplicate,m),/ROOT_IDENTITY/);
  const early=copy(r);early.rows[0].dispatchMs=-1;assert.throws(()=>collectSynthetic(p,early,m));
  const overlap=copy(r);overlap.rows[1].serviceStartMs=overlap.rows[0].serviceStartMs;assert.throws(()=>collectSynthetic(p,overlap,m),/SERVICE_START|OVERLAP/);
});
test('resource pressure and monitoring gaps fail without lowering floors',()=>{
  const p=fitPlans.C,r=replaySynthetic(p),m=syntheticMonitoring(p);
  const gap=m.filter(x=>x.atMs<1000||x.atMs>3000);assert(collectSynthetic(p,r,gap).failures.includes('MONITOR_COVERAGE'));
  const low=copy(m);low[2].availableMiB=1535;assert(collectSynthetic(p,r,low).failures.includes('RESOURCE_GATE'));
  const pre=copy(m);pre[0].availableMiB=2047;assert(collectSynthetic(p,r,pre).failures.includes('RESOURCE_GATE'));
});
test('synthetic captures can never assert physical provenance',()=>{
  assert.equal(captures.C.acceptance,false);assert.equal(captures.C.physicalProvenanceVerified,false);
  assert.throws(()=>collectSynthetic(fitPlans.C,{...replaySynthetic(fitPlans.C),captureMode:'REAL_HOST'},syntheticMonitoring(fitPlans.C)),/NO_PHYSICAL/);
  const forged=copy(captures.C);forged.metrics.p95Ms=1;assert.throws(()=>verifyCollection(fitPlans.C,forged),/CAPTURE_HASH/);
  assert.throws(()=>verifyCollection(fitPlans.C,reseal(forged,'captureHash')),/REPLAY/);
});
test('fits use exclusive service occupancy, not queued end-to-end time',()=>{
  assert(Math.abs(fits.C.meanMs-20)<1e-9);assert(fits.C.cv<1e-9);assert(fits.V.cv>=.25);
  assert(Math.abs(fits.C.stubMeanMs-5)<1e-9);assert(Math.abs(fits.C.totalMeanMs-25)<1e-9);
  assert(Math.abs(fits.C.observedHoldMeanMs-25)<1e-9);
  assert.equal(validateFit(fits.V).fitHash,fits.V.fitHash);
  const wrong={...fits.C,meanMs:200};assert.throws(()=>validateFit(wrong));
});
test('held-out input, rehashed fit tampering and insufficient samples cannot fit',()=>{
  const p=makePlan('heldout/C/0.50/1',fits.C);
  assert.throws(()=>fitService(p,collection(p)),/HELDOUT_FIT/);
  const wrong=copy(fits.C);wrong.meanMs=21;assert.throws(()=>makePlan('heldout/C/0.50/1',wrong),/FIT_HASH/);
  const short=mini([[21000,20],[22000,20]]);assert.throws(()=>fitService(short,collection(short)),/FIT_SAMPLE_FLOOR/);
});
test('scenario keeps graph/profile identity and mean-only/distribution distinction explicit',()=>{
  const c=makePlan('heldout/C/0.20/1',fits.C);
  assert.deepEqual(buildScenario(c,fits.C,'M',PREDICTION_SEEDS[0]),buildScenario(c,fits.C,'D',PREDICTION_SEEDS[0]));
  const p=makePlan('heldout/V/0.80/1',fits.V),m=buildScenario(p,fits.V,'M',PREDICTION_SEEDS[0]),d=buildScenario(p,fits.V,'D',PREDICTION_SEEDS[0]);
  assert.equal(m.profiles[0].properties.serviceTime.kind,'constant');assert.equal(d.profiles[0].properties.serviceTime.kind,'lognormal');
  assert.equal(m.profiles[0].properties.serviceTime.valueMs,d.profiles[0].properties.serviceTime.meanMs);
  assert.equal(d.profiles[0].origin,'custom');assert.equal(d.graph.nodes.length,3);
  assert.throws(()=>buildScenario(p,fits.C,'D',PREDICTION_SEEDS[0]),/PROVENANCE/);
  assert.throws(()=>buildScenario(p,fits.V,'D',42),/SEED/);
});
test('absolute comparisons enforce tolerances, floors and zero-denominator handling',()=>{
  assert.equal(compareMetrics(metrics(),metrics()).status,'PASS');
  for(const [key,value,reason] of [['p95Ms',121,'P95'],['p50Ms',24,'P50'],['throughputRps',45,'THROUGHPUT']]){
    assert(compareMetrics(metrics(),{...metrics(),[key]:value}).reasons.includes(reason));
  }
  assert.equal(compareMetrics({...metrics(),successes:999,offered:999},metrics()).status,'INCONCLUSIVE');
  assert.equal(compareMetrics({...metrics(),throughputRps:0},metrics()).status,'INCONCLUSIVE');
  assert.throws(()=>compareMetrics(metrics(),{...metrics(),p95Ms:NaN}),/METRICS/);
});
test('campaign requires all cells and all seeds, preserves failures and blocks splicing',()=>{
  const rows=campaign(), report=evaluateCampaign(rows);
  assert.equal(report.status,'OFFLINE_RULES_SATISFIED');assert.equal(report.valueDecision,'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED');assert.equal(report.acceptance,false);
  assert(evaluateCampaign(rows.slice(1)).reasons.includes('MISSING_CELLS'));
  assert.throws(()=>evaluateCampaign([...rows.slice(1),rows[1]]),/DUPLICATE/);
  const bad=copy(rows);bad[9].D[0].p95Ms=150;assert(evaluateCampaign(bad).reasons.includes(`CELL:${bad[9].cellId}`));
  const seeds=copy(rows);seeds[0].seeds[0]=42;assert.throws(()=>evaluateCampaign(seeds),/SEEDS/);
  const live=copy(rows);live[0].provenance='REAL_HOST';assert.throws(()=>evaluateCampaign(live),/PHYSICAL_AUTHORITY/);
});
test('no-material-gap and insufficient improvement are distinct honest decisions',()=>{
  const noGap=campaign().map(r=>({...r,M:copy(r.D)}));assert.equal(evaluateCampaign(noGap).valueDecision,'NO_MATERIAL_GAP_DEMONSTRATED');
  const noGain=campaign().map(r=>({...r,M:r.M.map(x=>({...x,p95Ms:r.cellId.includes('/V/')?110:100})),D:r.D.map(x=>({...x,p95Ms:r.cellId.includes('/V/')?110:100}))}));
  assert(evaluateCampaign(noGain).reasons.includes('IMPROVEMENT_GATE'));
});
test('baseline source and historical anchors remain unchanged',()=>{
  const result=verifyBaseline();assert(result.verified);assert(result.files>=140);
});

const binding=createBinding();
test('minimal pilot graph passes the actual unchanged V2 adapter and preserves all controls',()=>{
  const p=makePlan('heldout/C/0.20/1',fits.C),scenario=buildScenario(p,fits.C,'D',PREDICTION_SEEDS[0]);
  const schema=binding.load('v2/scenario-v2.ts'),adapted=schema.adaptRegionalScenarioV2(scenario);
  assert.equal(adapted.input.nodes.find(n=>n.id==='app').properties.serviceSlotsPerReplica,1);
  assert(Math.abs(adapted.input.nodes.find(n=>n.id==='stub').properties.readServiceTime.valueMs-5)<1e-9);
  const zero=copy(scenario);zero.profiles[1].properties.readServiceTime.valueMs=0;
  assert.throws(()=>schema.adaptRegionalScenarioV2(zero),/Unsupported typed profile/);
  assert.deepEqual(adapted.input.circuitBreakers,[]);assert.deepEqual(adapted.input.retryBudgets,[]);assert.deepEqual(adapted.input.autoscaleControllers,[]);assert.equal(adapted.input.dnsFailover,null);
  const empirical=copy(scenario);empirical.profiles[0].properties.serviceTime={kind:'empirical',samplesMs:[1,2]};assert.throws(()=>schema.adaptRegionalScenarioV2(empirical));
  const invalid=copy(scenario);invalid.workload.importedArrivals=[];assert.throws(()=>schema.adaptRegionalScenarioV2(invalid));
});
test('actual unchanged V2 numerical predictions are deterministic and constant controls identical',()=>{
  const p=makePlan('heldout/C/0.20/1',fits.C),seed=PREDICTION_SEEDS[0];
  const a=predict(binding,p,fits.C,'M',seed),b=predict(binding,p,fits.C,'D',seed);
  assert.deepEqual(a.raw,b.raw);assert.equal(a.scenarioHash,b.scenarioHash);assert.equal(a.acceptance,false);
  assert(a.metrics.successes>=1000);assert(a.raw.diagnostics.processedEvents<=RULES.maxEngineEvents);
});
test('actual V2 lognormal projection and V1 dispatch remain independently usable',()=>{
  const p=makePlan('heldout/V/0.20/1',fits.V),seed=PREDICTION_SEEDS[0];
  const d=predict(binding,p,fits.V,'D',seed);assert.equal(d.raw.engineVersion,'region-lab-regions-v2');assert(d.metrics.p95Ms>0);
  const scenario=buildScenario(makePlan('heldout/C/0.20/1',fits.C),fits.C,'M',seed);
  delete scenario.extensions;scenario.schemaVersion=1;scenario.engineContract='region-lab-event-v1-draft';
  const v1=binding.load('regional-scenario.ts'),versioned=binding.load('v2/scenario-v2.ts');
  assert.deepEqual(v1.adaptRegionalScenario(scenario).input,versioned.adaptVersionedRegionalScenario(scenario).input);
  const engine=binding.load('regional-engine.ts'),input=v1.adaptRegionalScenario(scenario).input;
  assert.deepEqual(engine.simulateRegionalExperiment(input,'baseline'),engine.simulateRegionalExperiment(input,'baseline'));
});
test('adapter cannot bypass source binding or increase execution budgets',()=>{
  assert.throws(()=>binding.load('../../../../config/app.config.ts'),/UNPINNED/);
  const source=fs.readFileSync(new URL('./adapter.mjs',import.meta.url),'utf8');
  assert(!source.includes('maxWallTimeMs:'));assert(!source.includes('poolFaultHooks:'));
  assert.throws(()=>binding.load('v2/connection-pool.spec.ts'),/UNPINNED/);
});

test('held-out rates and duration include stub service exactly once without lowering sample floor',()=>{
  for(const family of ['C','V'])for(const rho of ['0.20','0.50','0.80']){
    const f=fits[family],p=makePlan(`heldout/${family}/${rho}/1`,f);
    assert.equal(p.rateRps,Number(rho)*1000/(f.meanMs+f.stubMeanMs));
    assert.equal(p.measurementMs,heldoutDurationMs(f));
    assert(p.rateRps*p.measurementMs/1000>=1500-1e-9);
    assert.equal(verifyGeneratedPlan(p,f).planHash,p.planHash);
  }
  assert.equal(RULES.minSuccesses,1000);assert.equal(RULES.generatorP99Ms,5);assert.equal(RULES.minAvailableDuringMiB,1536);
});
test('stub timing is separately fitted and cannot be folded into the app or altered after fitting',()=>{
  assert.notEqual(fits.C.samplesHash,fits.C.stubSamplesHash);
  const bad=copy(fits.C);bad.totalMeanMs+=5;assert.throws(()=>validateFit(reseal(bad,'fitHash')),/STUB_FIT_UNITS/);
  const hold=copy(fits.C);hold.observedHoldMeanMs+=2;assert.throws(()=>validateFit(reseal(hold,'fitHash')),/HOLD_OVERHEAD/);
  const zero=copy(fits.C);zero.stubMeanMs=0;assert.throws(()=>validateFit(reseal(zero,'fitHash')));
  const old=copy(fitPlans.C);old.version='RL-SV-P1-R1-OFFLINE-1';assert.throws(()=>validatePlan(reseal(old,'planHash')));
});
test('stub work retains its own slot after parent deadline while app can accept another root',()=>{
  const p=mini([...Array.from({length:9},(_,i)=>[i*.001,200]),[.009,155],[2001,1]]),r=replaySynthetic(p);
  const timed=r.rows[9],next=r.rows[10];
  assert.equal(timed.outcome,'DEADLINE');assert(timed.stubStartMs<timed.terminalMs&&timed.stubEndMs>timed.terminalMs);
  assert.equal(timed.appReleaseMs,timed.terminalMs);assert.equal(next.serviceStartMs,2001);
  assert.equal(next.serviceEndMs,2002);assert.equal(next.stubStartMs,2005);assert.equal(next.terminalMs,2010);
  assert.equal(r.remainingBusy,false);assert.equal(r.remainingQueued,0);
  assert.doesNotThrow(()=>collectSynthetic(p,r,syntheticMonitoring(p)));
});
test('collector rejects omitted, overlapping and early stub accounting',()=>{
  const p=fitPlans.C,r=replaySynthetic(p),m=syntheticMonitoring(p);
  const no=copy(r);delete no.rows[0].stubStartMs;assert.throws(()=>collectSynthetic(p,no,m));
  const early=copy(r);early.rows[0].stubStartMs=early.rows[0].serviceEndMs-1;assert.throws(()=>collectSynthetic(p,early,m),/STUB_START/);
  const end=copy(r);end.rows[0].stubEndMs=end.rows[0].stubStartMs+1;assert.throws(()=>collectSynthetic(p,end,m),/STUB_EARLY/);
  const hold=copy(r);hold.rows[0].appReleaseMs=hold.rows[0].serviceEndMs-1;assert.throws(()=>collectSynthetic(p,hold,m),/APP_RELEASE/);
});
test('actual kernel accounts for positive stub once in a hand-computed single-root case',()=>{
  const p=makePlan('heldout/C/0.20/1',fits.C),s=buildScenario(p,fits.C,'M',PREDICTION_SEEDS[0]);
  s.profiles[0].properties.serviceTime={kind:'constant',valueMs:20};s.profiles[1].properties.readServiceTime={kind:'constant',valueMs:5};
  s.workload.baselineRps=.1;s.workload.arrival='constant_rate';s.workload.warmupSeconds=0;s.workload.durationSeconds=10;s.workload.schedule=[{atSeconds:0,multiplier:1},{atSeconds:10,multiplier:1}];
  const input=binding.load('v2/scenario-v2.ts').adaptRegionalScenarioV2(s).input;
  const raw=binding.load('v2/regional-engine-v2.ts').simulateRegionalV2(input);
  assert.equal(raw.summary.offeredRequests,1);assert.equal(raw.summary.latency.p50Ms,25);assert.equal(raw.summary.latency.p95Ms,null);
  // The unchanged engine suppresses p95 below 1000 successes; retain that gate.
  s.workload.baselineRps=20;s.workload.durationSeconds=50;s.workload.schedule=[{atSeconds:0,multiplier:1},{atSeconds:50,multiplier:1}];
  const manyInput=binding.load('v2/scenario-v2.ts').adaptRegionalScenarioV2(s).input;
  const many=binding.load('v2/regional-engine-v2.ts').simulateRegionalV2(manyInput);
  assert.equal(many.summary.successfulRequests,1000);assert.equal(many.summary.latency.p50Ms,25);assert.equal(many.summary.latency.p95Ms,25);
  assert.throws(()=>binding.load('v2/regional-engine-v2.ts').simulateRegionalV2(input,{limits:{maxEvents:1}}),/budget|limit/i);
});

test('complete synthetic held-out matrix binds all 108 M/D predictions without physical acceptance',()=>{
  let predictions=0;
  for(const cellId of CELL_ORDER.slice(2)){
    const family=cellId.split('/')[1],fit=fits[family],plan=makePlan(cellId,fit);
    for(const seed of PREDICTION_SEEDS){
      const m=predict(binding,plan,fit,'M',seed),d=predict(binding,plan,fit,'D',seed);predictions+=2;
      for(const p of [m,d]){
        assert.equal(p.planHash,plan.planHash);assert.equal(p.fitHash,fit.fitHash);assert.equal(p.metrics.unresolved,0);
        assert(p.metrics.successes>=RULES.minSuccesses);assert(Number.isFinite(p.metrics.p95Ms));
        assert.equal(p.raw.diagnostics.remainingCalls,0);assert.equal(p.acceptance,false);
      }
      if(family==='C'){assert.deepEqual(m.raw,d.raw);assert.equal(m.inputHash,d.inputHash);}
      else{assert.equal(m.raw.summary.offeredRequests,d.raw.summary.offeredRequests);assert.notEqual(m.inputHash,d.inputHash);}
    }
  }
  assert.equal(predictions,108);
});

// Baseline-gated deliberate faults operate on disposable in-memory module copies.
// No production or historical file is modified, and no physical driver is bound.
async function mutatedModule(file, before, after) {
  const url = new URL(file,import.meta.url); let source=fs.readFileSync(url,'utf8');
  assert(source.includes(before),'MUTATION_TARGET_MISSING');
  source=source.replace(before,after).replace(/from '(\.\/[^']+)'/g,(_,name)=>`from '${new URL(name,url).href}'`).replaceAll('import.meta.url',JSON.stringify(url.href));
  return import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
}
const faultCases=[
  {id:'F01_ROOT_OMISSION',file:'collector.mjs',before:'capture.rows.length === plan.arrivals.length',after:'capture.rows.length <= plan.arrivals.length',
    verify:m=>assert.throws(()=>m.collectSynthetic(fitPlans.C,{...replaySynthetic(fitPlans.C),rows:replaySynthetic(fitPlans.C).rows.slice(0,-1)},syntheticMonitoring(fitPlans.C)),/ROOT_COUNT/)},
  {id:'F02_GENERATOR_LAG',file:'collector.mjs',before:'> RULES.generatorP99Ms',after:'> 999',
    verify:m=>assert(m.collectSynthetic(fitPlans.C,replaySynthetic(fitPlans.C,{dispatchLagMs:6}),syntheticMonitoring(fitPlans.C)).failures.includes('GENERATOR_LAG'))},
  {id:'F03_RESOURCE_FLOOR',file:'collector.mjs',before:'m.availableMiB < RULES.minAvailableDuringMiB',after:'m.availableMiB < 512',
    verify:m=>{const monitors=syntheticMonitoring(fitPlans.C);monitors[3].availableMiB=1535;assert(m.collectSynthetic(fitPlans.C,replaySynthetic(fitPlans.C),monitors).failures.includes('RESOURCE_GATE'));}},
  {id:'F04_MONITOR_GAP',file:'collector.mjs',before:'> RULES.monitorMaxGapMs',after:'> 999999',
    verify:m=>assert(m.collectSynthetic(fitPlans.C,replaySynthetic(fitPlans.C),syntheticMonitoring(fitPlans.C).filter(x=>x.atMs<1000||x.atMs>3000)).failures.includes('MONITOR_COVERAGE'))},
  {id:'F05_WRONG_PERCENTILE',file:'contract.mjs',before:'Math.ceil(sorted.length * fraction) - 1',after:'Math.max(0, Math.floor(sorted.length * fraction) - 1)',
    verify:m=>assert.equal(m.percentile([1,2,3,100],.95),100)},
  {id:'F06_RESPONSE_AS_SERVICE',file:'analysis.mjs',before:'r.serviceEndMs - r.serviceStartMs',after:'r.terminalMs - r.scheduledMs',
    verify:m=>assert(Math.abs(m.fitService(fitPlans.C,captures.C).meanMs-20)<1e-9)},
  {id:'F07_HELDOUT_REFIT',file:'analysis.mjs',before:"check(plan.phase === 'fit' && capture.phase === 'fit', 'HELDOUT_FIT_CONTAMINATION');",after:'/* deliberately disabled fit phase guard */',
    verify:m=>{const p=makePlan('heldout/C/0.50/1',fits.C);assert.throws(()=>m.fitService(p,collection(p)),/HELDOUT_FIT_CONTAMINATION/);}},
  {id:'F08_REDUCED_P95_GATE',file:'analysis.mjs',before:'RULES.p95Relative * measured.p95Ms',after:'1 * measured.p95Ms',
    verify:m=>assert(m.compareMetrics(metrics(),{...metrics(),p95Ms:121}).reasons.includes('P95'))},
  {id:'F09_SOURCE_HASH_BYPASS',file:'binding.mjs',before:'shaFile(resolved) === row.sha256',after:'shaFile(resolved) !== row.sha256',
    verify:m=>assert.equal(m.verifyBaseline().verified,true)},
  {id:'F10_STUB_DOUBLE_COUNT',file:'adapter.mjs',before:'valueMs: fit.meanMs',after:'valueMs: fit.totalMeanMs',
    verify:m=>{const p=makePlan('heldout/C/0.20/1',fits.C),s=m.buildScenario(p,fits.C,'M',PREDICTION_SEEDS[0]);assert(Math.abs(s.profiles[0].properties.serviceTime.valueMs-20)<1e-9);}},
  {id:'F11_STUB_OMISSION',file:'adapter.mjs',before:'readServiceTime: stubTime',after:"readServiceTime: {kind:'constant',valueMs:1}",
    verify:m=>{const p=makePlan('heldout/C/0.20/1',fits.C),s=m.buildScenario(p,fits.C,'M',PREDICTION_SEEDS[0]);assert(Math.abs(s.profiles[1].properties.readServiceTime.valueMs-5)<1e-9);}},
  {id:'F12_WRONG_LOAD_DENOMINATOR',file:'plan.mjs',before:'rho * 1000 / fit.totalMeanMs',after:'rho * 1000 / fit.meanMs',
    verify:m=>assert.equal(m.makePlan('heldout/C/0.20/1',fits.C).rateRps,.2*1000/fits.C.totalMeanMs)},
  {id:'F13_PREMATURE_APP_RELEASE',file:'reference.mjs',before:"appState[r.id] = 'children';",after:"releaseApp(r, finishedAt); appState[r.id] = 'children';",
    verify:m=>assert.equal(m.replaySynthetic(mini([[0,20]])).rows[0].appReleaseMs,25)},
];
for(const fault of faultCases)test(`baseline-gated deliberate fault ${fault.id}`,async()=>{
  const baseline=await import(new URL(fault.file,import.meta.url));await fault.verify(baseline);
  const changed=await mutatedModule(fault.file,fault.before,fault.after);
  await assert.rejects(async()=>fault.verify(changed));
});
