/** Imported by a dedicated Worker; no driver is imported before observation. */
import {fileURLToPath} from 'node:url';
import {parentPort,workerData,threadId} from 'node:worker_threads';
import {createPgCpu1ChildObservationGrant,verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {attachNativeRuntimeThreadServerV1} from './pgcpu1-runtime-thread-channel-v1.mjs';
import {bootPgCpu1ObservedEntry} from './pgcpu1-early-entry-v1.mjs';
export async function activatePgCpu1ObservedRuntimeThreadV3({message,role,ownerPid,threadId,workerNonce,grantFactory=createPgCpu1ChildObservationGrant,boot=bootPgCpu1ObservedEntry,attachRuntime=attachNativeRuntimeThreadServerV1,forward}){
 if(message?.type!=='pgcpu1-activate'||message.nonce!==workerNonce||!message.observationPort||!message.runtimeThreadPort||!message.observationIdentity)throw Error('PGCPU1_EARLY_THREAD_ACTIVATION');
 const identity=message.observationIdentity;if(identity.pid!==ownerPid||identity.threadId!==threadId||identity.nonce!==workerNonce||identity.role!==(role==='worker'?'sql-worker':'resource-worker'))throw Error('PGCPU1_EARLY_THREAD_IDENTITY');
 const grant=grantFactory({ticket:message.ticket,ownerPid,threadId,role,nonce:workerNonce,revocationBuffer:message.revocationBuffer});
 const authorized=verifyPgCpu1ObservationGrant(grant);if(!authorized.testOnly&&authorized.loaders[role].bootstrap.absolutePath.toLowerCase()!==fileURLToPath(import.meta.url).toLowerCase())throw Error('PGCPU1_EARLY_THREAD_BOOTSTRAP_PIN');if(!authorized.testOnly&&(grantFactory!==createPgCpu1ChildObservationGrant||boot!==bootPgCpu1ObservedEntry||attachRuntime!==attachNativeRuntimeThreadServerV1))throw Error('PGCPU1_EARLY_THREAD_OVERRIDE');
 let runtime=null,handle=null;try{runtime=attachRuntime({observationGrant:grant,ticket:message.ticket,ownerPid,role,nonce:workerNonce,identity,port:message.runtimeThreadPort});handle=await boot({grant,role,identity,port:message.observationPort});}catch(e){runtime?.close();message.runtimeThreadPort?.close();throw e;}
 try{forward(message);return {...handle,close(){try{runtime.close();}finally{handle.close();}}};}catch(e){try{runtime.close();}finally{handle.close();}throw e;}
}
if(parentPort)parentPort.once('message',m=>{void activatePgCpu1ObservedRuntimeThreadV3({message:m,role:workerData.context?.role,workerNonce:workerData.nonce,ownerPid:process.pid,threadId,forward:value=>parentPort.emit('message',value)}).catch(()=>{m?.runtimeThreadPort?.close();m?.observationPort?.close();throw Error('PGCPU1_EARLY_THREAD_BOOT_FAILED');});});
