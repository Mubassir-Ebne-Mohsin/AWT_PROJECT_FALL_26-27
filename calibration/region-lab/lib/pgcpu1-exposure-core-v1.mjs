import {pgCpu1Hash,PGCPU1_PROPOSAL_SHA256} from './pgcpu1-spec-v1.mjs';
import {qualificationPlans} from './pgcpu1-qualification-review-binding-v1.mjs';
import {arrivalOffsets} from './collector.mjs';
const check=(v,c)=>{if(!v)throw Error(`PGCPU1_EXPOSURE_${c}`);};
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const text=s=>typeof s==='string'&&s.length>0&&s.length<=256;
export const EXPOSURE_ROOTS=Object.freeze(['calibration/region-lab','docs/audit/region-lab-calibration-2026-11-28','docs/audit/stage8-antigravity-takeover']);
export const EXPOSURE_SELF_OUTPUT='docs/audit/region-lab-calibration-2026-11-28/pgcpu1-exposure-20261204';
const RUN=/^calibration\/region-lab\/(runs|pg-stability-runs|timing-feasibility-runs)\/([^/]+)\//;
export function arrivalFingerprints(offsets){
 check(Array.isArray(offsets)&&offsets.length>0&&offsets.length<=100000&&offsets.every((x,i)=>Number.isFinite(x)&&x>=0&&(!i||x>=offsets[i-1])),'ARRIVALS');
 return [{kind:'arrivalStream',value:pgCpu1Hash(JSON.stringify(offsets)),count:offsets.length},...[16,64,256].filter(n=>offsets.length>=n).map(n=>({kind:`arrivalPrefix${n}`,value:pgCpu1Hash(JSON.stringify(offsets.slice(0,n))),count:n}))];
}
export function exposureCandidates(methodBytes){
 check(Buffer.isBuffer(methodBytes)&&pgCpu1Hash(methodBytes)===PGCPU1_PROPOSAL_SHA256,'METHOD');const m=JSON.parse(methodBytes);
 const candidates=qualificationPlans().map(p=>({phase:'qualification',cellId:p.cellId,seed:p.seed,runId:null,planSha256:pgCpu1Hash(JSON.stringify(p)),fingerprints:arrivalFingerprints(p.roots.map(r=>r.scheduledMs)),planState:'EXACT_DECLARED_PLAN'}));
 const fit=m.candidateFitting,offsets=arrivalOffsets({rps:fit.rps,seed:fit.seed,durationMs:fit.warmupMs+fit.durationMs,maxRequests:50000});
 candidates.push({phase:'fitting',cellId:null,seed:fit.seed,runId:fit.runId,fingerprints:arrivalFingerprints(offsets),planState:'PROSPECTIVE_PLAN_NOT_EXECUTION_REGISTRATION'});
 for(const seed of m.candidateAcceptance.repetitions)candidates.push({phase:'heldout',seed,cellId:null,runId:null,fingerprints:[],planState:'SEED_ONLY_EXACT_LOADS_AND_PLANS_PENDING'});
 return candidates;
}
export function classifyExposureRecord(file,doc){
 const p=file.replaceAll('\\','/'),run=p.match(RUN),tag=String(doc?.kind??doc?.format??'').toLowerCase();
 // A physical/run-store record cannot be downgraded by a contradictory flag.
 if(/^physical(?:-|$)/.test(String(doc?.kind??'').toLowerCase())||doc?.origin==='physical'||Array.isArray(doc?.raw)&&Array.isArray(doc?.roots)||run&&/\/(raw|predictions|measured|fitting|heldout)\//.test(p))return 'exposed';
 if(run||p.startsWith('calibration/region-lab/')&&doc?.attemptConsumed===true&&text(doc?.runId))return 'registered-attempt';
 if(doc?.synthetic===true||doc?.testOnly===true||['synthetic','synthetic-engineering','source-engineering'].includes(doc?.origin)||doc?.nativeExecuted===false||doc?.physicalExecuted===false||doc?.physicalExecutionAuthorized===false)return 'engineering';
 if(/(?:proposed|pending|protocol|approval|contract)/i.test(p.split('/').at(-1))||/proposal|not.executable/i.test(String(doc?.status??'')))return 'declaration';
 return 'unclassified';
}
/** Capture named identity fields, not arbitrary latency/sample integers. Each
 * occurrence retains a JSON pointer. Nested arrays/maps cannot hide a seed. */
export function extractExposureEvents(doc,file){
 const events=[],issues=[],run=file.replaceAll('\\','/').match(RUN);if(run)events.push({kind:'runId',value:run[2],pointer:'@run-directory'});
 let nodes=0;const emit=(kind,value,pointer,extra={})=>{if(events.length>=20000)throw Error('PGCPU1_EXPOSURE_EVENT_CAP');events.push({kind,value,pointer,...extra});};
 function seedEvent(x,pointer,key){if(Number.isSafeInteger(x)&&x>=0&&x<=4294967295||typeof x==='string'&&/^\d{1,10}$/.test(x)&&Number(x)<=4294967295)emit(/forbidden|excluded/i.test(key)?'excludedSeed':'seed',Number(x),pointer);else if(x!==null){for(const token of String(x).match(/\d{1,10}/g)??[]){const n=Number(token);if(n<=4294967295)emit('uncertainSeed',n,pointer);}}}
 function visit(x,pointer='',key=''){
  if(++nodes>3000000)throw Error('PGCPU1_EXPOSURE_NODE_CAP');
  if(Array.isArray(x)){
   if(/seed|repetitions/i.test(key)){for(let i=0;i<x.length;i++){if(x[i]&&typeof x[i]==='object')visit(x[i],pointer+'/'+i,'');else seedEvent(x[i],pointer+'/'+i,key);}return;}if(/runIds$/i.test(key)){for(let i=0;i<x.length;i++)if(text(x[i]))emit('runId',x[i],pointer+'/'+i);return;}
   if(['roots','rootPlan','plan','records','arrivals'].includes(key)&&x.length&&x.every(r=>r&&typeof r==='object'&&Number.isFinite(r.scheduledMs)))try{for(const f of arrivalFingerprints(x.map(r=>r.scheduledMs)))emit(f.kind,f.value,pointer,{count:f.count});}catch(e){issues.push({pointer,reason:e.message});}
   for(let i=0;i<x.length;i++)visit(x[i],pointer+'/'+i,key);return;
  }
  if(x&&typeof x==='object'){for(const [k,v]of Object.entries(x))visit(v,pointer+'/'+k.replaceAll('~','~0').replaceAll('/','~1'),k);return;}
  if(/seed$/i.test(key))seedEvent(x,pointer,key);
  if(/runId$/i.test(key)&&text(x))emit('runId',x,pointer);
  if((/cellId$/i.test(key)||key==='generation'&&typeof x==='string'&&/(?:^|[-_])seed[-_]?\d+(?:$|[-_])/i.test(x))&&text(x)){emit('cellId',x,pointer);const m=x.match(/(?:^|[-_])seed[-_]?(\d+)(?:$|[-_])/i);if(m){const n=Number(m[1]);if(Number.isSafeInteger(n)&&n<=4294967295)emit('seed',n,pointer+'@cell-seed');else issues.push({pointer,reason:'SEED_IDENTITY_RANGE'});}}
  if(sha(x)&&/artifact.*(?:sha256|hash)/i.test(pointer))emit('artifactSha256',x,pointer);
  if(sha(x)&&/plan|arrival/i.test(pointer))emit('planSha256',x,pointer);
 }
 try{visit(doc);}catch(e){issues.push({reason:e.message});}
 const filename=file.split(/[\\/]/).at(-1),seed=filename.match(/(?:^|[-_])seed[-_]?(\d+)(?:[._-]|$)/i);if(seed){const n=Number(seed[1]);if(Number.isSafeInteger(n)&&n<=4294967295)emit('seed',n,'@filename');else issues.push({pointer:'@filename',reason:'SEED_IDENTITY_RANGE'});}
 return {events,issues};
}
/** A bounded local-record audit, not a signed global registry or proof that no
 * unrecorded/external observation exists. Never activates fitting or execution. */
export function buildExposureAudit({records,issues=[],candidates,scope}){
 check(Array.isArray(records)&&Array.isArray(issues)&&Array.isArray(candidates)&&scope&&JSON.stringify(scope.roots)===JSON.stringify(EXPOSURE_ROOTS)&&scope.selfOutput===EXPOSURE_SELF_OUTPUT,'SCOPE');
 const classes=['exposed','registered-attempt','unclassified','engineering','declaration'];check(candidates.length>0&&candidates.every(c=>['qualification','fitting','heldout'].includes(c.phase)&&Number.isSafeInteger(c.seed)&&c.seed>=0&&c.seed<=4294967295&&Array.isArray(c.fingerprints)),'CANDIDATES');check(records.every(r=>text(r.path)&&sha(r.sha256)&&classes.includes(r.classification)&&Array.isArray(r.events)&&r.events.every(e=>e.recordClass===undefined||classes.includes(e.recordClass))),'RECORD_SCHEMA');
 const collisions=[],ambiguous=[],declarations=[],observed=new Map();
 for(const c of candidates){
  const identities=[{kind:'seed',value:c.seed},...(c.runId?[{kind:'runId',value:c.runId}]:[]),...(c.cellId?[{kind:'cellId',value:c.cellId}]:[]),...(c.planSha256?[{kind:'planSha256',value:c.planSha256}]:[]),...(c.artifactSha256?[{kind:'artifactSha256',value:c.artifactSha256}]:[]),...c.fingerprints];
  for(const r of records){for(const event of [...r.events,{kind:'artifactSha256',value:r.sha256,pointer:'@bytes'}]){
    if(!identities.some(x=>(x.kind===event.kind||x.kind==='seed'&&['uncertainSeed','excludedSeed'].includes(event.kind))&&x.value===event.value))continue;const row={phase:c.phase,candidateCellId:c.cellId,candidateSeed:c.seed,candidateRunId:c.runId,file:r.path,fileSha256:r.sha256,...event,recordClass:event.recordClass??r.classification};
    if(event.kind==='uncertainSeed')ambiguous.push(row);else if(['exposed','registered-attempt'].includes(row.recordClass))collisions.push(row);else if(row.recordClass==='unclassified')ambiguous.push(row);else declarations.push(row);
   }}
 }
 for(const r of records)for(const e of [...r.events,{kind:'artifactSha256',value:r.sha256}])if(['exposed','registered-attempt'].includes(e.recordClass??r.classification)&&['seed','excludedSeed','runId','cellId','planSha256','arrivalStream','arrivalPrefix16','arrivalPrefix64','arrivalPrefix256','artifactSha256'].includes(e.kind)){const normalized=e.kind==='excludedSeed'?{...e,kind:'seed'}:e;const k=normalized.kind+':'+e.value;if(!observed.has(k))observed.set(k,{kind:normalized.kind,value:e.value,files:[]});if(!observed.get(k).files.includes(r.path))observed.get(k).files.push(r.path);}
 for(let i=0;i<candidates.length;i++)for(let j=i+1;j<candidates.length;j++){const a=candidates[i],b=candidates[j];if(a.phase===b.phase)continue;const hits=[...(a.seed===b.seed?[{kind:'seed',value:a.seed}]:[]),...a.fingerprints.filter(x=>b.fingerprints.some(y=>x.kind===y.kind&&x.value===y.value))];for(const hit of hits)collisions.push({phase:a.phase,otherPhase:b.phase,candidateSeed:a.seed,file:'@candidate-partition',recordClass:'phase-overlap',...hit});}
 const scopes={};for(const phase of ['qualification','fitting','heldout']){const complete=!issues.length&&!ambiguous.some(x=>x.phase===phase),hit=collisions.some(x=>x.phase===phase||x.otherPhase===phase);scopes[phase]={status:hit?'COLLISION':!complete?'INCONCLUSIVE':'NO_COLLISION_IN_DECLARED_LOCAL_SCOPE',candidates:candidates.filter(c=>c.phase===phase).length,exactPlanCoverage:candidates.filter(c=>c.phase===phase).every(c=>c.fingerprints.length>0),executionAuthorized:false};}
 return {format:'pgcpu1-historical-exposure-audit-v1',scope,status:collisions.length?'COLLISION':issues.length||ambiguous.length?'INCONCLUSIVE':'NO_COLLISION_IN_DECLARED_LOCAL_SCOPE',records:records.length,candidates,phaseChecks:scopes,collisions,ambiguous,declarationMatches:declarations,issues,forbiddenIdentities:[...observed.values()],scopeComplete:issues.length===0,acceptanceCampaignPlanAuditComplete:false,qualificationExecutionAuthorized:false,fittingAuthorized:false,physicalExecuted:false,stage8Complete:false,limitations:['Local on-disk JSON/JSONL/NDJSON evidence roots only; not a global/external-observation attestation','Proposals/engineering mentions are retained separately; failed and registered attempts remain excluded','Future held-out exact loads/plans and saturation identities do not yet exist; their final freshness must be checked at registration','The snapshot must be reverified after any relevant new/changed/deleted record before execution']};
}
