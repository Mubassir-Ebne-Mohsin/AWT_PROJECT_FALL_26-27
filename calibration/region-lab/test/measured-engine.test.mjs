import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {createRequire} from "node:module";
import {repository,contentHash} from "../lib/protocol.mjs";
import {createArrivalPlan} from "../lib/v3-method.mjs";
const backend=path.join(repository,"nest-boilerplate/nest-boilerplate"), req=createRequire(path.join(backend,"package.json"));
req("ts-node").register({transpileOnly:true,project:path.join(backend,"tsconfig.json")});
req("tsconfig-paths").register({baseUrl:backend,paths:{"@/*":["src/*"]}});
const {simulateRegionalMeasured,simulateRegional,simulateRegionalEmpirical}=req(path.join(backend,"src/modules/region-lab/engine/regional-engine.ts"));
const {regionalFixture}=req(path.join(backend,"src/modules/region-lab/engine/regional.fixture.ts"));
const empirical=v=>({kind:"empirical",samplesMs:Array(200).fill(v)});
const fixed={clock:()=>0,heapUsed:()=>0};
function envelope(delay=10) {
 const input=regionalFixture();
 input.seed=1103;
 Object.assign(input.workload,{baselineRps:100,arrival:"poisson",warmupMs:100,durationMs:1000,drainMs:100});
 input.workload.schedule=[{atMs:0,multiplier:1},{atMs:1000,multiplier:1}];
 input.workload.operations[0].deadlineMs=100;
 input.workload.operations[0].retry.maxAttempts=1;
 for(const n of input.nodes) if(n.type==="app") {n.properties.serviceTime=empirical(2);n.properties.serviceSlotsPerReplica=1;}
 input.nodes.find(n=>n.id==="db").properties.readServiceTime={kind:"constant",valueMs:1};
 input.network.forEach(n=>n.oneWayDelay={kind:"constant",valueMs:0});
 const cell={cellId:"synthetic-heldout",phase:"heldout",seed:1103,rps:100,timing:input.workload};
 return {format:"stressforge-region-measured-calibration-v3",input,arrivalPlan:createArrivalPlan(cell),clientChannels:{app:{observationDelay:empirical(delay)},app_eu:{observationDelay:empirical(delay)}},protocolSemanticSha256:contentHash({synthetic:true}),frozenFitSha256:contentHash({synthetic:true})};
}
const run=process.env.SF_S8_TEST_FAULT==="measured-return"?(e,o)=>simulateRegionalEmpirical(e.input,o):simulateRegionalMeasured;
test("paired v3 roots conserve exact planned global IDs including warmup offset",()=>{
 const e=envelope(),out=[];
 const r=run(e,{...fixed,onRootEvent:x=>{if(x.kind==="outcome")out.push(x);}});
 const expected=e.arrivalPlan.roots.filter(x=>x.scheduledMs>=100);
 assert.equal(r.engineVersion,"region-lab-calibration-measured-v3");
 assert.deepEqual(out.map(x=>x.rootId).sort((a,b)=>a-b),expected.map(x=>x.id));
 assert.ok(out.every(x=>x.latencyMs>=13-1e-9));
 assert.equal(r.summary.offeredRequests,expected.length);
 assert.equal(r.calibrationProvenance.arrivalPlanSha256,e.arrivalPlan.sha256);
});
test("observation complement is added once without occupying service resources",()=>{
 const a=run(envelope(10),fixed),b=run(envelope(20),fixed);
 assert.ok(Math.abs(b.summary.latency.p50Ms-a.summary.latency.p50Ms-10)<1e-9);
 assert.deepEqual(a.nodes,b.nodes);
 assert.equal(a.calibrationObservation.pendingReturns,0);
});
test("client timeout during return produces one outcome and no fictitious retained server completions",()=>{
 const e=envelope(20),out=[];e.input.workload.operations[0].deadlineMs=5;
 const r=run(e,{...fixed,onRootEvent:x=>{if(x.kind==="outcome")out.push(x);}});
 assert.ok(out.length>20);assert.ok(out.every(x=>x.error==="DEADLINE"&&Math.abs(x.latencyMs-5)<1e-9));
 assert.equal(r.calibrationWork.pendingCalls,0);assert.equal(r.calibrationWork.pendingContexts,0);
 assert.ok(r.calibrationObservation.completedReturns>0);
 assert.equal(new Set(out.map(x=>x.rootId)).size,out.length);
});
test("drain keeps observation return debt separate from server debt",()=>{
 const e=envelope(2000);e.input.workload.operations[0].deadlineMs=10;e.input.workload.drainMs=10;
 const r=run(e,fixed);assert.ok(r.calibrationObservation.pendingReturns>0);
 assert.equal(r.calibrationWork.pendingCalls,0);assert.equal(r.calibrationWork.pendingContexts,0);
});
test("v3 rejects plan tampering, unknown channels, unpaired proxies, foreign hashes and public admission",()=>{
 const e=envelope();assert.throws(()=>simulateRegional(e));
 const changes=[x=>x.arrivalPlan.roots[0].scheduledMs++,x=>x.clientChannels.other=x.clientChannels.app,x=>delete x.clientChannels.app,x=>x.clientChannels.app.proxyRequestDelay=empirical(5),x=>x.protocolSemanticSha256="bad",x=>x.input.workload.baselineRps++];
 for(const change of changes){const bad=structuredClone(e);change(bad);assert.throws(()=>simulateRegionalMeasured(bad,fixed));}
});

test("measured proxy request and response channels each apply exactly once",()=>{
 const a=envelope(),b=envelope();
 for(const c of Object.values(b.clientChannels)){c.proxyRequestDelay=empirical(5);c.proxyResponseDelay=empirical(7);}
 const x=run(a,fixed),y=run(b,fixed);
 assert.ok(Math.abs(y.summary.latency.p50Ms-x.summary.latency.p50Ms-12)<1e-8);
});
test("hash-consistent but regenerated off-plan arrivals are rejected",()=>{
 const e=structuredClone(envelope());e.arrivalPlan.roots[0].scheduledMs+=0.01;
 const {sha256,...payload}=e.arrivalPlan;
 const req=createRequire(import.meta.url);e.arrivalPlan.sha256=req("node:crypto").createHash("sha256").update(JSON.stringify(payload)).digest("hex");
 assert.throws(()=>simulateRegionalMeasured(e,fixed),/MEASURED_PLAN_GENERATION/);
});
