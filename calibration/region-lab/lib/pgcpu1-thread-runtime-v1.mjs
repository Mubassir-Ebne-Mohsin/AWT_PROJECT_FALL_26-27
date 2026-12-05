import {PgCpu1NativeEndpoint,bindPgCpu1NativeInventory} from './pgcpu1-native-codec-v1.mjs';
import {PgCpu1SqlEmitter} from './pgcpu1-sql-emitter-v1.mjs';
import {attachPgCpu1MessageEndpoint} from './pgcpu1-message-transport-v1.mjs';
import {createPgCpu1PowerDelegate} from './pgcpu1-power-port-v1.mjs';
import {pgCpu1LocalNanoseconds} from './pgcpu1-physical-clock-contract-v1.mjs';
const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_THREAD_${c}`);};
export function bootPgCpu1Thread({configuration,port,powerPort,readBytes,createClient,readMemory,nowNs,threadId,ownerPid}){
  const c=configuration;check(c&&['worker','sampler'].includes(c.context?.role)&&c.ownerPid===ownerPid&&Number.isSafeInteger(threadId)&&threadId>0&&c.expectedThreadId===threadId&&typeof nowNs==='function','BOOT');
  const inventory=bindPgCpu1NativeInventory({inventoryBytes:c.inventoryBytes,expectedSha256:c.inventorySha256,readBytes});let origin=null;const clockNs=()=>{const n=nowNs();if(origin===null)origin=n;return n;},capture=()=>pgCpu1LocalNanoseconds(origin,nowNs(),c.context.remoteDomain).localMs;
  const deadlines=new Map(),power=c.context.role==='sampler'?createPgCpu1PowerDelegate({port:powerPort,nonce:c.nonce,context:c.context}):null;
  const service=c.context.role==='worker'?new PgCpu1SqlEmitter({mode:'source-engineering',rootIds:c.rootIds,createClient}):{dispatch:async(op,p,meta)=>{
    check(op==='sample'&&Number.isSafeInteger(p.tick)&&p.tick>=0,'SAMPLE');const memoryCapturedMs=capture(),memory=readMemory();check(Number.isFinite(memory.availableMiB)&&Number.isSafeInteger(memory.logicalCpus),'MEMORY');
    const requestedMs=capture(),result=await power.request({requestId:meta.requestId,deadlineParentMs:deadlines.get(meta.requestId)}),observedMs=capture();
    check(result?.acPower==='Online'&&result.helperSha256===c.helperSha256&&result.proof?.rootExited===true&&result.proof.verified===true&&Array.isArray(result.proof.remainingPids)&&result.proof.remainingPids.length===0,'POWER');
    return {sample:{tick:p.tick,availableMiB:memory.availableMiB,logicalCpus:memory.logicalCpus,capturedRemoteMs:memoryCapturedMs},power:{helperSha256:c.helperSha256,queryId:meta.requestId,acPower:'Online',rootExited:true,verifiedEmpty:true,remainingPids:[],capturedRemoteMs:observedMs,captureSemantics:'remote result observation; parent native API enclosed by request/response',requestedRemoteMs:requestedMs},nativeEvidence:result};
  }};
  // NativeEndpoint timestamps and captures must share exactly one local origin.
  const endpoint=new PgCpu1NativeEndpoint({mode:'source-engineering',context:c.context,inventory,service,nowNs:clockNs});
  const wrapped={handle:request=>{deadlines.set(request.requestId,request.deadlineParentMs);return endpoint.handle(request).finally(()=>deadlines.delete(request.requestId));}};
  const server=attachPgCpu1MessageEndpoint({port,nonce:c.nonce,context:c.context,endpoint:wrapped});return {server,endpoint,service,power,ready:{type:'pgcpu1-thread-ready',nonce:c.nonce,threadId,ownerPid,role:c.context.role,generation:c.context.generation,scopeToken:c.context.scopeToken}};
}
