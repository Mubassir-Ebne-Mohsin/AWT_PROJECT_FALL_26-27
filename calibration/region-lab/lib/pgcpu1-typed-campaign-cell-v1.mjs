/** Versioned campaign entry: typed acquisition is connected, runtime coverage is fail-closed. */
import {assertTypedCampaignSessionV1,createNativeTypedCampaignSessionV1} from './pgcpu1-typed-campaign-session-v1.mjs';
import {runPgCpu1ObservedCampaignV2} from './pgcpu1-observed-campaign-v2.mjs';
const check=(v,c)=>{if(!v)throw Error('PGCPU1_TYPED_CELL_'+c);};
export function createTypedCampaignCellV1({session,clock,binding}){
 assertTypedCampaignSessionV1(session);check(binding&&/^[a-f0-9]{64}$/.test(binding.manifestSha256)&&typeof clock?.now==='function','CONFIG');let prepared=false;
 const runtimeHooks=Object.freeze({beforeExposure:()=>session.beforeExposure(),close:options=>session.close(options),snapshot:()=>session.snapshot()});
 return Object.freeze({binding:structuredClone(binding),runtimeHooks,
  cluster:{async prepare({deadlineParentMs}){check(!prepared,'PREPARE_ONCE');prepared=true;await session.start({deadlineParentMs:Math.min(deadlineParentMs,clock.now()+5000),hardStopMs:deadlineParentMs});
   // This adapter must not create PostgreSQL or traffic with missing module/runtime coverage.
   throw Error('PGCPU1_TYPED_CELL_RUNTIME_COVERAGE_UNAVAILABLE');}},
  createLaunch(){throw Error('PGCPU1_TYPED_CELL_RUNTIME_COVERAGE_UNAVAILABLE');},
  async cleanup({cutoffParentMs}){const result=await session.close({deadlineParentMs:cutoffParentMs});return {cleanupComplete:result.closed===true,complete:false,physicalQualified:false};},
  capture:()=>session.capture(),snapshot:()=>session.snapshot()
 });
}
/** Trusted package factories remain source-pinned by the existing campaign authority. */
export function runPgCpu1TypedObservedCampaignV1({typedInputs,...options}){
 check(typeof typedInputs==='function'&&!Object.hasOwn(options,'createCell'),'FACTORY');
 return runPgCpu1ObservedCampaignV2({...options,createCell:({permit,clock})=>{
  const inputs=typedInputs({permit,clock});check(inputs&&!inputs.then,'SYNCHRONOUS_INPUTS');
  const session=createNativeTypedCampaignSessionV1({...inputs,executionPermit:permit,clock});
  return createTypedCampaignCellV1({session,clock,binding:inputs.binding});
 }});
}
