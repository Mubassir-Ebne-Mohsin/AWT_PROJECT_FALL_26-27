import {decodeEvidenceDagV1,verifyEvidenceJsonRecipeV1} from './pgcpu1-evidence-dag-v1.mjs';
/** Private combined runtime/acquisition result v4 for typed session v5. Not native qualification or execution authority. */
import {assertTypedCampaignSessionV6} from './pgcpu1-typed-campaign-session-v6.mjs';
import {acquisitionHash as hash,sameContext} from './pgcpu1-acquisition-plan-v1.mjs';

const results=new WeakMap(),check=(v,c)=>{if(!v)throw Error('PGCPU1_TYPED_RESULT_V5_'+c);};

export function captureTypedCampaignRuntimeV5(session){
 const s=assertTypedCampaignSessionV6(session),capture=session.capture();
 const value={...capture,evidenceBytes:Buffer.from(capture.evidenceBytes)};
 results.set(value,{session,testOnly:s.testOnly,context:s.context,sha256:hash(value.evidenceBytes)});
 return value;
}

export function verifyTypedCampaignRuntimeV5({runtime,permit,artifact,cleanup}){
 const s=results.get(runtime);
 check(s&&(!permit.testOnly?!s.testOnly:true),'PRIVATE_RESULT');
 check(runtime.savedEvidenceConsistent===true&&runtime.metadataConsistent===true&&runtime.complete===false&&runtime.physicalQualified===false&&Buffer.isBuffer(runtime.evidenceBytes)&&runtime.evidenceBytes.length<=16777216&&hash(runtime.evidenceBytes)===s.sha256&&runtime.evidenceSha256===s.sha256,'BYTES');
 check(cleanup.complete===true,'CLEANUP_REQUIRED');
 const p=decodeEvidenceDagV1(runtime.evidenceBytes);
 check(p.format==='pgcpu1-typed-campaign-runtime-v5'&&sameContext(p.context,s.context)&&p.context.runId===permit.context.runId&&p.context.cellId===permit.cellId&&p.context.generation===permit.context.generation&&p.context.scopeToken===permit.context.scopeToken&&p.metadataConsistent===true&&p.cleanupComplete===true&&p.complete===false&&p.physicalQualified===false,'CONTEXT');
 check(p.cutoffParentMs===cleanup.cutoffParentMs&&p.exposureStartParentMs===artifact.exposureStartParentMs&&p.exposureEndParentMs===artifact.exposureEndParentMs&&p.exposureStartParentMs!==null&&p.exposureEndParentMs!==null,'WINDOW');
 const bytes=verifyEvidenceJsonRecipeV1(p.sourceRuntime);check(hash(bytes)===p.sourceRuntimeSha256,'RUNTIME_HASH');
 const data=JSON.parse(bytes);
 check(data.metadataConsistent===true&&data.complete===false&&data.physicalQualified===false&&sameContext(data.context,p.context),'RUNTIME_CONSISTENCY');
 check(p.acquisitionSealConsistent===true,'ACQUISITION_REQUIRED');
 const ab=verifyEvidenceJsonRecipeV1(p.sourceAcquisition);check(hash(ab)===p.sourceAcquisitionSha256,'ACQUISITION_HASH');
 const acquisition=JSON.parse(ab);
 check(acquisition.format==='pgcpu1-required-acquisition-evidence-v1'&&sameContext(acquisition.context,p.context)&&acquisition.cutoffParentMs===p.cutoffParentMs&&acquisition.metadataConsistent===true&&acquisition.seal?.metadataConsistent===true&&acquisition.complete===false&&acquisition.physicalQualified===false&&acquisition.boundSealInput&&acquisition.sources,'ACQUISITION_SCOPE');
 return {savedEvidenceConsistent:true,physicalQualificationAccepted:false,stage8Complete:false};
}
