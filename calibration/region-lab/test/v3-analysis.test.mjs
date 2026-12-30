import test from "node:test";
import assert from "node:assert/strict";
import {FROZEN_RULES,summarizeRecords,evaluateHeldout,hashProtocol,hashCanonical} from "../lib/analysis.mjs";
function fixture(v3=true) {
 const protocol={id:v3?"region-lab-controlled-fixtures-v3-latency-paired":"older-method",familyCases:[{family:"single",fit:{id:"fit",rps:20,seed:41},heldout:[{id:"held",rps:40}],fixture:{slots:1,replicas:1,workMs:10}}],repetitions:[1103,2207,3301],rules:{...FROZEN_RULES},timing:{warmupMs:10000,durationMs:30000,deadlineMs:1000},saturation:{families:["single"],relativeLoads:[0.7,0.8,0.9,1,1.1,1.2]}};
 const source={"synthetic.js":"a".repeat(64)},protocolHash=hashProtocol(protocol),sourceManifestHash=hashCanonical(source),fit="c".repeat(64);
 const records=Array.from({length:1000},(_,i)=>({id:i,scheduledMs:10000+i*20,sentMs:10000+i*20,completedMs:10010+i*20,status:"success"}));
 const summary=summarizeRecords(records,{...protocol.timing,expectedRootIds:records.map(x=>x.id),allServiceRootsCaptured:true});
 const reference=v3?200:100,ladder=protocol.saturation.relativeLoads.map(x=>x*reference);
 summary.saturationRungs=ladder.map((offeredRps,i)=>({offeredRps,errorRatio:i>=3?0.02:0,valid:true}));
 const cells=protocol.repetitions.map(repetition=>({caseId:"held",repetition,protocolHash,sourceManifestHash,frozenFitHash:fit,validity:{valid:true,reasons:[]},measured:structuredClone(summary),predicted:structuredClone(summary)}));
 return {protocol,approval:{approved:true,protocolHash,sourceManifestHash,approvedBy:"synthetic fixture",approvedAt:"2026-11-29T00:00:00Z"},manifest:{protocolHash,sourceManifest:source,fittingCaseIds:["fit"],heldoutCaseIds:["held"],frozenFitHash:fit},currentSourceManifest:source,cells,evidenceKind:"synthetic-harness-only",saturationReferences:{single:ladder}};
}
test("v3 compares both saturation sides against the same supplied fresh-fit ladder, never nominal workMs",()=>{
 const x=fixture(),r=evaluateHeldout(x);
 const gates=r.checks.filter(c=>c.name.endsWith(":saturation"));
 assert.equal(gates.length,3);assert.ok(gates.every(c=>c.status==="pass"));
 assert.equal(r.acceptance,false);assert.equal(r.status,"inconclusive");
 delete x.saturationReferences;const missing=evaluateHeldout(x);
 assert.ok(missing.checks.filter(c=>c.name.endsWith(":saturation")).every(c=>c.status==="fail"));
});
test("earlier methods preserve nominal saturation references even if a v3-only override is supplied",()=>{
 const x=fixture(false);x.saturationReferences={single:[1,2,3,4,5,6]};
 assert.ok(evaluateHeldout(x).checks.filter(c=>c.name.endsWith(":saturation")).every(c=>c.status==="pass"));
});
test("valid numerical failure remains fail when later v3 cells lack operational evidence",()=>{
 const x=fixture();x.cells[0].predicted.completionWindowRps=0;x.cells[0].predicted.measuredCohortCompletionWindowRps=0;x.cells[1].validity={valid:false,reasons:["synthetic transport issue"]};
 const r=evaluateHeldout(x);assert.equal(r.status,"fail");assert.equal(r.acceptance,false);
});
