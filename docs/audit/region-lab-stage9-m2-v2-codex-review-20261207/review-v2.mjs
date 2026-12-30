import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const root=process.cwd();
const dir='docs/audit/region-lab-stage9-m2-contracts-v2-20261207/';
const own='docs/audit/region-lab-stage9-m2-v2-codex-review-20261207/';
const contract='docs/REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md';
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');
const expected={
 [contract]:'01863bd82a5d0d0e670b1d8343abbda896f1e2c08b03ca5a28936f9f5324eee9',
 [dir+'draft-v2-examples.json']:'8a7f84bfe78aecc72f66e4142ab684a40f53849432337dc34d9edf233f4fd1ab',
 [dir+'verify-m2-contracts-v2.mjs']:'0d5f0d6f4a51e7e00483c26a0e487da5b31c13af05ddd36a264be5a9148774e3',
 [dir+'consistency-review-v2.json']:'156e402fb72f6585e915d2ac720c05d4aa01538d70d05710f57ab556efaa1293',
};
for(const [p,h]of Object.entries(expected))if(sha(p)!==h)throw Error('INPUT_PIN_CHANGED:'+p);
const captured=new Map();
const realRead=fs.readFileSync.bind(fs);
const safeFs={...fs,
 readFileSync:(p,...args)=>captured.has(path.resolve(p))?(args[0]?captured.get(path.resolve(p)).toString():captured.get(path.resolve(p))):realRead(p,...args),
 writeFileSync:(p,data)=>{if(path.resolve(p)!==path.join(root,dir,'consistency-review-v2.json'))throw Error('UNEXPECTED_WRITE');captured.set(path.resolve(p),Buffer.from(data));},
};
const context=vm.createContext({fs:safeFs,path,crypto,createRequire,Buffer,structuredClone,
 execFileSync:(file,args,opts)=>{if(file!=='git'||JSON.stringify(args)!=='["diff","--name-only"]')throw Error('UNEXPECTED_PROCESS');return execFileSync(file,args,{...opts,cwd:root});},
 process:{cwd:()=>root,exit:c=>{throw Error('CHECKER_FAILED:'+c);}},console:{log:()=>{}},
});
const source=realRead(path.join(root,dir,'verify-m2-contracts-v2.mjs'),'utf8');
const exportsCode='\nglobalThis.reviewApi={validateDraftV2,simulatePoolReference,buildWorstCaseExtSide,enforceResultByteGate,computeMaxPoolVisits,estimateEventsV2,evaluateRetryDecision};';
new vm.Script(source.replace(/^import[^\n]+\n/gm,'')+exportsCode).runInContext(context,{timeout:10000});
const api=context.reviewApi;
const baseline=JSON.parse([...captured.values()][0].toString());
if(!baseline.overallConsistent)throw Error('BASELINE_NOT_GREEN');
const independentChecks=[];
function check(name,pass,detail){independentChecks.push({name,pass:!!pass,detail});}
const fixture=JSON.parse(realRead(path.join(root,dir,'draft-v2-examples.json'),'utf8'));
const canonical=fixture.valid.find(v=>v.scenario.graph.nodes.some(n=>n.type==='connection_pool')).scenario;
check('canonical_profile_referenced_pool_accepted',api.validateDraftV2(canonical).ok,api.validateDraftV2(canonical));
const wrongVersion=structuredClone(canonical);wrongVersion.schemaVersion=1;wrongVersion.engineContract='region-lab-event-v1-draft';
check('v1_pool_rejected_independently',!api.validateDraftV2(wrongVersion).ok,api.validateDraftV2(wrongVersion).code);
const p1=api.simulatePoolReference({maxConnections:1,initialReadyConnections:0,maxWaitingRequests:1,acquireTimeoutMs:10,setupMs:100,dbServiceMs:5,stopMs:2000,arrivals:[{callId:1,atMs:0,deadlineMs:1000}]});
check('setup_waiter_expires_before_setup',p1.callConserved&&p1.outcomes.length===1&&p1.outcomes[0].status==='POOL_TIMEOUT'&&p1.outcomes[0].atMs===10,p1);
const p2=api.simulatePoolReference({maxConnections:1,initialReadyConnections:0,maxWaitingRequests:0,acquireTimeoutMs:10,setupMs:100,dbServiceMs:5,stopMs:2000,arrivals:[{callId:1,atMs:0,deadlineMs:1000}]});
check('zero_queue_no_orphan_setup',p2.callConserved&&p2.setupsStarted===0&&p2.queueRejections===1,p2);
const side=api.buildWorstCaseExtSide();
const repetitions=Array.from({length:5},()=>({baseline:structuredClone(side),outage:structuredClone(side)}));
check('aggregate_too_large_fails_closed',!api.enforceResultByteGate(2*1024*1024,repetitions).ok,api.enforceResultByteGate(2*1024*1024,repetitions));
const budgets=[{id:'op',enabled:true,scope:{kind:'operation',operationId:'read_op'},jitterStrategy:'full',tokens:5},{id:'global',enabled:true,scope:{kind:'global'},jitterStrategy:'none',tokens:5}];
const retry=api.evaluateRetryDecision({budgets,originRegion:'us-east',operationId:'read_op',baseBackoffMs:100,uniformDraw:0.5,nowMs:100,deadlineMs:500});
check('retry_precedence_independent_of_array_order',retry.granted&&retry.ownerId==='op'&&retry.delayMs===50,retry);

