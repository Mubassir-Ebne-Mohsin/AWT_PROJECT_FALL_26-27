/** Saved-byte analysis only: no launcher, native import, SQL, activation or fit. */
import {pgCpu1Hash,PGCPU1_PROPOSAL_SHA256} from './pgcpu1-spec-v1.mjs';
import {qualificationPlans} from './pgcpu1-qualification-review-binding-v1.mjs';
import {pgCpu1Correlation} from './pgcpu1-qualification-v1.mjs';
import {mapPgCpu1WindowedQualification} from './pgcpu1-windowed-qualification-map-v1.mjs';
import {diagnosticPgCpu1Spans} from './pgcpu1-diagnostic-spans-v1.mjs';
import {verifyPgCpu1SavedCell} from './pgcpu1-saved-cell-verifier-v1.mjs';
const check=(v,c)=>{if(!v)throw Error(`PGCPU1_NINE_${c}`);};
const finite=x=>Number.isFinite(x)&&x>=0&&x<=1e9;
const plans=qualificationPlans(),specs=plans.map(({roots,...c})=>c);
const metrics=['queryElapsed','leaseLower','leaseUpper'],groups=['pooled','c0','c1'];
const parse=(b,pin,cap)=>{check(Buffer.isBuffer(b)&&b.length<=cap&&typeof pin==='string'&&/^[a-f0-9]{64}$/.test(pin)&&pgCpu1Hash(b)===pin,'BYTES');return JSON.parse(b.toString());};
const blank=(c,reason)=>({...c,valid:false,issues:[reason],flags:[],statistics:{},correlations:[],completeMeasuredSpans:0});
/** Pure arithmetic. Inputs are summaries, never proof of measured provenance.
 * Every matrix position remains present even when either value is missing. */
export function comparePgCpu1QualificationSummaries(summaries){
 check(Array.isArray(summaries)&&summaries.length===9&&summaries.every((s,i)=>s.cellId===specs[i].cellId&&s.seed===specs[i].seed&&s.rps===specs[i].rps&&typeof s.valid==='boolean'&&Array.isArray(s.issues)&&Array.isArray(s.flags)),'SUMMARY_ORDER');
 const byId=new Map(summaries.map(s=>[s.cellId,s])),contrasts=[],issues=summaries.flatMap(s=>s.issues.map(reason=>({cellId:s.cellId,reason}))),flags=summaries.flatMap(s=>s.flags);
 for(const seed of [82009,82037,82073])for(const rps of [64,256])for(const group of groups)for(const metric of metrics)for(const statistic of ['mean','p95']){
  const low=byId.get(`pgcpu1-qual-8-seed${seed}`),high=byId.get(`pgcpu1-qual-${rps}-seed${seed}`),baseline=low.statistics[group]?.[metric]?.[statistic],value=high.statistics[group]?.[metric]?.[statistic];
  const row={seed,rps,group,metric,statistic,baseline:finite(baseline)?baseline:null,value:finite(value)?value:null,evidenceValid:low.valid&&high.valid,difference:null,tolerance:null,pass:null,status:'unavailable'};
  if(finite(baseline)&&finite(value)){row.difference=value-baseline;row.tolerance=Math.max(statistic==='mean'?.5:1,(statistic==='mean'?.05:.1)*Math.abs(baseline));row.pass=Math.abs(row.difference)<=row.tolerance;row.status=row.pass?'pass':'fail';if(!row.pass)flags.push({kind:'stability',...row});}
  else issues.push({seed,rps,group,metric,statistic,reason:'MISSING_CONTRAST'});contrasts.push(row);
 }
 check(contrasts.length===108,'MATRIX_SIZE');
 return {format:'pgcpu1-nine-cell-analysis-v1',origin:'saved-evidence-source-engineering',classification:issues.length||summaries.some(s=>!s.valid)?'inconclusive':flags.length?'candidate_unsupported':'candidate_for_fresh_fitting_only',summaries,contrasts,issues,flags,diagnosticOnlyComparisons:contrasts.filter(r=>!r.evidenceValid).length,counts:{comparisons:108,passed:contrasts.filter(r=>r.status==='pass').length,failed:contrasts.filter(r=>r.status==='fail').length,unavailable:contrasts.filter(r=>r.status==='unavailable').length},acceptance:false,canFit:false,physicalEvidenceAccepted:false,physicalExecutionAuthorized:false,productionCalibrated:false,stage8Complete:false};
}
/** The method's dependence screen concerns queryElapsed: pooled chronological
 * acquisition order, per-client acquisition order, and paired client indices.
 * Local worker time is never subtracted from a parent or another worker clock. */
