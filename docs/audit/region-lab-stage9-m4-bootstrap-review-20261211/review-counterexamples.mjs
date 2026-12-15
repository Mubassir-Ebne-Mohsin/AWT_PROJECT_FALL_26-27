/** Review-only counterexamples. All process/host operations are injected; synthetic output is explicitly not physical evidence. */
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import {EventEmitter} from 'node:events';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const root=process.cwd(),source=path.join(root,'calibration/region-lab/stage9-qualification'),audit=path.resolve(process.argv[2]??path.join(root,'docs/audit/region-lab-stage9-m4-bootstrap-review-20261211'));fs.mkdirSync(audit,{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex'),load=n=>import(pathToFileURL(path.join(source,n)).href);
const {createWorld}=await load('wire-fixture-v8.mjs'),{createInjectedSpawnerV9}=await load('private-spawner-v9.mjs'),{buildPrivateProfileV8}=await load('windows-private-profile-v8.mjs'),{encodeFrame}=await load('managed-wire-frame-v8.mjs'),{drive}=await load('held-job-fixture-v5.mjs'),{runBootstrapCaseV9,analyzeBootstrapCasesV9}=await load('bootstrap-qualification-v9.mjs'),{verifyBootstrapRunV9}=await load('bootstrap-runtime-v9.mjs');
const runtime=fs.readFileSync(path.join(source,'bootstrap-runtime-v9.mjs'),'utf8');
const functionSource=runtime.slice(runtime.indexOf('export async function runAuthorizedBootstrapV9('),runtime.indexOf('export function verifyBootstrapRunV9')).replace(/^export /,'');
let resourceObserver=null,resourceCalls=0,launches=0;
const files=new Map(),packet={node:{path:'injected-node'},cases:['empty-job']};
const deps={process:{platform:'win32',arch:'x64',version:'v24.14.1',execPath:'injected-node'},loadBootstrapPermitV9:()=>({}),consumeBootstrapPermitV9:()=>({}),assertConsumedBootstrapV9:()=>({packet,directory:'IN_MEMORY_ONLY',packetSha256:'0'.repeat(64)}),performance:{now:()=>0},bootstrapLimitsV9:{screenMs:40000},fs:{writeFileSync:(p,v)=>files.set(p,v),readdirSync:()=>[...files.keys()].map(p=>path.basename(p)),readFileSync:p=>files.get(p)},path,hashV9:sha,setInterval:(fn,ms)=>{if(ms===100)resourceObserver=fn;return ms;},clearInterval(){},readPinnedV9(){},eligible:r=>r.availableMiB>=2048,resourceSnapshot:()=>({availableMiB:++resourceCalls===1?4096:1024,cpus:4,observedParentMs:0}),powerQuery:async()=>{resourceObserver();return {online:true};},createPhysicalSpawnerV9:()=>({}),parentClockV9:{},runBootstrapCaseV9:async()=>{launches++;return {passed:false,error:'INJECTED_STOP'};},analyzeBootstrapCasesV9:()=>({status:'FAILED',bootstrapScreenPassed:false,reasons:[]})};
const runInjected=new Function('d','const {'+Object.keys(deps).join(',')+'}=d;return ('+functionSource+');')(deps);
await runInjected({});
const resourceFinding={id:'R1',classification:'INJECTED_ORIGINAL_RUNNER_BODY_NO_NATIVE_EXECUTION',sourceSha256:sha(runtime),resourceFailureObservedBeforeCase:true,expectedNewCaseEntries:0,actualNewCaseEntries:launches,reproduced:launches===1};
assert.equal(resourceFinding.reproduced,true);

const proposalPath=path.join(root,'docs/audit/region-lab-stage9-m4-private-bootstrap-20261211/runtime-qualification.proposed.json'),proposalBytes=fs.readFileSync(proposalPath),proposal=JSON.parse(proposalBytes);
const testSource=fs.readFileSync(path.join(source,'private-bootstrap-v9.test.mjs'),'utf8');const begin=testSource.indexOf('function fixture(options={}){'),end=testSource.indexOf('\nconst acquire=',begin);if(begin<0||end<0)throw Error('FIXTURE_EXTRACTION');
const cases=[];
for(const [i,name] of proposal.cases.entries()){
 const fixture=new Function('createWorld','createInjectedSpawnerV9','EventEmitter','encodeFrame','assert',testSource.slice(begin,end)+';return fixture;')(
   args=>createWorld({...args,profile:buildPrivateProfileV8(proposal.profiles[i])}),createInjectedSpawnerV9,EventEmitter,encodeFrame,assert);
 const f=fixture({fragment:i===1?7:0,rawNegative:i>=2});cases.push(await drive(runBootstrapCaseV9({name,spawner:f.spawner,clock:f.clock,publishOwned(){}}),f.clock,4000));
}
assert.equal(analyzeBootstrapCasesV9(cases).bootstrapScreenPassed,true);
// Keep the session's truthful INJECTED_TEST label and REMOVE all raw process bytes.
// Only the summary process.mode string is changed; no actual receipt or physical run exists.
for(const c of cases){c.processEvidence.mode='PHYSICAL_CAPTURE_NOT_QUALIFIED';delete c.processEvidence.raw;}
const synthetic=path.join(audit,'synthetic-capture-NOT-PHYSICAL');fs.mkdirSync(synthetic);
const save=(n,x)=>fs.writeFileSync(path.join(synthetic,n),JSON.stringify(x,null,2)+'\n',{flag:'wx'});
save('attempt.json',{format:'SYNTHETIC_REVIEW_FIXTURE_NOT_AN_ACTUAL_ATTEMPT',runId:proposal.runId,packetSha256:sha(proposalBytes),mode:'PHYSICAL',attemptConsumed:true});
save('registration.json',{mode:'PHYSICAL',packetSha256:sha(proposalBytes),packet:proposal});
cases.forEach((c,i)=>save('case-'+i+'.json',c));
save('host.json',{host:[{availableMiB:4096,cpus:4,observedParentMs:0}],power:Array.from({length:10},()=>({online:true,streamsJoined:true,observedParentMs:0})),failure:null,resourceFault:false,powerFault:null});
save('analysis.json',analyzeBootstrapCasesV9(cases));
save('artifacts.json',{packetSha256:sha(proposalBytes),files:fs.readdirSync(synthetic).map(name=>({name,sha256:sha(fs.readFileSync(path.join(synthetic,name)))}))});
const verified=verifyBootstrapRunV9(synthetic);
const evidenceFinding={id:'R2',classification:'SYNTHETIC_REVIEW_FIXTURE_NOT_PHYSICAL',sourceSha256:sha(runtime),rawChunksPresent:false,sessionScope:cases[0].result.session.scope,attemptFormat:'SYNTHETIC_REVIEW_FIXTURE_NOT_AN_ACTUAL_ATTEMPT',expectedVerificationRefusal:true,actualVerification:verified,reproduced:verified.verified===true&&verified.bootstrapScreenPassed===true};
assert.equal(evidenceFinding.reproduced,true);
const summary={verdict:'CHANGES_REQUIRED',packetSha256:sha(proposalBytes),findings:[resourceFinding,evidenceFinding],nativeExecuted:false,actualReceiptActivated:false,actualAttemptsConsumed:0};fs.writeFileSync(path.join(audit,'counterexamples.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));
