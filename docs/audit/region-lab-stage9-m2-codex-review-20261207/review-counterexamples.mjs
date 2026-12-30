import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';

const root=process.cwd();
const prior='docs/audit/region-lab-stage9-m2-contracts-20261207/';
const own='docs/audit/region-lab-stage9-m2-codex-review-20261207/';
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');
const original=read(prior+'verify-m2-contracts.mjs');
const contract='docs/REGION-LAB-STAGE9-M2-CONTRACTS-2026-12-07.md';
if(sha(contract)!=='bd54f4393824232844307e81d42355aa1ada79ce286b7c180d5c01431085650e')throw Error('CONTRACT_CHANGED');
const start=original.indexOf('const id = z.string()');
const end=original.indexOf('const examples = JSON.parse');
if(start<0||end<=start)throw Error('CHECKER_SECTION_NOT_FOUND');
const isolated=original.slice(start,end);
if(/writeFile|execFile|spawn\(|process\.|import\s/.test(isolated))throw Error('NON_PURE_CHECKER_SECTION');
const require=createRequire(path.join(root,'nest-boilerplate/nest-boilerplate/package.json'));
const {z}=require('zod');
const context=vm.createContext({z});
new vm.Script(isolated+'\nglobalThis.checkDraft=validateDraftExample;').runInContext(context,{timeout:5000});
const check=s=>context.checkDraft(s);
const fixtures=JSON.parse(read(prior+'draft-v2-examples.json'));
// Replay the full original checker with its sole evidence write held in memory.
// This avoids rewriting Antigravity's frozen consistency-review.json.
const capturedWrites=new Map();
const realRead=fs.readFileSync.bind(fs);
const replayFs={...fs,
 readFileSync:(p,...args)=>capturedWrites.has(path.resolve(p))?(args[0]?capturedWrites.get(path.resolve(p)).toString():capturedWrites.get(path.resolve(p))):realRead(p,...args),
 writeFileSync:(p,data)=>{if(path.resolve(p)!==path.join(root,prior,'consistency-review.json'))throw Error('UNEXPECTED_REPLAY_WRITE');capturedWrites.set(path.resolve(p),Buffer.from(data));},
};
const childProcess=createRequire(import.meta.url)('node:child_process');
const replay=vm.createContext({fs:replayFs,path,crypto,createRequire,
 execFileSync:(file,args,options)=>{if(file!=='git'||JSON.stringify(args)!=='["diff","--name-only"]')throw Error('UNEXPECTED_REPLAY_PROCESS');return childProcess.execFileSync(file,args,{...options,cwd:root});},
 process:{cwd:()=>root,exit:c=>{throw Error('CHECKER_EXIT_'+c);}},console:{log:()=>{}},Buffer});
new vm.Script(original.replace(/^import[^\n]+\n/gm,'')).runInContext(replay,{timeout:10000});
const originalReport=JSON.parse([...capturedWrites.values()][0].toString());
if(!originalReport.overallConsistent)throw Error('ORIGINAL_REPLAY_FAILED');
const baseline={
 valid:fixtures.valid.map(e=>({id:e.id,...check(e.scenario)})),
 invalid:fixtures.invalid.map(e=>({id:e.id,expected:e.expectedReason,...check(e.scenario)})),
};
if(!baseline.valid.every(r=>r.ok)||!baseline.invalid.every(r=>!r.ok&&r.code===r.expected))throw Error('BASELINE_FIXTURE_CHANGED');
const sample=(key)=>structuredClone(fixtures.valid.find(e=>e.scenario.extensions?.[key]?.length||e.scenario.extensions?.[key]?.enabled)?.scenario);
const base=structuredClone(fixtures.valid[0].scenario);
const breaker=sample('circuitBreakers');
const pool=fixtures.valid.find(e=>e.scenario.graph.nodes.some(n=>n.type==='connection_pool'))?.scenario;
const dns=sample('dnsFailover');
if(!breaker||!pool||!dns)throw Error('EXPECTED_FIXTURES_MISSING');
const probes=[];
function probe(id,reason,s){const actual=check(s);probes.push({id,requiredBehavior:reason,actual,confirmed:actual.ok===true,input:s});}
{
 const s=structuredClone(base);s.engineContract='region-lab-event-v2-draft';
 probe('C01_VERSION_TAG_MISMATCH','Reject schemaVersion 1 paired with V2 engineContract',s);
}
{
 const s=structuredClone(breaker);s.schemaVersion=1;s.engineContract='region-lab-event-v1-draft';
 probe('C02_ENABLED_EXTENSION_ON_V1','Reject an enabled circuit breaker on a V1 document',s);
}
{
 const s=structuredClone(pool);s.schemaVersion=1;s.engineContract='region-lab-event-v1-draft';
 probe('C03_POOL_ON_V1','Reject a new connection_pool node on V1',s);
}
{
 const s=structuredClone(breaker);s.graph.edges.find(e=>e.id===s.extensions.circuitBreakers[0].scope.edgeId).mode='async';
 probe('C04_ASYNC_BREAKER_SCOPE','Reject a breaker attached to an asynchronous edge',s);
}
{
 const s=structuredClone(breaker);const b=structuredClone(s.extensions.circuitBreakers[0]);b.id='overlap_breaker';s.extensions.circuitBreakers.push(b);
 probe('C05_OVERLAPPING_BREAKERS','Reject overlapping breaker edge/operation coverage',s);
}
{
 const s=structuredClone(dns);const c=s.extensions.dnsFailover.cohorts.find(c=>c.region===s.regions[0]);
 s.extensions.dnsFailover.cohorts=s.extensions.dnsFailover.cohorts.filter(c=>c.region!==s.regions[0]);
 for(let i=0;i<7;i++)s.extensions.dnsFailover.cohorts.push({...c,id:'cohort_'+i,shareBps:i===6?1600:1400});
 probe('C06_SEVEN_DNS_COHORTS_PER_REGION','Reject more than six cohorts in one region despite valid shares',s);
}
{
 const s=structuredClone(dns);const c=s.extensions.dnsFailover.cohorts[0];const extra=['us-east','eu-west','ap-south'].find(r=>!s.regions.includes(r));
 s.extensions.dnsFailover.cohorts.push({...c,id:'foreign_cohort',region:extra,shareBps:10000});
 probe('C07_DNS_COHORT_INACTIVE_REGION','Reject a cohort referencing a region absent from the scenario',s);
}
{
 const s=structuredClone(pool);const p=s.graph.nodes.find(n=>n.type==='connection_pool');
 const livePools=s.graph.nodes.filter(n=>n.type==='connection_pool').length;
 for(let i=livePools;i<5;i++){const id='extra_pool_'+i;s.graph.nodes.push({...p,id});s.graph.edges.push({id:'extra_pool_edge_'+i,from:id,to:p.targetDbNodeId,operationIds:['read_op'],mode:'sync',dispatch:'all',weight:1});}
 probe('C08_FIVE_POOLS','Reject more than four connection-pool nodes',s);
}
const canonicalPool=structuredClone(pool);
delete canonicalPool.graph.nodes.find(n=>n.type==='connection_pool').poolProperties;
const canonicalShape={caseId:'C09_DOCUMENTED_POOL_NODE_SHAPE',description:'Documented graph node references properties by profile; remove checker-only inline poolProperties',actual:check(canonicalPool)};

// Walkthroughs are derived directly from the written transition rules, NOT an engine execution.
const walkthroughs={
 poolSetupWaitTimeout:{contractRule:'Setup branch queues request and schedules only setup completion; acquisition timeout exists only in capacity-full branch',initial:{ready:0,inUse:0,connecting:0,maxConnections:1,maxWaitingRequests:1,acquireTimeoutMs:10,connectionSetupTimeMs:100,rootDeadlineMs:1000},scheduledByWrittenBranch:[{atMs:100,event:'POOL_CONN_SETUP_COMPLETE'}],requiredByAcquisitionTimeout:{atMs:10,event:'POOL_ACQUIRE_TIMEOUT'},consequence:'Request may acquire after 100 ms despite a 10 ms acquisition timeout'},
 poolNoWaitQueue:{initial:{ready:0,inUse:0,connecting:0,maxConnections:1,maxWaitingRequests:0},writtenBranch:'Increment connecting; enqueue only if waiting.length < maxWaitingRequests; schedule setup',missingOutcome:'No enqueue, no explicit rejection, no classified terminal outcome for the original call'},
 mixedRetryJitter:{budgets:[{scope:{kind:'global'},enabled:true,jitterStrategy:'none'},{scope:{kind:'operation',operationId:'read_op'},enabled:true,jitterStrategy:'full'}],baseBackoffMs:100,uniform:0.5,possibleDelayMs:[100,50],missingRule:'No precedence or rejection rule chooses one jitter strategy when both budgets apply'},
 resultTimelineBudget:{executions:10,breakersPerExecution:16,autoscalersPerExecution:8,entriesPerTimeline:256},
 maximumRunHorizon:{warmupMs:120000,measurementMs:3600000,drainMs:60000,actualTotalMs:3780000,tableHorizonMs:3720000},
};
const exampleExtensionTimeline={
 circuitBreakers:Array.from({length:16},(_,i)=>({id:'breaker_'+i,stateTimeline:Array.from({length:256},(_,j)=>({atMs:3719000+j/1000,state:'HALF_OPEN'}))})),
 autoscaleControllers:Array.from({length:8},(_,i)=>({id:'autoscaler_'+i,timeline:Array.from({length:256},(_,j)=>({atMs:3719000+j/1000,desired:200,ready:100,starting:50,draining:50}))})),
};
const exampleAggregate={repetitions:Array.from({length:5},()=>({baseline:{extensions:exampleExtensionTimeline},outage:{extensions:exampleExtensionTimeline}}))};
walkthroughs.resultTimelineBudget.exampleJsonBytes=Buffer.byteLength(JSON.stringify(exampleAggregate));
walkthroughs.resultTimelineBudget.claimedExtensionOverheadBytes=120*1024;
walkthroughs.resultTimelineBudget.hardAggregateResultBytes=2*1024*1024;
walkthroughs.resultTimelineBudget.exampleFieldsNote='Representative required state/scaling timeline fields; record schemas/aggregate byte allocation are not defined by the draft. Demonstrates that per-timeline count caps alone do not prove its byte claim.';

const inv=JSON.parse(read('docs/audit/region-lab-stage9-20261207/source-inventory.json'));
const pinMismatches=Object.entries(inv).filter(([p,r])=>sha(p)!==r.sha256).map(([p])=>p);
const planning=JSON.parse(read('docs/audit/region-lab-stage9-20261207/scope-revision-v2.json'));
const planningExact=Object.fromEntries(['previousScope','currentScope','extensionPlan'].map(k=>[k,sha(planning[k].file)===planning[k].sha256]));
if(pinMismatches.length||!Object.values(planningExact).every(Boolean))throw Error('PRIOR_PINS_CHANGED');
const watched=[contract,prior+'verify-m2-contracts.mjs',prior+'draft-v2-examples.json',prior+'consistency-review.json'];
const report={format:'stressforge-stage9-m2-independent-contract-review-v1',date:'2026-12-07',scope:'Source-only; pure isolated draft-validator replay and document-derived arithmetic/state walkthroughs. No application/runtime imports, Workers/native/SQL/services/browser or physical measurements.',inputHashes:Object.fromEntries(watched.map(p=>[p,sha(p)])),priorPinsVerified:Object.keys(inv).length,planningExact,originalCheckerReplay:{overallConsistent:originalReport.overallConsistent,structuralPassed:Object.values(originalReport.structuralChecks).filter(Boolean).length,structuralTotal:Object.keys(originalReport.structuralChecks).length,evidenceWriteCapturedInMemory:true},baseline,probes,canonicalShape,walkthroughs,applicationRuntimeTests:0,verdict:'CHANGES_REQUIRED'};
fs.mkdirSync(path.join(root,own),{recursive:true});
fs.writeFileSync(path.join(root,own,'counterexamples.json'),JSON.stringify(report,null,2)+'\n');
fs.copyFileSync(new URL(import.meta.url),path.join(root,own,'review-counterexamples.mjs'));
console.log(JSON.stringify({baselineValid:baseline.valid.filter(r=>r.ok).length,baselineInvalid:baseline.invalid.filter(r=>!r.ok&&r.code===r.expected).length,unexpectedlyAccepted:probes.filter(r=>r.confirmed).map(r=>r.id),canonicalPool:canonicalShape.actual.code,timelineBytes:walkthroughs.resultTimelineBudget.exampleJsonBytes,priorPinsVerified:Object.keys(inv).length,planningExact,verdict:report.verdict},null,2));
