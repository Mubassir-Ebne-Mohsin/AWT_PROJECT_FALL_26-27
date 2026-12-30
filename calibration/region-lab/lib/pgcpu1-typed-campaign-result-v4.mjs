/** Private combined runtime/acquisition result v4 for typed session v5. Not native qualification or execution authority. */
import {assertTypedCampaignSessionV5} from './pgcpu1-typed-campaign-session-v5.mjs';
import {acquisitionHash as hash,sameContext} from './pgcpu1-acquisition-plan-v1.mjs';

const results=new WeakMap(),check=(v,c)=>{if(!v)throw Error('PGCPU1_TYPED_RESULT_V4_'+c);};

export function captureTypedCampaignRuntimeV4(session){
 const s=assertTypedCampaignSessionV5(session),capture=session.capture();
 const value={...capture,evidenceBytes:Buffer.from(capture.evidenceBytes)};
 results.set(value,{session,testOnly:s.testOnly,context:s.context,sha256:hash(value.evidenceBytes)});
 return value;
}

export function verifyTypedCampaignRuntimeV4({runtime,permit,artifact,cleanup}){
 const s=results.get(runtime);
 check(s&&(!permit.testOnly?!s.testOnly:true),'PRIVATE_RESULT');
 check(runtime.savedEvidenceConsistent===true&&runtime.metadataConsistent===true&&runtime.complete===false&&runtime.physicalQualified===false&&Buffer.isBuffer(runtime.evidenceBytes)&&runtime.evidenceBytes.length<=16777216&&hash(runtime.evidenceBytes)===s.sha256&&runtime.evidenceSha256===s.sha256,'BYTES');
 check(cleanup.complete===true,'CLEANUP_REQUIRED');
 const p=JSON.parse(runtime.evidenceBytes);
 check(p.format==='pgcpu1-typed-campaign-runtime-v4'&&sameContext(p.context,s.context)&&p.context.runId===permit.context.runId&&p.context.cellId===permit.cellId&&p.context.generation===permit.context.generation&&p.context.scopeToken===permit.context.scopeToken&&p.metadataConsistent===true&&p.cleanupComplete===true&&p.complete===false&&p.physicalQualified===false,'CONTEXT');
 check(p.cutoffParentMs===cleanup.cutoffParentMs&&p.exposureStartParentMs===artifact.exposureStartParentMs&&p.exposureEndParentMs===artifact.exposureEndParentMs&&p.exposureStartParentMs!==null&&p.exposureEndParentMs!==null,'WINDOW');
 check(Array.isArray(p.sourceRuntimeBytes)&&p.sourceRuntimeBytes.length>0&&p.sourceRuntimeBytes.length<=8192&&p.sourceRuntimeBytes.every(x=>typeof x==='string'&&x.length>0&&x.length<=4096),'RUNTIME_CHUNKS');
 const encoded=p.sourceRuntimeBytes.join(''),bytes=Buffer.from(encoded,'base64');
 check(bytes.toString('base64')===encoded&&hash(bytes)===p.sourceRuntimeSha256,'RUNTIME_HASH');
 const data=JSON.parse(bytes);
 check(data.metadataConsistent===true&&data.complete===false&&data.physicalQualified===false&&sameContext(data.context,p.context),'RUNTIME_CONSISTENCY');
 check(p.acquisitionSealConsistent===true&&Array.isArray(p.sourceAcquisitionBytes)&&p.sourceAcquisitionBytes.length>0&&p.sourceAcquisitionBytes.length<=8192&&p.sourceAcquisitionBytes.every(x=>typeof x==='string'&&x.length>0&&x.length<=4096),'ACQUISITION_REQUIRED');
 const ae=p.sourceAcquisitionBytes.join(''),ab=Buffer.from(ae,'base64');
 check(ab.toString('base64')===ae&&ab.length<=16777216&&hash(ab)===p.sourceAcquisitionSha256,'ACQUISITION_HASH');
 const acquisition=JSON.parse(ab);
 check(acquisition.format==='pgcpu1-required-acquisition-evidence-v1'&&sameContext(acquisition.context,p.context)&&acquisition.cutoffParentMs===p.cutoffParentMs&&acquisition.metadataConsistent===true&&acquisition.seal?.metadataConsistent===true&&acquisition.complete===false&&acquisition.physicalQualified===false&&acquisition.boundSealInput&&acquisition.sources,'ACQUISITION_SCOPE');
 return {savedEvidenceConsistent:true,physicalQualificationAccepted:false,stage8Complete:false};
}
