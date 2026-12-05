import {performance} from 'node:perf_hooks';
import {Worker} from 'node:worker_threads';
import {ensure,gate,loadPacket,PG_STABILITY_SHA,requirePlan,finite} from './pg-stability-core.mjs';
export class PgWorkerEndpoint {
 constructor({cell,runId,database,authorization}){this.options={cell,runId,database,authorization,generation:'worker-generation-1'};this.synthetic=false;this.waiters=new Map();this.closed=false;}
 wait(type,timeout=5000){ensure(!this.waiters.has(type),'DUPLICATE_WORKER_WAITER');return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.waiters.delete(type);reject(new Error('WORKER_'+type+'_TIMEOUT'));},timeout);this.waiters.set(type,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});});}
 async start(){
  const ready=this.wait('ready',60000);const env={};for(const k of['TEMP','TMP','SystemRoot'])if(process.env[k])env[k]=process.env[k];
  this.worker=new Worker(new URL('./pg-stability-worker.mjs',import.meta.url),{workerData:this.options,env,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:192,maxYoungGenerationSizeMb:16,stackSizeMb:1}});
  this.worker.on('message',message=>{const waiter=this.waiters.get(message.type);if(waiter){this.waiters.delete(message.type);waiter.resolve(message);}else this.onMessage?.(message);});
  this.worker.on('error',()=>this.fail(new Error('WORKER_ERROR')));this.worker.on('exit',_code=>{this.exited=true;if(!this.closed||this.waiters.size>0)this.fail(new Error('WORKER_EXIT'));});return ready;
 }
 fail(error){for(const w of this.waiters.values())w.reject(error);this.waiters.clear();this.onMessage?.({type:'worker-error'});}
 async begin(){const reply=this.wait('begun');this.worker.postMessage({type:'begin'});return reply;}
 async memory(){const reply=this.wait('memory');this.worker.postMessage({type:'memory'});return reply;}
 send(job){this.worker.postMessage({type:'job',job});}
 async close(){const reply=this.wait('closed');this.closed=true;this.worker.postMessage({type:'close'});const result=await reply;await this.terminate();return result;}
 async terminate(){this.closed=true;for(const w of this.waiters.values())w.reject(new Error('WORKER_TERMINATED'));this.waiters.clear();if(this.worker&&!this.exited)await this.worker.terminate();this.exited=true;}
}
/** No physical endpoint can run under engineering approval or synthetic mode. */
export async function collectPgCell(plan,{endpoint,receipt,host,sampleHost,kind='physical',signal,packet=loadPacket(),now=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout}){
 requirePlan(plan,packet);ensure(!signal?.aborted,'ABORTED_BEFORE_START');ensure(kind==='physical'||kind==='synthetic','COLLECTION_KIND');
 if(kind==='synthetic')ensure(endpoint.synthetic===true,'SYNTHETIC_ENDPOINT_REQUIRED');else ensure(gate(receipt,host,{packet}).allowed,'MEASUREMENT_GATE');
 const timers=new Set();const later=(fn,ms)=>{const id=setTimer(()=>{timers.delete(id);fn();},Math.max(0,ms));timers.add(id);return id;};
 const raw={parentTimeOrigin:performance.timeOrigin,kind:kind==='synthetic'?'synthetic-pg-stability-r1':'physical-pg-stability-r1',proposalSha256:PG_STABILITY_SHA,runId:endpoint.options?.runId??'synthetic',workerGeneration:endpoint.options?.generation??'g1',cellId:plan.cell.cellId,planSha256:plan.sha256,clients:[],queries:[],admitted:[],events:[],memory:[],poolErrors:[],openJobs:null,cleanupComplete:false,outstandingPeak:0,admittedPeak:0,collectorFailure:null};
 let outstanding=0,active=0,done,aborted=false,bytes=0,monitoring=true,anchor;
 const finish=()=>done?.();const abort=reason=>{raw.collectorFailure??=reason;aborted=true;finish();};
 const bounded=message=>{bytes+=Buffer.byteLength(JSON.stringify(message));if(bytes>packet.transport.maxRawBytesPerCell||raw.events.length+raw.queries.length+raw.clients.length>=400000){abort('RAW_BUDGET');return false;}return true;};
 const terminal=(c,status)=>{if(c.status!=='pending')return;c.status=status;c.clientTerminalParent=now();outstanding=Math.max(0,outstanding-1);};
 endpoint.onMessage=message=>{
  if(!bounded(message))return;const c=raw.clients[message.rootId??message.record?.rootId];
  if(message.type==='admitted'){if(!c||raw.admitted.includes(c.id)){abort('ADMISSION_IDENTITY');return;}raw.admitted.push(c.id);active++;raw.admittedPeak=Math.max(raw.admittedPeak,active);}
  else if(message.type==='query-terminal'){if(!c){abort('FOREIGN_QUERY');return;}raw.queries.push({...message.record,doneParent:now()});active--;terminal(c,now()>=c.scheduledParent+1000?'timeout':message.record.outcome==='success'?'success':'error');}
  else if(message.type==='rejected'){if(!c)abort('FOREIGN_REJECTION');else terminal(c,message.reason==='queue_full'?'queue_full':'error');}
  else if(['pool-error','worker-error','recording-failure','startup-failure','cleanup-failure'].includes(message.type)){raw.poolErrors.push(message.type);abort(message.type);}
  else raw.events.push(message);
 };
 const onAbort=()=>{abort('CAMPAIGN_WATCHDOG');void endpoint.terminate();};signal?.addEventListener('abort',onAbort,{once:true});
 let closeResult;later(()=>{abort('CELL_WATCHDOG');void endpoint.terminate();},60000);
 try{
  const started=await endpoint.start();raw.prewarm=started.prewarm;raw.workerTimeOrigin=started.timeOrigin;
  const sent=now();await endpoint.begin();anchor=now();raw.anchorParent=anchor;raw.beginRoundTripMs=anchor-sent;if(raw.beginRoundTripMs>10)abort('BEGIN_CLOCK');
  raw.clients=plan.roots.map(r=>({id:r.id,scheduledParent:anchor+r.scheduledMs,sentParent:null,clientTerminalParent:null,status:'pending'}));
  const monitor=async()=>{if(!monitoring)return;try{const h=await sampleHost(),m=await endpoint.memory(),elapsedMs=now()-anchor;if(!monitoring)return;
   if(!finite(h.availableMiB)||h.availableMiB<1536||h.acPower===false||!finite(m.rssMiB))abort('RESOURCE_GATE');
   if(raw.memory.length&&elapsedMs-raw.memory.at(-1).elapsedMs>2000)abort('MEMORY_SAMPLE_GAP');
   raw.memory.push({elapsedMs,availableMiB:h.availableMiB,acPower:h.acPower,parentRssMiB:process.memoryUsage().rss/1048576,workerRssMiB:m.rssMiB});
  }catch{if(monitoring)abort('RESOURCE_SAMPLE_FAILED');}if(monitoring&&!aborted)later(()=>void monitor(),1000);};
  const waitCollection=new Promise(resolve=>{done=resolve;});
  void monitor();
  if(!aborted)for(const c of raw.clients){later(()=>{
   if(aborted){terminal(c,'not_sent');return;}if(outstanding>=1000||now()>c.scheduledParent+1000){terminal(c,'not_sent');abort('OUTSTANDING_OR_EXPIRED');return;}
   c.sentParent=now();outstanding++;raw.outstandingPeak=Math.max(raw.outstandingPeak,outstanding);
   if(c.sentParent-c.scheduledParent>50)abort('SEND_LATENESS');
   if(!aborted){endpoint.send({rootId:c.id,jobId:`r${c.id}`});later(()=>terminal(c,'timeout'),Math.max(0,c.scheduledParent+1000-now()));}
  },c.scheduledParent-now());}
  if(aborted)finish();else later(finish,18000-(now()-anchor));
  await waitCollection;
 }catch{abort('START_OR_COLLECTION_FAILED');}
 finally{
  monitoring=false;signal?.removeEventListener('abort',onAbort);for(const timer of timers)clearTimer(timer);timers.clear();
  for(const c of raw.clients)if(c.status==='pending')terminal(c,c.sentParent===null?'not_sent':'error');
  let timeout;try{closeResult=await Promise.race([endpoint.close(),new Promise((_,reject)=>{timeout=setTimer(()=>reject(new Error('CLEANUP_TIMEOUT')),5000);})]);raw.cleanupComplete=true;}catch{raw.collectorFailure??='CLEANUP_FAILED';}finally{if(timeout)clearTimer(timeout);await endpoint.terminate().catch(()=>{});}
  raw.endParent=now();raw.workerClockEnd=closeResult?.workerClockEnd??null;raw.openJobs=closeResult?.openJobs??null;raw.poolErrors.push(...closeResult?.poolErrors??[]);raw.admittedPeak=Math.max(raw.admittedPeak,closeResult?.admittedPeak??0);
 }
 return raw;
}
