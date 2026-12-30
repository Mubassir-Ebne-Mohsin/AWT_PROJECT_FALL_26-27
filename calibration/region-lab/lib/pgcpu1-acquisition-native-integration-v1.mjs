/** Versioned native-evidence receiver. No process/trace launch; producer remains separately gated. */
import {inspectAcquisitionPlan,decodeAcquisitionDto,encodeAcquisitionDto,acquisitionHash,fields,demand,validateContext,sameContext,isHash} from './pgcpu1-acquisition-plan-v1.mjs';
import {assertAcquisitionJournalPlan} from './pgcpu1-acquisition-journal-v1.mjs';
import {reconcileAcquisitionDescendants} from './pgcpu1-descendants-v1.mjs';
import {validateAcquisitionEmergencyProof,assertAcquisitionEmergencyProof} from './pgcpu1-emergency-proof-v2.mjs';
const equal=(a,b)=>encodeAcquisitionDto(a).equals(encodeAcquisitionDto(b));
export function createAcquisitionNativeReceiver({plan,journal,windowBytes,windowSha256}){
 const p=inspectAcquisitionPlan(plan);assertAcquisitionJournalPlan(journal,plan);demand(isHash(windowSha256)&&acquisitionHash(windowBytes)===windowSha256,'NATIVE_WINDOW_PIN');const window=decodeAcquisitionDto(windowBytes),frozenWindowBytes=Buffer.from(windowBytes);let consumed=false,failed=false,reason=null,retained=null;
 return Object.freeze({reconcile({rawBytes,rawSha256,graphBytes,graphSha256,proofBytes,proofSha256}){
  if(consumed){failed=true;reason='PGCPU1_ACQUISITION_NATIVE_ONCE';throw Error(reason);}consumed=true;
  try{
   const j=assertAcquisitionJournalPlan(journal,plan);demand([rawBytes,graphBytes,proofBytes].every(Buffer.isBuffer)&&rawBytes.length+graphBytes.length+proofBytes.length+windowBytes.length+j.bytes<=8388608,'NATIVE_GLOBAL_BYTES');
   retained={windowBytes:Buffer.from(frozenWindowBytes),rawBytes:Buffer.from(rawBytes),graphBytes:Buffer.from(graphBytes),proofBytes:Buffer.from(proofBytes)};
   demand(isHash(rawSha256)&&acquisitionHash(rawBytes)===rawSha256,'NATIVE_RAW_PIN');const raw=decodeAcquisitionDto(rawBytes,8388608);
   fields(raw,['format','context','planSha256','schemaSha256','events','rootLifetimes','emergencyFrames','accounting','emergencyAccounting','emergencyRecord','moduleEvents','source','sealQpc']);validateContext(raw.context);
   demand(raw.format==='pgcpu1-acquisition-native-records-v1'&&sameContext(raw.context,p.context)&&raw.planSha256===p.planSha256&&raw.schemaSha256===p.schemaSha256,'NATIVE_RAW_SCOPE');
   const graph=decodeAcquisitionDto(graphBytes,8388608),proof=decodeAcquisitionDto(proofBytes,131072);
   demand(graph.traceSha256===rawSha256&&proof.traceSha256===rawSha256,'NATIVE_TRACE_JOIN');
   for(const k of ['events','rootLifetimes','accounting','source','sealQpc'])demand(equal(graph[k],raw[k]),'NATIVE_GRAPH_PROJECTION');
   const {traceSha256:ignored,...proofBody}=proof;demand(equal(proofBody,raw.emergencyRecord),'NATIVE_PROOF_BODY');
   demand(equal(proof.emergencyFrames,raw.emergencyFrames)&&equal(proof.accounting,raw.emergencyAccounting),'NATIVE_PROOF_PROJECTION');
   demand(Array.isArray(raw.moduleEvents)&&raw.moduleEvents.length+raw.events.length+raw.emergencyFrames.length+j.sequence<=8192,'NATIVE_GLOBAL_EVENTS');
   demand(raw.events.filter(x=>x.kind==='start').length+j.roots.length+1<=1024,'NATIVE_GLOBAL_IMAGES');
   const descendants=reconcileAcquisitionDescendants({plan,journal,evidenceBytes:graphBytes,evidenceSha256:graphSha256});
   const emergency=validateAcquisitionEmergencyProof({plan,journal,descendants,window,proofBytes,proofSha256});assertAcquisitionEmergencyProof(emergency,plan,descendants);
   return Object.freeze({metadataConsistent:true,descendants,emergency,rawSha256,windowSha256,rawModulesRetained:raw.moduleEvents.length,complete:false,nativePending:true,physicalQualified:false,executionAuthorized:false});
  }catch(e){failed=true;reason=String(e.message);throw e;}
 },evidence(){return retained?Object.fromEntries(Object.entries(retained).map(([k,v])=>[k,Buffer.from(v)])):null;},snapshot(){return Object.freeze({consumed,failed,reason,retainedBytes:retained?Object.values(retained).reduce((n,b)=>n+b.length,0):0,complete:false,nativePending:true,physicalQualified:false});}});
}
