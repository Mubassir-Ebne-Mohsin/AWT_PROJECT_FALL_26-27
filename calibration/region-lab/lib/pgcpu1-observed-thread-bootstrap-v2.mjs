/** Imported by a dedicated Worker; no driver is imported before observation. */
import {fileURLToPath} from 'node:url';
import {parentPort,workerData,threadId} from 'node:worker_threads';
import {createPgCpu1ChildObservationGrant,verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {bootPgCpu1ObservedEntry} from './pgcpu1-early-entry-v1.mjs';
export async function activatePgCpu1ObservedThread({message,role,ownerPid,threadId,workerNonce,grantFactory=createPgCpu1ChildObservationGrant,boot=bootPgCpu1ObservedEntry,forward}){
 if(message?.type!=='pgcpu1-activate'||message.nonce!==workerNonce||!message.observationPort||!message.observationIdentity)throw Error('PGCPU1_EARLY_THREAD_ACTIVATION');
 const identity=message.observationIdentity;if(identity.pid!==ownerPid||identity.threadId!==threadId||identity.nonce!==workerNonce||identity.role!==(role==='worker'?'sql-worker':'resource-worker'))throw Error('PGCPU1_EARLY_THREAD_IDENTITY');
 const grant=grantFactory({ticket:message.ticket,ownerPid,threadId,role,nonce:workerNonce,revocationBuffer:message.revocationBuffer});
 const authorized=verifyPgCpu1ObservationGrant(grant);if(!authorized.testOnly&&authorized.loaders[role].bootstrap.absolutePath.toLowerCase()!==fileURLToPath(import.meta.url).toLowerCase())throw Error('PGCPU1_EARLY_THREAD_BOOTSTRAP_PIN');if(!authorized.testOnly&&(grantFactory!==createPgCpu1ChildObservationGrant||boot!==bootPgCpu1ObservedEntry))throw Error('PGCPU1_EARLY_THREAD_OVERRIDE');
 const handle=await boot({grant,role,identity,port:message.observationPort});
 try{forward(message);return handle;}catch(e){handle.close();throw e;}
}
if(parentPort)parentPort.once('message',m=>{void activatePgCpu1ObservedThread({message:m,role:workerData.context?.role,workerNonce:workerData.nonce,ownerPid:process.pid,threadId,forward:value=>parentPort.emit('message',value)}).catch(()=>{m?.observationPort?.close();throw Error('PGCPU1_EARLY_THREAD_BOOT_FAILED');});});
