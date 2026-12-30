/** Engineering candidate only; not wired into any physical worker or campaign. */
import {ensure,finite,loadPacket} from './pg-stability-core.mjs';
/** Instrument an injected Pool. Tests use a deterministic fake, never a live database. */
export class PgDiagnosticPool {
 constructor({pool,cell,runId,generation,now,emit,packet=loadPacket()}){
  ensure(pool&&packet.workload.order.some(c=>JSON.stringify(c)===JSON.stringify(cell))&&/^[a-z0-9-]{1,64}$/.test(runId)&&typeof generation==='string'&&generation&&typeof now==='function'&&typeof emit==='function','POOL_CONFIG');
  Object.assign(this,{pool,cell,runId,generation,now,emit,packet});this.connections=new WeakMap();this.nextConnection=0;this.active=new Map();this.seen=new Set();this.closing=false;this.admittedPeak=0;this.poolErrors=[];this.phase='prewarm';this.lastClock=0;
  pool.on('connect',client=>{this.info(client);this.event('connect',client);});
  pool.on('remove',client=>this.event('remove',client));
  pool.on('error',()=>{this.poolErrors.push('POOL_ERROR');this.emit({type:'pool-error'});});
  pool.on('acquire',client=>{const info=this.info(client);info.acquiredAt=this.clock();info.sequence++;this.event('acquire',client,info.acquiredAt);});
  pool.on('release',(_error,client)=>this.event('release',client));
 }
 clock(){const t=this.now();ensure(finite(t)&&t>=this.lastClock,'WORKER_CLOCK');this.lastClock=t;return t;}
 info(client){let x=this.connections.get(client);if(!x){x={id:'c'+(++this.nextConnection),sequence:0};this.connections.set(client,x);}return x;}
 event(type,client,atWorker=this.clock()){const x=this.info(client);this.emit({type,workerGeneration:this.generation,phase:this.phase,connectionId:x.id,acquisitionSequence:x.sequence,atWorker,idleCount:this.pool.idleCount??0,waitingCount:this.pool.waitingCount??0});}
 async prewarm(){
  ensure(this.phase==='prewarm'&&!this.closing,'PREWARM_STATE');const held=[];
  try{const results=await Promise.allSettled([this.pool.connect(),this.pool.connect()]);for(const r of results)if(r.status==='fulfilled')held.push(r.value);ensure(held.length===2&&held[0]!==held[1],'TWO_PREWARM_CLIENTS');const queries=await Promise.allSettled(held.map(c=>c.query('SELECT 1')));ensure(queries.every(q=>q.status==='fulfilled'),'PREWARM_QUERY_FAILURE');return{queryCount:2,connectionIds:held.map(c=>this.info(c).id)};}
  finally{for(const client of held)client.release();this.phase='collection';}
 }
 accept(job){
  ensure(job&&Number.isSafeInteger(job.rootId)&&job.rootId>=0&&job.rootId<50000&&job.jobId===`r${job.rootId}`&&!this.seen.has(job.rootId),'JOB_IDENTITY');this.seen.add(job.rootId);
  if(this.closing||this.active.size>=130){this.emit({type:'rejected',rootId:job.rootId,reason:this.closing?'closing':'queue_full'});return false;}
  const task=Promise.resolve().then(()=>this.execute(job)).catch(()=>this.emit({type:'recording-failure'})).finally(()=>this.active.delete(job.rootId));this.active.set(job.rootId,task);this.admittedPeak=Math.max(this.admittedPeak,this.active.size);this.emit({type:'admitted',rootId:job.rootId});return true;
 }
 async execute(job){
  const record={runId:this.runId,cellId:this.cell.cellId,rootId:job.rootId,jobId:job.jobId,workerGeneration:this.generation,receivedWorker:this.clock(),outcome:'failed'};let client;
  try{
   record.acquireBeginWorker=this.clock();client=await this.pool.connect();const info=this.info(client);record.connectionId=info.id;record.acquisitionSequence=info.sequence;record.poolAcquireEventWorker=info.acquiredAt;record.acquireEndWorker=this.clock();
   ensure(finite(info.acquiredAt)&&info.acquiredAt>=record.acquireBeginWorker&&info.acquiredAt<=record.acquireEndWorker,'ACQUISITION_EVENT');
   record.queryBeginWorker=this.clock();const query=this.packet.workload.queries[this.cell.query];await client.query(query.sql,query.parameters);record.queryEndWorker=this.clock();record.outcome='success';
  }catch{record.error='QUERY_OR_ACQUISITION_FAILED';}
  finally{
   if(client){record.releaseBeginWorker=this.clock();try{client.release();}catch{record.outcome='failed';record.error='RELEASE_FAILED';}record.releaseEndWorker=this.clock();}
   this.emit({type:'query-terminal',record});
  }
 }
 async close(){this.closing=true;await Promise.allSettled([...this.active.values()]);await this.pool.end();return{openJobs:this.active.size,poolErrors:[...this.poolErrors],admittedPeak:this.admittedPeak,workerClockEnd:this.clock()};}
}
