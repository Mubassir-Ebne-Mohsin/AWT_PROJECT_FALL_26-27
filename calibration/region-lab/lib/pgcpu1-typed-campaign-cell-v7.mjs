/** Versioned cell wiring v5; connects required-seal session v5, parent entry v4 and campaign v6. */
import {assertTypedCampaignSessionV7,createNativeTypedCampaignSessionV7} from './pgcpu1-typed-campaign-session-v7.mjs';
import {captureTypedCampaignRuntimeV6} from './pgcpu1-typed-campaign-result-v6.mjs';
import {runPgCpu1ObservedCampaignV8} from './pgcpu1-observed-campaign-v8.mjs';

const check=(v,c)=>{if(!v)throw Error('PGCPU1_TYPED_CELL_V7_'+c);};

export function createTypedCampaignCellV7({session,clock,binding,hardStopMs,createWorkload}){
 assertTypedCampaignSessionV7(session);check(Number.isFinite(hardStopMs)&&typeof createWorkload==='function','CONFIG');
 let workload=null,prepared=false,preparing=null;
 const runtimeHooks=Object.freeze({beforeExposure:o=>session.beforeExposure(o),afterDrain:o=>session.afterDrain(o),close:o=>session.close(o),snapshot:()=>session.snapshot()});
 return Object.freeze({
  binding,runtimeHooks,
  cluster:{
   prepare({deadlineParentMs}){
    check(!prepared,'PREPARE_ONCE');prepared=true;
    preparing=Promise.resolve().then(async()=>{
     await session.start({deadlineParentMs:Math.min(deadlineParentMs,clock.now()+5000),hardStopMs});
     const value=createWorkload({runtime:session,runtimeHooks,clock,parentEntry:session.parentEntry});
     check(value&&!value.then&&typeof value.cluster?.prepare==='function'&&typeof value.createLaunch==='function'&&typeof value.cleanup==='function','WORKLOAD');
     workload=value;return workload.cluster.prepare({deadlineParentMs});
    });
    return preparing;
   },
   get identity(){return workload?.cluster.identity;}
  },
  createLaunch(){
   check(workload,'NOT_PREPARED');
   const launch=workload.createLaunch();
   check(launch&&launch.now===clock.now&&launch.setTimer===clock.setTimer&&launch.clearTimer===clock.clearTimer,'CLOCK_TUPLE');
   return {...launch,runtimeHooks};
  },
  async cleanup({cutoffParentMs}){
   let okay=true;
   if(workload){
    let timer;
    try{
     const source=Promise.resolve(workload.cleanup({cutoffParentMs}));
     const result=await new Promise((resolve,reject)=>{
      source.then(resolve,reject);
      const left=cutoffParentMs-clock.now();
      if(left<=0)return reject(Error('PGCPU1_TYPED_CELL_V7_CLEANUP_DEADLINE'));
      timer=clock.setTimer(()=>reject(Error('PGCPU1_TYPED_CELL_V7_CLEANUP_TIMEOUT')),left);
     });
     okay=result.cleanupComplete===true&&clock.now()<cutoffParentMs;
    }catch{okay=false;}finally{if(timer!==undefined)clock.clearTimer(timer);}
   }
   return {cleanupComplete:okay,complete:false,physicalQualified:false};
  },
  capture:()=>captureTypedCampaignRuntimeV6(session),
  snapshot:()=>({runtime:session.snapshot(),workload:workload?.snapshot?.()??null,prepared})
 });
}

export function runPgCpu1TypedObservedCampaignV7({typedInputs,...options}){
 check(typeof typedInputs==='function'&&!Object.hasOwn(options,'createCell'),'FACTORY');
 return runPgCpu1ObservedCampaignV8({
  ...options,
  createCell:({permit,clock})=>{
   const inputs=typedInputs({permit,clock});check(inputs&&!inputs.then,'INPUTS');
   const session=createNativeTypedCampaignSessionV7({...inputs,sourceBinding:inputs.binding,executionPermit:permit,clock});
   return createTypedCampaignCellV7({
    session,clock,binding:inputs.binding,hardStopMs:inputs.hardStopMs,
    createWorkload:({parentEntry,runtime,runtimeHooks})=>{
     const fn=parentEntry.createTypedPgCpu1WorkloadV6;
     check(typeof fn==='function','WORKLOAD_ENTRY');
     return fn({executionPermit:permit,clock,runtime,runtimeHooks});
    }
   });
  }
 });
}