export function pgCpu1QualificationDependence(rows,cellId){
 check(Array.isArray(rows)&&rows.every(r=>['c0','c1'].includes(r.clientId)&&finite(r.queryElapsed)&&finite(r.reserveBeginMs)&&Number.isSafeInteger(r.requestId)&&r.requestId>0&&Number.isSafeInteger(r.sequence)&&r.sequence>0&&typeof r.clockDomain==='string')&&new Set(rows.map(r=>r.clockDomain)).size<=1,'DEPENDENCE_ROWS');
 const chronological=[...rows].sort((a,b)=>a.reserveBeginMs-b.reserveBeginMs||a.requestId-b.requestId),g={pooled:chronological,c0:rows.filter(r=>r.clientId==='c0').sort((a,b)=>a.sequence-b.sequence),c1:rows.filter(r=>r.clientId==='c1').sort((a,b)=>a.sequence-b.sequence)},correlations=[],issues=[],flags=[];
 for(const group of groups){const xs=g[group].map(r=>r.queryElapsed);correlations.push({sequence:group,lag:1,...pgCpu1Correlation(xs.slice(0,-1),xs.slice(1),group==='pooled'?399:199)});}
 const a=g.c0.map(r=>r.queryElapsed),b=g.c1.map(r=>r.queryElapsed);
 for(const lag of [-1,0,1]){const x=lag===-1?a.slice(1):a,y=lag===1?b.slice(1):b,n=Math.min(x.length,y.length);correlations.push({sequence:'c0/c1-index',lag,...pgCpu1Correlation(x.slice(0,n),y.slice(0,n),200)});}
 for(const r of correlations)if(r.status==='unavailable')issues.push(`DEPENDENCE_UNAVAILABLE:${r.sequence}:${r.lag}`);else if(Math.abs(r.r)>.2)flags.push({kind:'dependence',cellId,...r});
 return {correlations,issues,flags,ordering:'shared worker reserveBeginMs; requestId breaks ties; per-client sequence'};
}
function summarizeCell({artifactBytes,artifactSha256,registrationBytes,registrationSha256},expected,manifest,plan){
 const a=parse(artifactBytes,artifactSha256,128*1024*1024),r=parse(registrationBytes,registrationSha256,8*1024*1024);
 check(r.cellId===expected.cellId&&r.seed===expected.seed&&r.rps===expected.rps&&r.context?.runId===manifest.runId&&r.context.generation===expected.cellId&&r.manifestSha256===manifest.sourceManifestSha256&&JSON.stringify(r.plan)===JSON.stringify(plan.roots),'CELL_BINDING');
 const issues=[];let mapped=null,diagnostic=null;
 try{mapped=mapPgCpu1WindowedQualification({artifactBytes,artifactSha256,registrationBytes,registrationSha256});issues.push(...mapped.reasons);}catch(e){issues.push(e.message);diagnostic=diagnosticPgCpu1Spans(a,r);issues.push(...diagnostic.issues);}
 try{verifyPgCpu1SavedCell(a,r);}catch(e){issues.push(e.message);}
 const traces=new Map(a.worker.traces.map(t=>[t.rootId,t])),raw=new Map(a.raw.filter(x=>x.request.op==='query').map(x=>[x.request.payload.rootId,x]));
 const rows=diagnostic?diagnostic.rows:mapped.measuredRows.map(row=>({...row,reserveBeginMs:traces.get(row.rootId).reserveBeginMs,requestId:raw.get(row.rootId).request.requestId}));
 const dep=pgCpu1QualificationDependence(rows,r.cellId);issues.push(...dep.issues);
 return {...expected,valid:issues.length===0,issues,flags:dep.flags,statistics:diagnostic?diagnostic.statistics:mapped.statistics,diagnosticOnly:issues.length>0,correlations:dep.correlations,ordering:dep.ordering,completeMeasuredSpans:rows.length,retainedWarmupSpans:diagnostic?diagnostic.retainedWarmupSpans:mapped.rows.length-rows.length,clientOutcomes:mapped?.clientOutcomes??null,artifactSha256,registrationSha256,rowLineageSha256:pgCpu1Hash(JSON.stringify(rows)),acceptance:false,canFit:false};
}
/** Exact external manifest hash is mandatory. All provided cells are retained,
 * even when an earlier invalid cell makes later execution a protocol violation.
 * notExecuted is a report entry, never an instruction to collect/retry data. */
