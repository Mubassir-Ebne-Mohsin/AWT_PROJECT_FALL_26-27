import { RegionResults } from "@/modules/region-lab/results/region-results.service";
import { regionalFixture } from "@/modules/region-lab/engine/regional.fixture";
import { AutoscaleController } from "@/modules/region-lab/engine/v2/autoscale-controller";
import { DEFAULT_AUTOSCALE, autoscaleInputSchema, adaptRegionalScenarioV2, estimateRegionalEventsV2 } from "@/modules/region-lab/engine/v2/scenario-v2";
import { simulateRegionLabScenarioV2, simulateRegionalV2 } from "@/modules/region-lab/engine/v2/regional-engine-v2";
import { frozenSnapshot } from "@/modules/region-lab/region-policy";
import { validateRegionResult } from "@/modules/region-lab/worker/region-result";
import { createCapture, RESULT_FORMAT_V3 } from "@/modules/region-lab/results/result-codec";
function config(patch: Record<string,unknown> = {}) { const {label,...base}=DEFAULT_AUTOSCALE;void label;return autoscaleInputSchema.parse({...base,id:"as_app",targetNodeId:"app",evaluationIntervalMs:1000,metricWindowMs:1000,scaleUpStabilizationMs:0,scaleDownStabilizationMs:0,startupReadinessMs:{kind:"constant",valueMs:1000},...patch}); }
function scenario(enabled=true): any {
 const i=regionalFixture();i.workload.durationMs=10000;i.workload.warmupMs=0;i.workload.drainMs=5000;i.workload.schedule=[{atMs:0,multiplier:1},{atMs:10000,multiplier:1}];i.workload.baselineRps=20;
 const app=i.nodes.find(n=>n.id==='app') as any;app.replicas=1;app.properties.serviceSlotsPerReplica=1;app.properties.serviceTime={kind:'constant',valueMs:150};app.properties.waitingCapacity=20;
 return {schemaVersion:2,engineContract:'region-lab-event-v2-draft',regions:['us-east','eu-west'],profiles:i.nodes.filter(n=>n.type!=='client').map((n:any)=>({id:'p_'+n.id,version:1,label:n.id,origin:'custom',provenance:'Analytical M3d test; not measured',component:n.type,properties:n.properties})),graph:{nodes:i.nodes.map((n:any,j:number)=>({id:n.id,type:n.type,region:n.region,label:n.id,x:j*200,y:0,...(n.type==='client'?{}:{profileId:'p_'+n.id,profileVersion:1,replicas:n.replicas,...(n.primaryNodeId?{primaryNodeId:n.primaryNodeId}:{})})})),edges:i.edges.map(({oneWayDelayMs:_delay,...e})=>{void _delay;return e})},network:i.network,routing:i.routing,workload:{baselineRps:i.workload.baselineRps,arrival:i.workload.arrival,durationSeconds:10,warmupSeconds:0,drainSeconds:5,schedule:[{atSeconds:0,multiplier:1},{atSeconds:10,multiplier:1}],regionalShares:i.workload.origins.map(o=>({region:o.id,shareBps:o.shareBps})),operations:i.workload.operations.map(o=>({...o,label:o.id}))},outage:null,targets:{...i.targets,perRegion:[]},runOptions:{seed:i.seed,mode:'baseline',repetitions:1},extensions:{autoscaleControllers:[{...config({enabled,maxReplicas:4,targetUtilization:.5}),label:'App autoscaler'}]}};
}
function wire(s:any) { const capture=createCapture(s.workload.durationSeconds*1000,RESULT_FORMAT_V3);return {...simulateRegionLabScenarioV2(s,{onSamples:capture.onSamples,onRootEvent:capture.onRootEvent}),wireVersion:RESULT_FORMAT_V3,telemetry:{executions:capture.executions}}; }
describe('M3d modeled autoscaling',()=>{
 it('strict schema and topology reject invalid targets, duplicates, replicas and unknown fields even when disabled',()=>{
  expect(()=>adaptRegionalScenarioV2(scenario())).not.toThrow();
  for(const mutate of [(s:any)=>s.extensions.autoscaleControllers[0].targetNodeId='db',(s:any)=>s.extensions.autoscaleControllers.push({...s.extensions.autoscaleControllers[0],id:'duplicate'}),(s:any)=>s.extensions.autoscaleControllers[0].minReplicas=2,(s:any)=>s.extensions.autoscaleControllers[0].maxReplicas=201,(s:any)=>s.extensions.autoscaleControllers[0].cpuPercent=80]){const s=scenario(false);mutate(s);expect(()=>adaptRegionalScenarioV2(s)).toThrow();}
  const dns=scenario();dns.extensions.dnsFailover={enabled:true};expect(()=>adaptRegionalScenarioV2(dns)).toThrow(/Invalid input: expected true/);
 });
 it('uses past-only occupancy, startup readiness, step limits and clean drain without serving STARTING replicas',()=>{
  let now=0;const events:{at:number;priority:number;run:()=>void}[]=[];const loads=new Map([[0,{busy:1,queued:0}]]);const spawned:number[]=[],ready:number[]=[],clean:number[]=[];
  const c=new AutoscaleController(config({maxReplicas:2,targetUtilization:.5}),1,1,42,0,5000,6000,()=>now,(at,priority,run)=>events.push({at,priority,run}),{load:id=>loads.get(id)??{busy:0,queued:0},spawn:id=>{spawned.push(id);loads.set(id,{busy:0,queued:0})},ready:id=>{ready.push(id)},drain:()=>undefined,terminate:(id,force)=>{expect(force).toBe(false);clean.push(id);loads.delete(id);return 0}},()=>undefined);
  c.observe();const advance=(t:number)=>{while(events.some(e=>e.at<=t)){events.sort((a,b)=>a.at-b.at||a.priority-b.priority);const e=events.shift()!;now=e.at;e.run()}now=t};
  advance(1000);expect(spawned).toEqual([1]);expect(ready).toEqual([]);advance(1999);expect(ready).toEqual([]);advance(2000);expect(ready).toEqual([1]);
  now=2500;loads.get(0)!.busy=0;c.observe();advance(6000);const result=c.finalize();expect(clean).toEqual([1]);expect(result.replicasStarted).toBe(1);expect(result.replicasDrainedClean).toBe(1);expect(result.endReplicas.ready).toBe(1);expect(result.evaluations).toBe(4);
 });
 it('selects fewest-active replicas then highest index and force terminates at priority zero grace expiry',()=>{
  let now=0;const events:{at:number;priority:number;run:()=>void}[]=[];const terminated:number[]=[];
  const c=new AutoscaleController(config({maxReplicas:2,targetUtilization:.7,drainGraceMs:0}),2,10,42,0,5000,6000,()=>now,(at,priority,run)=>events.push({at,priority,run}),{load:()=>({busy:1,queued:0}),spawn:()=>undefined,ready:()=>undefined,drain:()=>undefined,terminate:(id,force)=>{expect(force).toBe(true);terminated.push(id);return 1}},()=>undefined);
  c.observe();events.sort((a,b)=>a.at-b.at);const e=events.shift()!;now=e.at;e.run();const force=events.find(e=>e.at===1000&&e.priority===0)!;expect(force).toBeDefined();force.run();expect(terminated).toEqual([1]);const r=c.finalize();expect(r.callsAbortedOnForceDrain).toBe(1);expect(r.replicasForceTerminated).toBe(1);
 });
 it('changes actual service capacity and validates full V3 telemetry; disabled controllers preserve numerical behavior and event counts',()=>{
  const s=scenario(),active=wire(s),off=wire(scenario(false));validateRegionResult(frozenSnapshot(s),active);validateRegionResult(frozenSnapshot(scenario(false)),off);
  const a=active.repetitions[0].baseline!,b=off.repetitions[0].baseline!;expect(a.extensions.autoscaleControllers[0].replicasStarted).toBeGreaterThan(0);expect(a.summary.successfulRequests).toBeGreaterThanOrEqual(b.summary.successfulRequests);
  const no=scenario(false);delete no.extensions.autoscaleControllers;const noRun=wire(no).repetitions[0].baseline!;expect(b.summary).toEqual(noRun.summary);expect(b.nodes).toEqual(noRun.nodes);expect(b.diagnostics.processedEvents).toBe(noRun.diagnostics.processedEvents);
  for(const mutate of [(a:any)=>a.endReplicas.ready=999,(a:any)=>a.evaluations=2000001,(a:any)=>a.timeline.push([0,3,1,0,0]),(a:any)=>a.unknown=1]){const bad=structuredClone(active);mutate(bad.repetitions[0].baseline!.extensions.autoscaleControllers[0]);expect(()=>validateRegionResult(frozenSnapshot(s),bad)).toThrow();}
 });
 it('never heals a deployment outage and freezes numerical identity independently of visual labels',()=>{
  const s=scenario();s.outage={id:'down',scope:'application_deployment',region:'us-east',affectedNodeIds:['app'],startSeconds:2,durationSeconds:3,inFlightPolicy:'abort_at_failed_node'};s.runOptions.mode='outage';s.routing.forEach((r:any)=>{r.fallbackEntryNodeIds=[];if(r.originRegion==='eu-west')r.primaryEntryNodeId='app_eu';});
  const outcomes:any[]=[];const result=simulateRegionLabScenarioV2(s,{onRootEvent:e=>{if(e.kind==='outcome')outcomes.push(e)}});expect(outcomes.filter(e=>e.arrivedMs>2100&&e.arrivedMs<4900).every(e=>e.error==='UNAVAILABLE')).toBe(true);expect(result.repetitions[0].outage!.extensions.autoscaleControllers[0].evaluations).toBeGreaterThan(0);
  const renamed=structuredClone(s);renamed.extensions.autoscaleControllers[0].label='Visual only';expect(frozenSnapshot(renamed).inputHash).toBe(frozenSnapshot(s).inputHash);
 });
 it('accounts controller event and observation budgets before returning accepted output',()=>{
  const s=scenario(),input=adaptRegionalScenarioV2(s).input,admission=estimateRegionalEventsV2(input,s.runOptions);expect(admission.autoscaleEventsPerSide).toBeGreaterThan(0);
  expect(()=>simulateRegionalV2(input,{limits:{maxEvents:admission.estimatedEvents-101}})).toThrow(/budget/i);
  expect(()=>simulateRegionLabScenarioV2(s,{limits:{maxObservations:1}})).toThrow(/budget/i);
 });
 it('uses the trailing window rather than instantaneous load and honors scale-up cooldown',()=>{
  const run=(cooldown:number)=>{let now=0;const events:{at:number;priority:number;run:()=>void}[]=[];const loads=new Map([[0,{busy:1,queued:0}]]),starts:number[]=[];
    const c=new AutoscaleController(config({maxReplicas:5,targetUtilization:.5,scaleUpStepMax:1,scaleUpStabilizationMs:cooldown,startupReadinessMs:{kind:'constant',valueMs:0}}),1,1,42,0,8000,9000,()=>now,(at,priority,run)=>events.push({at,priority,run}),{load:id=>loads.get(id)??{busy:0,queued:0},spawn:id=>{starts.push(now);loads.set(id,{busy:0,queued:0})},ready:id=>{loads.get(id)!.busy=1},drain:()=>undefined,terminate:()=>0},()=>undefined);
    c.observe();while(events.length){events.sort((a,b)=>a.at-b.at||a.priority-b.priority);const e=events.shift()!;now=e.at;e.run()}return starts;};
  expect(run(5000)).toEqual([1000,6000]);expect(run(0).length).toBeGreaterThan(2);
  let now=0;let busy=1;const events:{at:number;run:()=>void}[]=[];const c=new AutoscaleController(config({targetUtilization:.5,toleranceBand:0,maxReplicas:4}),2,1,42,0,2000,3000,()=>now,(at,_priority,run)=>events.push({at,run}),{load:()=>({busy,queued:0}),spawn:()=>undefined,ready:()=>undefined,drain:()=>undefined,terminate:()=>0},()=>undefined);c.observe();now=500;busy=0;c.observe();now=1000;events.shift()!.run();const r=c.finalize();expect(r.scaleUpDecisions).toBe(0);expect(r.scaleDownDecisions).toBe(0);
 });
 it('aborts real calls on forced drain and accounts metric history even when all roots fail',()=>{
  const s=scenario();s.workload.baselineRps=30;s.workload.operations.forEach((o:any)=>o.deadlineMs=5000);const node=s.graph.nodes.find((n:any)=>n.id==='app');node.replicas=3;const p=s.profiles.find((p:any)=>p.id===node.profileId).properties;p.serviceSlotsPerReplica=10;p.waitingCapacity=0;p.serviceTime={kind:'constant',valueMs:30000};Object.assign(s.extensions.autoscaleControllers[0],{maxReplicas:3,targetUtilization:.95,drainGraceMs:100});const raw=wire(s);validateRegionResult(frozenSnapshot(s),raw);const a=raw.repetitions[0].baseline!.extensions.autoscaleControllers[0];expect(a.replicasForceTerminated).toBeGreaterThan(0);expect(a.callsAbortedOnForceDrain).toBeGreaterThan(0);expect(raw.repetitions[0].baseline!.summary.failures.UNAVAILABLE).toBeGreaterThan(0);
  const failed=scenario();failed.workload.operations.forEach((o:any)=>o.deadlineMs=10);expect(()=>simulateRegionLabScenarioV2(failed,{limits:{maxObservations:1}})).toThrow(/budget/i);
 });

 it('captures READY transitions exactly at end without counting drain transitions',()=>{
  let now=0;const events:{at:number;priority:number;run:()=>void}[]=[];
  const c=new AutoscaleController(config({maxReplicas:2,targetUtilization:.5}),1,1,42,0,2000,3000,()=>now,(at,priority,run)=>events.push({at,priority,run}),{load:()=>({busy:1,queued:0}),spawn:()=>undefined,ready:()=>undefined,drain:()=>undefined,terminate:()=>0},()=>undefined);
  c.observe();while(events.length){events.sort((a,b)=>a.at-b.at||a.priority-b.priority);const e=events.shift()!;now=e.at;e.run()}now=3000;const r=c.finalize();expect(r.endReplicas).toEqual({desired:2,ready:2,starting:0,draining:0});expect(r.replicasReady).toBe(0);expect(r.evaluations).toBe(1);
 });
 it('serves recorded autoscaling inspection, policy comparisons and PDF exports',async()=>{
  const active=scenario(),off=scenario(false),ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
  const rows=[off,active].map((s,j)=>{const snapshot=frozenSnapshot(s);return {id:ids[j],experiment_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',experiment_revision:1,current_revision:1,status:'completed',snapshot:{...snapshot,metadata:{name:'M3d autoscaling',description:'',sourceDesign:null}},result:wire(s),input_hash:snapshot.inputHash,engine_version:snapshot.engineVersion,created_at:new Date('2026-12-08T00:00:00Z'),started_at:new Date('2026-12-08T00:00:00Z'),finished_at:new Date('2026-12-08T00:00:01Z'),failure:null}});
  const svc=new RegionResults({query:async(_sql:string,params:unknown[])=>rows.filter(r=>r.id===params[0])} as any,{getRun:async()=>undefined,query:(schema:any,raw:any)=>schema.parse(raw)} as any);
  const inspected=await svc.inspect('owner',ids[1],{view:'autoscaling'});expect(inspected.items).toHaveLength(1);expect((inspected.items[0] as any).controllerId).toBe('as_app');
  const compared=await svc.compare('owner',ids[0],{otherId:ids[1],left:'baseline',right:'baseline',repetition:0});expect(compared.comparable).toBe(false);expect(compared.reasons).toEqual(['extensions']);expect(compared.policyExperimentDelta?.allowed).toBe(true);
  const pdf=await svc.report('owner',ids[1]);expect(pdf.subarray(0,5).toString('ascii')).toBe('%PDF-');expect(pdf.byteLength).toBeGreaterThan(500);
 });

 it('R1 rejects impossible lifecycle counters and preserves warmup, truncated and omitted telemetry',()=>{
  for(const warmup of [0,2]) {
   const s=scenario();s.workload.warmupSeconds=warmup;const snapshot=frozenSnapshot(s),raw=wire(s);validateRegionResult(snapshot,raw);
   for(const mutate of [
    (a:any)=>a.replicasReady=2000000,
    (a:any)=>a.replicasDrainedClean=2000000,
    (a:any)=>a.replicasForceTerminated=2000000,
    (a:any)=>a.callsAbortedOnForceDrain=2000000,
    (a:any)=>{a.evaluations=0;a.scaleUpDecisions=0;a.scaleDownDecisions=0;a.replicasStarted=0},
    (a:any)=>{a.minReadyReplicas=0;a.maxReadyReplicas=0},
    (a:any)=>a.replicasReady++,
    (a:any)=>{a.evaluations--;a.timeline.pop()},
    (a:any)=>a.timeline.pop(),
   ]){const bad=structuredClone(raw);mutate(bad.repetitions[0].baseline!.extensions.autoscaleControllers[0]);expect(()=>validateRegionResult(snapshot,bad)).toThrow();}
   const omitted=structuredClone(raw),a=omitted.repetitions[0].baseline!.extensions.autoscaleControllers[0];a.droppedTimelineEntries+=a.timeline.length;a.timeline=[];a.timelineTruncated=true;a.timelineOmittedForBudget=true;expect(()=>validateRegionResult(snapshot,omitted)).not.toThrow();
  }
  const long=scenario();long.workload.durationSeconds=60;long.workload.schedule=[{atSeconds:0,multiplier:1},{atSeconds:60,multiplier:1}];const raw=wire(long);expect(raw.repetitions[0].baseline!.extensions.autoscaleControllers[0].timelineTruncated).toBe(true);expect(()=>validateRegionResult(frozenSnapshot(long),raw)).not.toThrow();
 });

});