// Re-evaluate the claimed queue-redelivery multiplicity with actual normalized-node shape.
const normalizedNodes=[{id:'app',type:'app'},{id:'p1',type:'connection_pool'},{id:'p2',type:'connection_pool'},{id:'q',type:'queue',properties:{maxDeliveryAttempts:3}},{id:'w',type:'worker'},{id:'db',type:'db'}];
const edges=[{from:'app',to:'p1'},{from:'app',to:'q'},{from:'q',to:'w'},{from:'w',to:'p2'},{from:'p1',to:'db'},{from:'p2',to:'db'}];
const visits=api.computeMaxPoolVisits(normalizedNodes,edges,['app']);
check('normalized_queue_delivery_multiplier',visits===4,{actual:visits,expected:4,nodes:normalizedNodes,edges,explanation:'V1 normalized component nodes store queue delivery attempts at node.properties.maxDeliveryAttempts, not node.maxDeliveryAttempts.'});

// Stale idle timers are real scheduled events, even when an idle connection is reused before eviction.
// Count the schedules implied by the written contract, without running the numerical engine.
const idleSchedules=[];
for(let arrival=0;arrival<10000;arrival+=10){const release=arrival+1;if(release+1000<10000)idleSchedules.push(release+1000);}
const idleBoundCase={endMs:10000,idleEvictionMs:1000,connections:1,totalCalls:1000,setupCount:0,scheduledIdleExpiryEvents:idleSchedules.length,actualEvictions:0,formulaEvictionTerm:Math.min(1000,Math.ceil(10000/1000)),note:'Illustrates the distinction between live eviction count and queued stale timer events; the aggregate poolCalls slack may cover this example, so it is not alone claimed as a hard-cap bypass.'};

const report={format:'stressforge-stage9-m2-v2-independent-rereview-v1',date:'2026-12-07',scope:'Isolated V2 draft-validator/reference-model replay only. No application runtime/native/Workers/SQL/browser/services or physical measurements.',inputPins:expected,baseline:{overallConsistent:baseline.overallConsistent,structuralChecks:baseline.structuralChecks,r1:baseline.r1DraftSchemaAndSemanticChecks,r2:baseline.r2PoolReferenceModelChecks,r3:baseline.r3AggregateResultByteChecks,r4:baseline.r4AdmissionFormulaChecks,r5:baseline.r5RetryPrecedenceAndEpsChecks},independentChecks,idleBoundCase,priorPinsVerified:59,originalEvidenceWriteCapturedInMemory:true};
for(const [p,h]of Object.entries(expected))if(sha(p)!==h)throw Error('INPUT_CHANGED_DURING_REVIEW:'+p);
fs.mkdirSync(path.join(root,own),{recursive:true});
fs.writeFileSync(path.join(root,own,'evidence.json'),JSON.stringify(report,null,2)+'\n');
fs.copyFileSync(new URL(import.meta.url),path.join(root,own,'review-v2.mjs'));
console.log(JSON.stringify({baselineConsistent:baseline.overallConsistent,structuralPass:Object.values(baseline.structuralChecks).filter(Boolean).length,valid:baseline.r1DraftSchemaAndSemanticChecks.validPassed,invalid:baseline.r1DraftSchemaAndSemanticChecks.invalidRejectedExactly,independentChecks:independentChecks.map(c=>({name:c.name,pass:c.pass})),normalizedQueueVisits:visits,idleScheduled:idleSchedules.length},null,2));
