import fs from'node:fs';import assert from'node:assert/strict';import{pathToFileURL}from'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const{runStageBValidationR2,runStageBPhase3ControlledSuiteR2}=await import(pathToFileURL(root+'/calibration/region-lab/lib/timing-r2-stage-b-runner.mjs'));
const receipt={...JSON.parse(fs.readFileSync(root+'/calibration/region-lab/approval.timing-feasibility-r2.json')),stageBCompilationAndNativeAuthorized:true,stageBPacketSha256:'d'.repeat(64)};
async function probe(kind){let at=0,id=0;const timers=new Map();const now=()=>at,setTimer=(fn,ms)=>{timers.set(++id,{fn,target:at+ms});return id},clearTimer=i=>timers.delete(i);const flush=async()=>{for(let i=0;i<100;i++)await Promise.resolve()};
let release,started=false,finished=false,returned=false,saved=false;const gate=new Promise(r=>release=r);
const negative={cleanupComplete:false,unresolvedContainers:3,reason:'OWNED_CHILDREN_STILL_ALIVE'};
const cleanup=kind==='negative-check'?async()=>negative:kind==='negative-global'?async()=>negative:async()=>{started=true;await gate;finished=true;return{cleanupComplete:true,unresolvedContainers:0}};
const checks=Array.from({length:10},(_,i)=>({id:'c'+i,order:i+1,run:()=>new Promise(()=>{}),...(kind==='negative-global'?{}:{onAbort:cleanup})}));
const promise=runStageBValidationR2({receipt,packetSha256:'d'.repeat(64),root,now,setTimer,clearTimer,existsFn:()=>false,writeExclusiveFn:()=>{saved=true},packet:{hostGatesAndResourceBudgets:{maxStageBWallClockBudgetMs:180000,exclusiveSummaryFile:'synthetic-only.json'},decisionAndStoppingRules:{numericalSufficientMarginCriterion:{}}},runBuild:async()=>({}),runPhase1:async()=>({operationalFailures:0}),runPhase2:async()=>({operationalFailures:0}),runPhase3:ctx=>runStageBPhase3ControlledSuiteR2({...ctx,checks,now,setTimer,clearTimer,timeOrigin:1000000,phaseWatchdogMs:200000,...(kind==='negative-global'?{onAbortCleanup:cleanup}:{})})}).then(s=>{returned=true;return s});
await flush();at=180000;for(const[i,t]of[...timers])if(t.target<=at){timers.delete(i);t.fn()}await flush();
const atExpiry={returned,saved,started,finished,activeTimerCount:timers.size};
if(kind==='delayed-positive'){assert.equal(returned,false);assert.equal(saved,false);at=182000;release();await flush()}
const summary=await promise;assert.equal(timers.size,0);assert.equal(summary.decision.passed,false);
if(kind.startsWith('negative')){assert.equal(summary.phase3.cleanupProof.cleanupComplete,false);assert.equal(summary.cleanupCoordination.cleanupComplete,false);assert.equal(summary.phase3.unresolvedContainers,3);assert.match(summary.phase3.cleanupProof.reason,/OWNED_CHILDREN_STILL_ALIVE/);assert.ok(summary.decision.reasons.includes("UNRESOLVED_CLEANUP_DEBT:3"))}else assert.equal(summary.phase3.cleanupProof.cleanupComplete,true);
return{kind,atExpiry,callbackReturned:kind.startsWith('negative')?negative:{cleanupComplete:true,unresolvedContainers:0},final:{elapsed:summary.nativeValidationElapsedMs,phase3CleanupProof:summary.phase3.cleanupProof,cleanupCoordination:summary.cleanupCoordination,decision:summary.decision,activeTimerCount:timers.size}}}
const cases=[];for(const k of['delayed-positive','negative-check','negative-global'])cases.push(await probe(k));
const evidence={cases,nativeExecutions:0};fs.writeFileSync(new URL('./codex-r2b-independent-evidence.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(cases.map(c=>({kind:c.kind,atExpiry:c.atExpiry,callbackReturned:c.callbackReturned,cleanupComplete:c.final.cleanupCoordination.cleanupComplete,unresolved:c.final.cleanupCoordination.unresolvedContainers,elapsed:c.final.elapsed})),null,2));

