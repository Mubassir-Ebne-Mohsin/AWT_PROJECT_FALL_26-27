/** Private source-only V2 coverage policy. Approval pins do not confer physical execution authority. */
import {inspectAcquisitionPlan,decodeAcquisitionDto as dec,encodeAcquisitionDto as enc,acquisitionHash as sha,fields,demand,isHash,isPath,pathKey,qpc} from './pgcpu1-acquisition-plan-v1.mjs';
export const COVERAGE_V2_SHA256='5af3b8e3e4ac57a785b7bdd75b6af534ba5b94bb65facf5b48b3360a15a19947';
const policies=new WeakMap();const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
export function compileCoveragePolicyV2({revisionBytes,basePlan,policyBytes}){
 demand(Buffer.isBuffer(revisionBytes)&&sha(revisionBytes)===COVERAGE_V2_SHA256,'V2_REVISION_PIN');const base=inspectAcquisitionPlan(basePlan),x=dec(policyBytes,131072);
 fields(x,['format','basePlanSha256','revisionSha256','trafficStartQpc','buildSha256','catalogSha256','preparationRules']);
 demand(x.format==='pgcpu1-preparation-policy-v2'&&x.basePlanSha256===base.planSha256&&x.revisionSha256===COVERAGE_V2_SHA256&&isHash(x.buildSha256)&&isHash(x.catalogSha256)&&x.catalogSha256===base.schemaSha256,'V2_POLICY');qpc(x.trafficStartQpc);
 demand(Array.isArray(x.preparationRules)&&x.preparationRules.length<=3&&new Set(x.preparationRules.map(r=>r.kind)).size===x.preparationRules.length,'V2_RULES');
 for(const r of x.preparationRules){fields(r,['kind','requiredByBuild','requirementEvidenceSha256','path','sha256','imageFileId','commands','maxInstances']);demand(['preparation-postgres','preparation-shell','initdb-reexec'].includes(r.kind)&&r.requiredByBuild===true&&isHash(r.requirementEvidenceSha256)&&isPath(r.path)&&isHash(r.sha256)&&typeof r.imageFileId==='string'&&r.imageFileId.length>0&&r.imageFileId.length<=128&&Number.isSafeInteger(r.maxInstances)&&r.maxInstances>0&&r.maxInstances<=1024,'V2_RULE');
  demand(Array.isArray(r.commands)&&r.commands.length>0&&r.commands.length<=256&&new Set(r.commands).size===r.commands.length&&r.commands.every(c=>typeof c==='string'&&c.length>0&&c.length<=4096&&!/[\0\r\n]/.test(c)),'V2_COMMANDS');
  const expected=r.kind==='preparation-postgres'?base.postgresImage:r.kind==='initdb-reexec'?base.profiles.find(p=>p.id==='initdb'):null;
  if(expected)demand(pathKey(r.path)===pathKey(expected.path)&&r.sha256===(expected.sha256??expected.imageSha256)&&r.imageFileId===expected.imageFileId,'V2_FIXED_IMAGE');
  else demand(/(?:^|[\\/])cmd\.exe$/i.test(r.path),'V2_FIXED_SHELL');
 }
 const state=freeze({basePlan,base,...x,policySha256:sha(policyBytes)}),token=Object.freeze({format:'pgcpu1-private-coverage-v2',policySha256:state.policySha256,revisionSha256:COVERAGE_V2_SHA256,complete:false,nativePending:true,executionAuthorized:false});policies.set(token,state);return token;
}
export function inspectCoveragePolicyV2(token){const s=policies.get(token);demand(s,'PRIVATE_COVERAGE_V2');return s;}
export function matchPreparationRuleV2(policy,event){const p=inspectCoveragePolicyV2(policy),matches=p.preparationRules.filter(r=>r.sha256===event.identity.imageSha256&&r.imageFileId===event.identity.imageFileId&&pathKey(r.path)===pathKey(event.imagePath)&&r.commands.includes(event.commandLine));demand(matches.length===1,'V2_PREPARATION_COMMAND');return matches[0];}
export const sameCoverageValue=(a,b)=>enc(a).equals(enc(b));