export function analyzePgCpu1NineCellQualification({manifestBytes,expectedManifestSha256,methodBytes,readBytes}){
 const summaries=[],globalIssues=[];let m=null,metadataValid=false;
 try{
  const method=parse(methodBytes,PGCPU1_PROPOSAL_SHA256,65536);check(method.qualification.cells.length===9&&method.qualification.cells.every((c,i)=>['cellId','seed','rps','repetition'].every(k=>c[k]===specs[i][k])),'METHOD_CELLS');
  m=parse(manifestBytes,expectedManifestSha256,1024*1024);check(m.format==='pgcpu1-nine-cell-analysis-manifest-v1'&&/^pgcpu1-[a-z0-9-]{1,70}$/.test(m.runId)&&m.methodSha256===PGCPU1_PROPOSAL_SHA256&&typeof m.sourceManifestSha256==='string'&&/^[a-f0-9]{64}$/.test(m.sourceManifestSha256)&&Array.isArray(m.cells)&&m.cells.length===9&&typeof readBytes==='function','MANIFEST');
  check(m.cells.every((c,i)=>c.cellId===specs[i].cellId&&c.seed===specs[i].seed&&c.rps===specs[i].rps&&c.repetition===specs[i].repetition),'CELL_ORDER');metadataValid=true;
 }catch(e){globalIssues.push({reason:e.message});}
 let invalidSeen=false;const paths=new Set();let bytesRead=0;
 for(let i=0;i<9;i++){
  const spec=specs[i];if(!metadataValid){summaries.push(blank(spec,'MANIFEST_UNAVAILABLE'));continue;}
  const c=m.cells[i];let summary;
  try{
   if(c.notExecuted===true){check(typeof c.reason==='string'&&c.reason.length>0&&!c.artifact&&!c.registration,'NOT_EXECUTED');summary=blank(spec,`NOT_EXECUTED:${c.reason}`);}
   else{
    const load=ref=>{check(ref&&typeof ref.path==='string'&&ref.path.length>0&&ref.path.length<=1024&&!/[\0\r\n]/.test(ref.path)&&!/(^|[\\/])\.env(?:[.\\/]|$)/i.test(ref.path)&&!paths.has(ref.path.toLowerCase()),'ARTIFACT_PATH');paths.add(ref.path.toLowerCase());const b=readBytes(ref.path);check(Buffer.isBuffer(b),'ARTIFACT_READ');bytesRead+=b.length;check(bytesRead<=1024*1024*1024,'CAMPAIGN_BYTE_CAP');return b;};
    const artifactBytes=load(c.artifact),registrationBytes=load(c.registration);
    summary=summarizeCell({artifactBytes,artifactSha256:c.artifact.sha256,registrationBytes,registrationSha256:c.registration.sha256},spec,m,plans[i]);
    if(invalidSeen){summary.issues.push('EXECUTED_AFTER_INVALID_CELL');summary.valid=false;summary.diagnosticOnly=true;}
   }
  }catch(e){summary=blank(spec,e.message);}
  summaries.push(summary);if(!summary.valid)invalidSeen=true;
 }
 const result=comparePgCpu1QualificationSummaries(summaries);result.issues.unshift(...globalIssues);if(globalIssues.length)result.classification='inconclusive';
 return {...result,manifestSha256:expectedManifestSha256,methodSha256:PGCPU1_PROPOSAL_SHA256,runId:m?.runId??null,bytesRead,limitations:['Descriptive saved-evidence checks, not confidence intervals or proof of independence','No physical measurement, execution authorization, fitting permission or production calibration is established','External source/runtime/exposure and owner-authorization review remains separate; no rerun or fitting is performed']};
}
