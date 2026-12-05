import {Worker} from 'node:worker_threads';
import {BOUNDS,getLP1ConsumedContext,RUN} from './timing-r2-lp1-native-binding.mjs';
export function boundedEvidenceWorker(data,{WorkerClass=Worker,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 return new Promise(resolve=>{
  let worker,timer,settled=false;
  const finish=async result=>{if(settled)return;settled=true;clearTimer(timer);if(worker)await worker.terminate().catch(()=>{});resolve(result);};
  try{worker=new WorkerClass(new URL('./timing-r2-lp1-native-persist-worker.mjs',import.meta.url),{workerData:data,resourceLimits:{maxOldGenerationSizeMb:96}});timer=setTimer(()=>{void finish({verified:false,error:'LP1_PERSISTENCE_TIMEOUT'});},BOUNDS.persistenceMs);worker.once('message',r=>{void finish(r);});worker.once('error',e=>{void finish({verified:false,error:e.message});});worker.once('exit',code=>{void finish({verified:false,error:'LP1_PERSISTENCE_EXIT:'+code});});}catch(e){void finish({verified:false,error:e.message});}
 });
}
export function summarizeLP1(phase){
 let outcome;
 if(phase?.cleanupProof?.cleanupComplete!==true||phase?.cleanupProof?.unresolvedContainers!==0)outcome='FAILED_UNRESOLVED_OWNERSHIP';
 else if(phase.hostGateBlocked||phase.samples?.some(s=>s.acPower!==true||s.reasons?.some(r=>['memory','cpu','power'].includes(r))))outcome='INCOMPLETE_HOST_GATE';
 else outcome=phase.observation?.classification?.classification??'INVALID_OBSERVATION';
 return {outcome,stage8Accepted:false,stageBPassed:false,originalFailureResolved:false,abortedReason:phase?.abortedReason??null,cleanupProof:phase?.cleanupProof??null,completedCount:phase?.completedCount??0};
}
export async function persistLP1(binding,phase,broker){
 const c=getLP1ConsumedContext(binding);
 const capture={format:'stressforge-lp1-native-raw-v1',capturedBytes:broker?.lpBytes??0,droppedBytes:broker?.lp1DroppedBytes??0,uncountableChunks:broker?.lp1UncountableChunks??0,sampleBindings:broker?.lpSamples??[],normalizedProofs:broker?.lpNormalizedProofs.map(x=>({reqId:x.reqId,jobId:x.jobId,rejected:x.rejected,proof:x.proof}))??[],fault:broker?.lpFault??null,stopReason:broker?.lpStop??null,wire:broker?.rawWire()??[],clockDomain:'parent-monotonic-performance-now',timeOrigin:c.timeOrigin,transport:broker?.lp1TransportProvenance??null};
 const summary={...summarizeLP1(phase),packetSha256:c.packetHash,runId:RUN,testOnly:c.testOnly};
 return boundedEvidenceWorker({mode:'write',output:c.output,phase,capture,summary,packetHash:c.packetHash,runId:RUN});
}
