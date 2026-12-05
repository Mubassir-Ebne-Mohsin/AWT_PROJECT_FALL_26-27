/** Review boundary only. No launch, receipt activation or ledger write exists here. */
import {createHash} from 'node:crypto';
import {arrivalOffsets} from './collector.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const check=(v,c)=>{if(!v)throw Error(`PGCPU1_QUAL_REVIEW_${c}`);};
const branded=new WeakSet();
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
export const QUALIFICATION_BLOCKERS=Object.freeze([
  'FIXED_WINDOWS_AND_MEASURED_COHORT_DRIVER_NOT_IMPLEMENTED',
  'FRESH_PARENT_CHILD_NATIVE_AUTHORITY_NOT_IMPLEMENTED',
  'NINE_CELL_PHYSICAL_ANALYSIS_NOT_IMPLEMENTED',
  'HISTORICAL_EXPOSURE_COLLISION_AUDIT_NOT_COMPLETE',
  'PHYSICAL_SCHEDULER_AND_RUNTIME_LOADED_CLOSURE_NOT_QUALIFIED',
]);
const schedule=[[8,82009,1],[64,82009,1],[256,82009,1],[256,82037,2],[8,82037,2],[64,82037,2],[64,82073,3],[256,82073,3],[8,82073,3]];
export function qualificationPlans(){return schedule.map(([rps,seed,repetition])=>({
  cellId:`pgcpu1-qual-${rps}-seed${seed}`,rps,seed,repetition,
  roots:arrivalOffsets({rps,seed,durationMs:70000,maxRequests:50000}).map((scheduledMs,i)=>({id:`pgcpu1-${rps}-${seed}-${i}`,scheduledMs,cohort:scheduledMs<10000?'warmup':'measured'})),
}));}
export function bindQualificationReview({packetBytes,expectedSha256,readBytes}){
  check(Buffer.isBuffer(packetBytes)&&packetBytes.length<=2*1024*1024&&/^[a-f0-9]{64}$/.test(expectedSha256)&&hash(packetBytes)===expectedSha256,'PACKET_HASH');
  check(typeof readBytes==='function','READER');const p=JSON.parse(packetBytes.toString());
  check(p.format==='pgcpu1-qualification-review-v1'&&p.status==='BLOCKED_REVIEW_ONLY'&&p.executable===false&&p.nativeExecutionAuthorized===false&&p.fittingAuthorized===false&&p.attemptsAuthorized===0&&p.automaticRetry===false,'AUTHORITY');
  check(JSON.stringify(p.blockers)===JSON.stringify(QUALIFICATION_BLOCKERS),'BLOCKERS');
  check(p.runId==='pgcpu1-qualification-20261204-review1'&&p.binding?.format==='pgcpu1-private-execution-binding-draft-v1'&&p.binding.activationAllowed===false&&p.binding.attemptsAuthorized===0&&p.binding.attemptConsumption==='exclusive ledger before embedded native preflight; post-ledger failure consumes attempt'&&p.binding.childAuthority==='unimplemented; serialized flags and historical receipts confer no permission','BINDING');
  for(const k of ['receipt','registration','ledger','output'])check(p.binding[k]===`calibration/region-lab/pgcpu1-qualification-review1.${k}.NOT-ACTIVE`,'NAMESPACE');
  check(p.methodSha256==='7b78939a3880986d4b13809f0fc1e7f9001ef22044e75ec5b2e15fa87c04032b'&&p.protocolSha256==='7b2a97f7cac4e3ec62cd6eb24cee2a4037825e99d0b4218c7235d333659f3694','METHOD');
  check(JSON.stringify(p.timing)===JSON.stringify({warmupMs:10000,durationMs:60000,deadlineMs:1000,drainMs:3000,cooldownMs:5000,scheduledWorkMs:702000}),'TIMING');
  check(p.stabilityComparisons===108&&p.successStatus==='candidate_for_fresh_fitting_only'&&p.invalidAction==='stop remaining cells; retain all evidence; inconclusive'&&p.completeStage8===false,'DECISION');
  check(Array.isArray(p.inputs)&&p.inputs.length>=90&&p.inputs.length<=512,'INPUTS');const seen=new Set();
  for(const f of p.inputs){check(typeof f.path==='string'&&f.path.length<2048&&!/[\0\r\n]/.test(f.path)&&!/(^|[\\/])\.env(?:[.\\/]|$)/i.test(f.path)&&!seen.has(f.path)&&/^[a-f0-9]{64}$/.test(f.sha256),'INPUT_SCHEMA');seen.add(f.path);const b=readBytes(f.path);check(Buffer.isBuffer(b)&&b.length===f.bytes&&hash(b)===f.sha256,'INPUT_BYTES');}
  const method=p.inputs.find(x=>x.role==='method'),protocol=p.inputs.find(x=>x.role==='protocol'),plan=p.inputs.find(x=>x.role==='plans');
  check(method?.sha256===p.methodSha256&&protocol?.sha256===p.protocolSha256&&plan,'REQUIRED_INPUTS');
  const m=JSON.parse(readBytes(method.path));for(const k of ['workload','allocator'])check(JSON.stringify(p[k])===JSON.stringify(m[k]),'METHOD_CONTENT');check(JSON.stringify(p.validity)===JSON.stringify(m.unchangedAcceptance.validity)&&JSON.stringify(p.stabilityRules)===JSON.stringify(m.qualification.stabilityRules)&&p.dependence===m.qualification.dependence,'GATES');const draft=p.inputs.find(x=>x.role==='inactive-binding');check(draft&&readBytes(draft.path).toString()===JSON.stringify(p.binding,null,2)+'\n','BINDING_BYTES');const expectedPlans=qualificationPlans();check(readBytes(plan.path).toString()===JSON.stringify(expectedPlans,null,2)+'\n','PLANS');
  check(JSON.stringify(p.cells)===JSON.stringify(expectedPlans.map(({roots,...c})=>({...c,rootCount:roots.length,warmupRoots:roots.filter(x=>x.cohort==='warmup').length,measuredRoots:roots.filter(x=>x.cohort==='measured').length}))), 'CELLS');
  const binding=freeze({packetSha256:expectedSha256,runId:p.runId,reviewVerified:true,activationAllowed:false,physicalExecutionAuthorized:false,attemptsAuthorized:0,blockers:[...p.blockers],inputs:p.inputs,cells:p.cells});branded.add(binding);return binding;
}
export function assertQualificationExecution(binding){
  check(branded.has(binding),'UNBRANDED');
  throw Error('PGCPU1_QUAL_REVIEW_EXECUTION_UNAVAILABLE');
}
