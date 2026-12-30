import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {loadProtocol,approvedProtocol,registeredCases,executionGate,sourceManifest,sha256} from "../lib/protocol.mjs";
import {FROZEN_RULES,hashCanonical,hashProtocol,summarizeRecords,evaluateHeldout} from "../lib/analysis.mjs";
test("v4 exact engineering approval binds unchanged numeric/workload sections without enabling measurements",()=>{
 const {protocol,approval,protocolSha256}=loadProtocol(4),v3=JSON.parse(fs.readFileSync(new URL("../protocol.v3.corrected.proposed.json",import.meta.url),"utf8"));
 assert.equal(protocolSha256,"7b2a97f7cac4e3ec62cd6eb24cee2a4037825e99d0b4218c7235d333659f3694");
 for(const key of ["rules","validity","timing","familyCases","repetitions","fittingSeed","arrival","additionalFittingCases","saturation","outage","matrix","fitPolicy","clientLatencyBoundary","proxyTiming"])assert.deepEqual(protocol[key],v3[key]);
 assert.equal(executionGate({...approval,measurementExecution:"deferred_by_owner"},{availableMiB:99999,logicalCpus:64,acPower:true},protocol).allowed,false);
 assert.throws(()=>registeredCases(protocol),/DERIVED/);
 const bytes=fs.readFileSync(new URL("../protocol.v4.proposed.json",import.meta.url));assert.throws(()=>approvedProtocol(Buffer.concat([bytes,Buffer.from(" ")]),approval));
 assert.ok(sourceManifest().files["calibration/region-lab/protocol.v4.proposed.json"]);
 assert.equal(sha256(fs.readFileSync(new URL("../protocol.v3.corrected.proposed.json",import.meta.url))),"a6faddb9cf4fce7962e6952b64d53091d5f26221b000ed3d7d54db8cc8902eb9");
});
test("actual v4 analysis requires the shared fresh-fit saturation reference, not nominal workMs",()=>{
 const protocol={id:"region-lab-controlled-fixtures-v4-bounded-transport",familyCases:[{family:"single",fit:{id:"fit",rps:20,seed:41},heldout:[{id:"held",rps:40}],fixture:{slots:1,replicas:1,workMs:10}}],repetitions:[1103],rules:{...FROZEN_RULES},timing:{warmupMs:0,durationMs:30000,deadlineMs:1000},saturation:{families:["single"],relativeLoads:[0.7,0.8,0.9,1,1.1,1.2]}};
 const sources={"synthetic.mjs":"a".repeat(64)},protocolHash=hashProtocol(protocol),sourceManifestHash=hashCanonical(sources),fit="b".repeat(64);
 const records=Array.from({length:1000},(_,i)=>({id:i,scheduledMs:i*20,sentMs:i*20,completedMs:i*20+10,status:"success"}));
 const summary=summarizeRecords(records,{...protocol.timing,expectedRootIds:records.map(r=>r.id),allServiceRootsCaptured:true});
 const rps=[140,160,180,200,220,240];summary.saturationRungs=rps.map((offeredRps,i)=>({offeredRps,errorRatio:i>=3?0.02:0,valid:true}));
 const input={protocol,approval:{approved:true,approvedBy:"synthetic",approvedAt:"2026-11-29T00:00:00Z",protocolHash,sourceManifestHash},manifest:{protocolHash,sourceManifest:sources,fittingCaseIds:["fit"],heldoutCaseIds:["held"],frozenFitHash:fit},currentSourceManifest:sources,cells:[{caseId:"held",repetition:1103,protocolHash,sourceManifestHash,frozenFitHash:fit,validity:{valid:true,reasons:[]},measured:structuredClone(summary),predicted:structuredClone(summary)}],evidenceKind:"synthetic",saturationReferences:{single:rps}};
 const result=evaluateHeldout(input);assert.equal(result.checks.find(c=>c.name.endsWith(":saturation")).status,"pass");assert.equal(result.acceptance,false);
 delete input.saturationReferences;assert.equal(evaluateHeldout(input).checks.find(c=>c.name.endsWith(":saturation")).status,"fail");
});
