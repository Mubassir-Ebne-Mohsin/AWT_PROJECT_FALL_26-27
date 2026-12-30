/** Source-only admission metadata join; no OS-origin or execution authority. */
import {decodeAcquisitionDto as dec,encodeAcquisitionDto as enc,acquisitionHash as sha,fields,demand,qpc,validateIdentity,validateContext,sameContext} from './pgcpu1-acquisition-plan-v1.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';
import {inspectCoverageGraphV2} from './pgcpu1-descendants-v2.mjs';
export const BOOTSTRAP_CHRONOLOGY_V3_SHA256='adb5a0addd803b849b98b0b0333278e81289c9013420e6f6ae96cc100d49522d';
const same=(a,b)=>enc(a).equals(enc(b)),key=i=>i.pid+':'+i.creationFileTime;
export function verifyBootstrapAdmissionV3({policy,graph,limits,chronologyBytes,admissionBytes,admissionTraceBytes}){
 const p=inspectCoveragePolicyV2(policy),g=inspectCoverageGraphV2(graph,policy);
 demand(Buffer.isBuffer(chronologyBytes)&&sha(chronologyBytes)===BOOTSTRAP_CHRONOLOGY_V3_SHA256,'V3_CHRONOLOGY_PIN');
 demand(Buffer.isBuffer(admissionBytes)&&Buffer.isBuffer(admissionTraceBytes)&&limits.admissionSha256===sha(admissionBytes)&&limits.admissionTraceSha256===sha(admissionTraceBytes)&&limits.chronologySha256===BOOTSTRAP_CHRONOLOGY_V3_SHA256,'V3_ADMISSION_BYTES');
 const a=dec(admissionBytes,16384),t=dec(admissionTraceBytes,1048576);
 fields(a,['format','chronologySha256','policySha256','context','planSha256','identity','containerId','clockType','assignmentStartQpc','assignmentEndQpc','firstSnapshot']);validateIdentity(a.identity);validateContext(a.context);
 demand(a.format==='pgcpu1-bootstrap-admission-v3'&&a.clockType==='QPC'&&a.chronologySha256===BOOTSTRAP_CHRONOLOGY_V3_SHA256&&a.policySha256===p.policySha256&&sameContext(a.context,p.base.context)&&a.planSha256===g.planSha256&&same(a.identity,p.base.broker)&&a.containerId===p.base.broker.containerId,'V3_ADMISSION_SCOPE');
 fields(a.firstSnapshot,['startedQpc','completedQpc','totalProcesses','activeProcesses','totalTerminatedProcesses']);const first=a.firstSnapshot;
 demand(first.totalProcesses===1&&first.activeProcesses===1&&first.totalTerminatedProcesses===0,'V3_ADMISSION_FIRST_ACCOUNTING');
 const b=limits.bootstrap,job=limits.jobs.find(x=>x.kind==='bootstrap'),start=qpc(a.assignmentStartQpc),end=qpc(a.assignmentEndQpc),firstStart=qpc(first.startedQpc),firstEnd=qpc(first.completedQpc);
 demand(job&&qpc(b.birthQpc)<=qpc(job.beforeCreationQpc)&&qpc(job.beforeCreationQpc)<=start&&start<=end&&end<=firstStart&&firstStart<=firstEnd&&firstEnd<qpc(b.commandsFencedQpc),'V3_ADMISSION_ORDER');
 fields(t,['format','policySha256','planSha256','context','schemaSha256','scope','clockType','armedQpc','throughQpc','brokerBirth','source','children']);
 validateContext(t.context);
 demand(t.format==='pgcpu1-bootstrap-admission-trace-v3'&&t.policySha256===p.policySha256&&t.planSha256===g.planSha256&&sameContext(t.context,p.base.context)&&t.schemaSha256===g.schemaSha256&&t.scope==='broker-descendants-from-birth'&&t.clockType==='QPC','V3_ADMISSION_TRACE_SCOPE');
 fields(t.brokerBirth,['identity','qpc','uncertaintyQpc']);validateIdentity(t.brokerBirth.identity);const born=qpc(t.brokerBirth.qpc),bu=qpc(t.brokerBirth.uncertaintyQpc),armed=qpc(t.armedQpc),through=qpc(t.throughQpc);
 demand(same(t.brokerBirth.identity,p.base.broker)&&t.brokerBirth.qpc===b.birthQpc&&born>=bu&&armed<=born-bu&&born+bu<=qpc(job.beforeCreationQpc)&&through>=firstEnd&&through<qpc(b.commandsFencedQpc)&&through<=qpc(g.sealQpc),'V3_ADMISSION_TRACE_WINDOW');
 fields(t.source,['continuousFromArmed','controllerStopped','consumerEof','consumerClosed','eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','unknownEvents','unresolvedEvents','consumerStatus']);
 demand(['continuousFromArmed','controllerStopped','consumerEof','consumerClosed'].every(k=>t.source[k]===true)&&['eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','unknownEvents','unresolvedEvents','consumerStatus'].every(k=>t.source[k]===0),'V3_ADMISSION_TRACE_SOURCE');
 demand(Array.isArray(t.children)&&t.children.length<=1023,'V3_ADMISSION_CHILD_CAP');const seen=new Set();
 for(const c of t.children){fields(c,['identity','parent','qpc','uncertaintyQpc']);validateIdentity(c.identity);validateIdentity(c.parent);const n=g.lifetimes.find(x=>key(x.identity)===key(c.identity)),tick=qpc(c.qpc),u=qpc(c.uncertaintyQpc);
  demand(n&&!seen.has(key(c.identity))&&same(n.identity,c.identity)&&same(n.parent??p.base.broker,c.parent)&&c.qpc===n.birthQpc&&c.uncertaintyQpc===(n.birthUncertaintyQpc??'0'),'V3_ADMISSION_CHILD_JOIN');seen.add(key(c.identity));
  demand(tick>=u&&tick-u>=firstEnd&&tick+u<=through,'V3_ADMISSION_EARLY_CHILD');
 }
 for(const n of g.lifetimes){const tick=qpc(n.birthQpc),u=qpc(n.birthUncertaintyQpc??'0');demand(tick>=u&&tick-u>=firstEnd,'V3_ADMISSION_CHILD_BEFORE_SNAPSHOT');if(tick-u<=through)demand(tick+u<=through&&seen.has(key(n.identity)),'V3_ADMISSION_MISSING_CHILD');}
 return Object.freeze({assignmentStartQpc:a.assignmentStartQpc,assignmentEndQpc:a.assignmentEndQpc,firstCompletedQpc:first.completedQpc,admissionSha256:sha(admissionBytes),admissionTraceSha256:sha(admissionTraceBytes),metadataConsistent:true,complete:false,nativePending:true,physicalQualified:false});
}
