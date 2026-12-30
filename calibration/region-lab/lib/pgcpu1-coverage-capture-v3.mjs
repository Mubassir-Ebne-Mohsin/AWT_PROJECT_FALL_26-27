/** Sealed V2 evidence join. Injected bytes are engineering evidence, never OS authority. */
import {encodeAcquisitionDto as enc,decodeAcquisitionDto as dec,acquisitionHash as sha,fields,demand,qpc,pathKey} from './pgcpu1-acquisition-plan-v1.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';
import {assertAcquisitionJournalPlan} from './pgcpu1-acquisition-journal-v1.mjs';
import {compileTdhCatalogV2,decodeTdhPropertiesV2,bindDecodedParentEpochV2} from './pgcpu1-tdh-schema-v2.mjs';
import {reconcileCoverageGraphV2,inspectCoverageGraphV2} from './pgcpu1-descendants-v2.mjs';
import {validateActiveCapProofV3,assertActiveCapProofV3} from './pgcpu1-active-cap-proof-v3.mjs';
const captures=new WeakMap(),key=i=>i.pid+':'+i.creationFileTime,same=(a,b)=>enc(a).equals(enc(b));
function hexBytes(chunks,cap){
 demand(Array.isArray(chunks)&&chunks.length>0&&chunks.length<=64,'CAPTURE_HEX');let count=0;
 for(const s of chunks){demand(typeof s==='string'&&s.length>0&&s.length<=2048&&s.length%2===0&&/^[a-f0-9]+$/.test(s),'CAPTURE_HEX');count+=s.length/2;demand(count<=cap,'CAPTURE_PROPERTY_CAP');}
 return Buffer.concat(chunks.map(s=>Buffer.from(s,'hex')),count);
}
function verifyHistory(bytes,job,policySha256){
 demand(Buffer.isBuffer(bytes)&&sha(bytes)===job.limitHistorySha256,'CAPTURE_HISTORY_HASH');const h=dec(bytes,16384);
 fields(h,['format','policySha256','containerId','setCalls','before','after']);
 demand(h.format==='pgcpu1-job-limit-history-v2'&&h.policySha256===policySha256&&h.containerId===job.containerId&&Array.isArray(h.setCalls)&&h.setCalls.length===1,'CAPTURE_HISTORY_SCOPE');
 for(const x of [...h.setCalls,h.before,h.after]){fields(x,['qpc','flags','activeProcessLimit']);qpc(x.qpc);demand(x.flags===8200&&x.activeProcessLimit===job.activeProcessLimit,'CAPTURE_HISTORY_LIMIT');}
 demand(qpc(h.setCalls[0].qpc)<=qpc(h.before.qpc)&&h.before.qpc===job.beforeCreationQpc&&h.after.qpc===job.accountingQpc&&qpc(h.before.qpc)<=qpc(h.after.qpc),'CAPTURE_HISTORY_TIME');
}
export function createCoverageCaptureV3({policy,journal,catalogBytes,catalogSha256}){
 const p=inspectCoveragePolicyV2(policy);assertAcquisitionJournalPlan(journal,p.basePlan);
 const catalog=compileTdhCatalogV2({policy,catalogBytes,catalogSha256}),raw=[],records=[];
 let total=0,invalid=false,sealed=false,reason=null,rejected=null,result=null,sealRaw=null;
 const guard=()=>demand(!invalid&&!sealed,'CAPTURE_CLOSED');
 const fail=e=>{invalid=true;reason=String(e.message);throw e;};
 const api=Object.freeze({engineeringOnly:true,
  feed(bytes){try{guard();demand(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=16384&&total+bytes.length<=8388608&&records.length<8192,'CAPTURE_BUDGET');
   const copy=Buffer.from(bytes);raw.push(copy);total+=copy.length;
   const f=dec(copy);fields(f,['format','policySha256','sequence','header','metadataHex','propertiesHex']);
   demand(f.format==='pgcpu1-tdh-frame-v2'&&f.policySha256===p.policySha256&&f.sequence===records.length+1,'CAPTURE_FRAME_SCOPE');
   demand(f.propertiesHex&&Object.getPrototypeOf(f.propertiesHex)===Object.prototype&&Object.keys(f.propertiesHex).length<=6,'CAPTURE_PROPERTIES');
   const propertyBytes=Object.fromEntries(Object.entries(f.propertiesHex).map(([name,chunks])=>[name,hexBytes(chunks,8194)]));
   records.push(decodeTdhPropertiesV2({policy,catalog,header:f.header,metadataBytes:hexBytes(f.metadataHex,65536),propertyBytes}));
   return records.length;
  }catch(e){if(rejected===null&&Buffer.isBuffer(bytes))rejected=Buffer.from(bytes.subarray(0,Math.min(16384,8388608-total)));return fail(e);}},
  seal({graphBytes,graphSha256,limitBytes,limitSha256,histories,chronologyBytes,admissionBytes,admissionTraceBytes}){try{guard();sealed=true;
   demand(Buffer.isBuffer(graphBytes)&&Buffer.isBuffer(limitBytes)&&Array.isArray(histories)&&histories.every(Buffer.isBuffer)&&Buffer.isBuffer(chronologyBytes)&&Buffer.isBuffer(admissionBytes)&&Buffer.isBuffer(admissionTraceBytes),'CAPTURE_SEAL_BYTES');
   demand(total+chronologyBytes.length+admissionBytes.length+admissionTraceBytes.length+graphBytes.length+limitBytes.length+histories.reduce((n,b)=>n+b.length,0)<=8388608,'CAPTURE_SEAL_BUDGET');
   sealRaw={chronologyBytes:Buffer.from(chronologyBytes),admissionBytes:Buffer.from(admissionBytes),admissionTraceBytes:Buffer.from(admissionTraceBytes),graphBytes:Buffer.from(graphBytes),limitBytes:Buffer.from(limitBytes),histories:histories.map(b=>Buffer.from(b))};
   const graph=reconcileCoverageGraphV2({policy,journal,evidenceBytes:graphBytes,evidenceSha256:graphSha256}),g=inspectCoverageGraphV2(graph,policy);
   demand(g.traceSha256===sha(Buffer.concat(raw,total)),'CAPTURE_TRACE_JOIN');
   const proof=validateActiveCapProofV3({policy,graph,evidenceBytes:limitBytes,evidenceSha256:limitSha256,chronologyBytes,admissionBytes,admissionTraceBytes});assertActiveCapProofV3(proof,policy,graph);
   const limits=dec(limitBytes,262144);demand(Array.isArray(histories)&&histories.length===limits.jobs.length,'CAPTURE_HISTORIES');
   const used=new Set();for(const job of limits.jobs){const matches=histories.filter(b=>Buffer.isBuffer(b)&&sha(b)===job.limitHistorySha256);demand(matches.length===1&&!used.has(job.limitHistorySha256),'CAPTURE_HISTORY_UNIQUE');used.add(job.limitHistorySha256);verifyHistory(matches[0],job,p.policySha256);}
   const broker={identity:p.base.broker,birthQpc:limits.bootstrap.birthQpc,birthUncertaintyQpc:'0',exitQpc:limits.bootstrap.exitQpc,exitUncertaintyQpc:limits.bootstrap.exitUncertaintyQpc};
   const lifetimes=g.lifetimes.map(n=>({...n,birthUncertaintyQpc:n.birthUncertaintyQpc??'0',exitUncertaintyQpc:n.exitUncertaintyQpc??'0'}));
   const seen=new Set(),modules=[];const evidence=dec(graphBytes,8388608);
   for(const d of records){const n=lifetimes.find(x=>key(x.identity)===key(d));demand(n,'CAPTURE_UNKNOWN_IDENTITY');
    demand(qpc(d.qpc)-qpc(d.uncertaintyQpc)>=qpc(n.birthQpc)-qpc(n.birthUncertaintyQpc)&&qpc(d.qpc)+qpc(d.uncertaintyQpc)<=qpc(n.exitQpc)+qpc(n.exitUncertaintyQpc),'CAPTURE_EVENT_WINDOW');
    if(d.kind==='module'||d.kind==='unload'){demand(qpc(d.qpc)-qpc(d.uncertaintyQpc)>=qpc(n.birthQpc)+qpc(n.birthUncertaintyQpc)&&qpc(d.qpc)+qpc(d.uncertaintyQpc)<qpc(n.exitQpc)-qpc(n.exitUncertaintyQpc),'CAPTURE_MODULE_WINDOW');modules.push({...d,identity:n.identity});continue;}
    const tag=key(d)+':'+d.kind;demand(!seen.has(tag),'CAPTURE_EVENT_DUPLICATE');seen.add(tag);
    demand(d.qpc===(d.kind==='start'?n.birthQpc:n.exitQpc)&&d.uncertaintyQpc===(d.kind==='start'?n.birthUncertaintyQpc:n.exitUncertaintyQpc),'CAPTURE_TIME_JOIN');
    if(d.kind==='start'){
     const bound=bindDecodedParentEpochV2({decoded:d,policy,lifetimes:[broker,...lifetimes]});
     demand(same(bound.parentIdentity,n.parent??p.base.broker),'CAPTURE_PARENT_JOIN');
     const original=evidence.events.find(x=>x.kind==='start'&&key(x.identity)===key(d));
     if(original)demand(d.imagePath===original.imagePath&&d.commandLine===original.commandLine,'CAPTURE_COMMAND_JOIN');
     else{const profile=p.base.profiles.find(x=>x.id===n.role);demand(profile&&pathKey(d.imagePath)===pathKey(profile.path)&&sha(Buffer.from(d.commandLine,'utf8'))===profile.argumentsSha256,'CAPTURE_ROOT_COMMAND');}
    }
   }
   demand(seen.size===lifetimes.length*2,'CAPTURE_MISSING_EVENTS');
   result={policy,graph,proof,accounting:g.accounting.map(x=>({...x})),modules,traceSha256:g.traceSha256,graphSha256,limitSha256};captures.set(api,result);
   return Object.freeze({metadataConsistent:true,traceSha256:g.traceSha256,processEvents:seen.size,moduleEvents:modules.length,complete:false,nativePending:true,physicalQualified:false});
  }catch(e){return fail(e);}},
  snapshot(){return {invalid,sealed,reason,frames:records.length,bytes:total,retainedFrames:raw.length,rejectedFrame:rejected?Buffer.from(rejected):null,metadataConsistent:!!result&&!invalid,complete:false,nativePending:true,physicalQualified:false};},
  raw(){return raw.map(b=>Buffer.from(b));},
  sealEvidence(){return sealRaw?{chronologyBytes:Buffer.from(sealRaw.chronologyBytes),admissionBytes:Buffer.from(sealRaw.admissionBytes),admissionTraceBytes:Buffer.from(sealRaw.admissionTraceBytes),graphBytes:Buffer.from(sealRaw.graphBytes),limitBytes:Buffer.from(sealRaw.limitBytes),histories:sealRaw.histories.map(b=>Buffer.from(b))}:null;}
 });return api;
}
/** Final accounting projection only. Not a live lease or execution grant. */
export function coverageAccountingV3({capture,policy,containerId}){
 const s=captures.get(capture);demand(s&&s.policy===policy&&!capture.snapshot().invalid,'CAPTURE_PRIVATE_SEAL');assertActiveCapProofV3(s.proof,policy,s.graph);
 const row=s.accounting.find(x=>x.containerId===containerId);demand(row,'CAPTURE_ACCOUNTING_SCOPE');
 return Object.freeze({...row,activeProcessLimitViolations:0,proofKind:'strict-lifetime-total-below-immutable-cap',traceSha256:s.traceSha256,graphSha256:s.graphSha256,limitSha256:s.limitSha256,engineeringOnly:true,complete:false,nativePending:true,physicalQualified:false});
}
