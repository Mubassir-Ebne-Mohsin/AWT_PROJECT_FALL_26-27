import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const root=process.cwd();
const dir='docs/audit/region-lab-stage9-m2-contracts-v3-20261207/';
const inputPins={
 'docs/REGION-LAB-STAGE9-M2-R4-CORRECTION-V3-2026-12-07.md':'ebbb50c5147cf8b3d5e3bb607fe2d0c39b685e26f1d19fe47f4d6c284b8c3192',
 [dir+'r4-canonical-fixtures.json']:'b1104210a86ac5bebe004f8f4acb9ce3fc7d1c84b7c1f04ea2de5b4111d3af80',
 [dir+'verify-m2-contracts-v3.mjs']:'8d9b97e709b5f07c98ce1d5a5531041ec3cd7c59d9d7ba5f61e09fabb6e17d72',
 [dir+'consistency-review-v3.json']:'6ca355f68439aa4deb5d45c8cb82296e365415a581300130cdb41041ddc050df',
};
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');
for(const [p,h] of Object.entries(inputPins))if(sha(p)!==h)throw Error('INPUT_PIN_CHANGED:'+p);
const capture=new Map();
const safeFs={...fs,writeFileSync:(p,data)=>{if(path.resolve(p)!==path.join(root,dir,'consistency-review-v3.json'))throw Error('UNEXPECTED_WRITE');capture.set(path.resolve(p),Buffer.from(data));}};
const ctx=vm.createContext({fs:safeFs,path,vm,crypto,createRequire,Buffer,structuredClone,process:{cwd:()=>root,exit:c=>{throw Error('REPLAY_EXIT:'+c);}},console:{log:()=>{}},execFileSync:(file,args,opts)=>{if(file!=='git'||JSON.stringify(args)!=='["diff","--name-only"]')throw Error('UNEXPECTED_PROCESS');return execFileSync(file,args,{...opts,cwd:root});}});
const source=fs.readFileSync(path.join(root,dir,'verify-m2-contracts-v3.mjs'),'utf8');
new vm.Script(source.replace(/^import[^\n]+\n/gm,'')+'\nglobalThis.reviewApi={computeMaxPoolVisits,normalizeNodesForAdmission,resolveQueueMaxDeliveryAttempts};').runInContext(ctx,{timeout:15000});
const api=ctx.reviewApi;
const replay=JSON.parse([...capture.values()][0]);
const checks=[];
const check=(name,pass,details)=>checks.push({name,pass:!!pass,details});
const throws=(fn,code)=>{try{fn();return false;}catch(e){return e.message===code;}};
// Independently authored canonical graph, not imported from the submitted fixtures.
const nodes=[{id:'a',type:'app'},{id:'x',type:'connection_pool'},{id:'q',type:'queue',properties:{maxDeliveryAttempts:3}},{id:'y',type:'connection_pool'},{id:'d',type:'db'}];
const edges=[{from:'a',to:'x'},{from:'a',to:'q'},{from:'q',to:'y'},{from:'x',to:'d'},{from:'y',to:'d'}];
check('independent_canonical_four_visits',api.computeMaxPoolVisits(nodes,edges,['a'])===4);
for(const invalid of [0,4,-1,1.5,'3',null,NaN,Infinity])check('reject_attempts_'+String(invalid),throws(()=>api.resolveQueueMaxDeliveryAttempts({type:'queue',properties:{maxDeliveryAttempts:invalid}}),'INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS'));
check('missing_properties_default_one',api.resolveQueueMaxDeliveryAttempts({type:'queue'})===1);
check('legacy_cannot_override_canonical',throws(()=>api.resolveQueueMaxDeliveryAttempts({type:'queue',maxDeliveryAttempts:1,properties:{maxDeliveryAttempts:3}}),'LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN'));
const raw=[{id:'a',type:'app'},{id:'x',type:'connection_pool',profileId:'pool',profileVersion:1},{id:'q',type:'queue',profileId:'queue',profileVersion:2},{id:'y',type:'connection_pool',profileId:'pool',profileVersion:1},{id:'d',type:'db'}];
const profiles=[{id:'pool',version:1,component:'connection_pool',properties:{maxConnections:8}},{id:'queue',version:1,component:'queue',properties:{maxDeliveryAttempts:1}},{id:'queue',version:2,component:'queue',properties:{maxDeliveryAttempts:3}}];
check('adapter_selects_exact_profile_version',api.computeMaxPoolVisits(api.normalizeNodesForAdmission(raw,profiles),edges,['a'])===4);
check('adapter_missing_version_refused',throws(()=>api.normalizeNodesForAdmission(raw,profiles.filter(p=>p.version===1)),'QUEUE_PROFILE_MISSING'));
check('adapter_queue_component_refused',throws(()=>api.normalizeNodesForAdmission(raw,profiles.map(p=>p.id==='queue'&&p.version===2?{...p,component:'app'}:p)),'QUEUE_PROFILE_COMPONENT_MISMATCH'));
check('adapter_pool_missing_refused',throws(()=>api.normalizeNodesForAdmission(raw,profiles.filter(p=>p.id!=='pool')),'POOL_PROFILE_MISSING'));
check('adapter_pool_component_refused',throws(()=>api.normalizeNodesForAdmission(raw,profiles.map(p=>p.id==='pool'?{...p,component:'app'}:p)),'POOL_PROFILE_COMPONENT_MISMATCH'));
check('cycle_refused',throws(()=>api.computeMaxPoolVisits(nodes,[...edges,{from:'d',to:'a'}],['a']),'GRAPH_CYCLE_DETECTED'));
check('missing_node_refused',throws(()=>api.computeMaxPoolVisits(nodes,[...edges,{from:'a',to:'absent'}],['a']),'UNKNOWN_NODE_ID:absent'));
// Exhaustive delivery choices on a branching/reconvergent nested-queue DAG.
let cases=0;let mismatches=0;
for(let first=1;first<=3;first++)for(let second=1;second<=3;second++)for(let third=1;third<=3;third++){
 const ns=[{id:'root',type:'app'},{id:'q1',type:'queue',properties:{maxDeliveryAttempts:first}},{id:'q2',type:'queue',properties:{maxDeliveryAttempts:second}},{id:'q3',type:'queue',properties:{maxDeliveryAttempts:third}},{id:'p',type:'connection_pool'},{id:'p2',type:'connection_pool'}];
 const es=[{from:'root',to:'q1'},{from:'root',to:'q3'},{from:'q1',to:'p'},{from:'q1',to:'q2'},{from:'q2',to:'p2'},{from:'q3',to:'p2'}];
 const expected=first+first*second+third;
 if(api.computeMaxPoolVisits(ns,es,['root'])!==expected)mismatches++;
 if(api.computeMaxPoolVisits([...ns].reverse(),[...es].reverse(),['root'])!==expected)mismatches++;
 cases+=2;
}
check('54_nested_branch_and_order_permutations',mismatches===0,{cases,mismatches});
const mutated=api.computeMaxPoolVisits.toString().replace('resolveQueueMaxDeliveryAttempts(n)','(n.maxDeliveryAttempts ?? 1)');
const mutationCtx=vm.createContext({});new vm.Script('globalThis.fn='+mutated).runInContext(mutationCtx);
const wrong=mutationCtx.fn(nodes,edges,['a']);
check('independent_mutation_detected',wrong===2,{corrected:4,mutated:wrong});
for(const [p,h]of Object.entries(inputPins))if(sha(p)!==h)throw Error('INPUT_CHANGED_DURING_REVIEW:'+p);
const report={date:'2026-12-07',scope:'Independent source-only R4 V3 helper/adapter re-review. No application runtime/native/Worker/SQL/browser/services/measurement execution.',inputPins,replay:{overallConsistent:replay.overallConsistent,pinsChecked:replay.originalAuditPinsChecked,pinMismatches:replay.originalAuditPinMismatches,planning:replay.codexStage9V2PlanningFilesExact,v1:replay.reviewedV1ArtifactsExact,v2:replay.reviewedV2ArtifactsExact,v2Summary:replay.v2ReplaySummary,canonicalChecks:replay.r4CanonicalChecks,mutationProof:replay.r4MutationProof},independentChecks:checks,submittedEvidenceWritesCapturedInMemory:true,findings:[],verdict:replay.overallConsistent&&checks.every(c=>c.pass)?'ACCEPTED_SOURCE_ONLY':'CHANGES_REQUIRED'};
const output=process.env.SF_R4_REVIEW_OUTPUT;
if(!output)throw Error('OUTPUT_REQUIRED');
fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({verdict:report.verdict,independentPassed:checks.filter(c=>c.pass).length,independentTotal:checks.length,permutationCases:cases,replay:report.replay.v2Summary,failed:checks.filter(c=>!c.pass)},null,2));
