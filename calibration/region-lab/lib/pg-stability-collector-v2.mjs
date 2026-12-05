import {performance} from 'node:perf_hooks';
import {Worker} from 'node:worker_threads';
import {ensure,gate,loadPacket,PG_STABILITY_SHA,requirePlan,finite} from './pg-stability-core.mjs';
export class PgWorkerEndpoint {
 constructor({cell,runId,database,authorization}){this.options={cell,runId,database,authorization,generation:'worker-generation-1'};this.synthetic=false;this.waiters=new Map();this.closed=false;}
 wait(type,timeout=5000){ensure(!this.waiters.has(type),'DUPLICATE_WORKER_WAITER');return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.waiters.delete(type);reject(new Error('WORKER_'+type+'_TIMEOUT'));},timeout);this.waiters.set(type,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});});}
 async start(){
  const ready=this.wait('ready',60000);const env={};for(const k of['TEMP','TMP','SystemRoot'])if(process.env[k])env[k]=process.env[k];
  this.worker=new Worker(new URL('./pg-stability-worker-v2.mjs',import.meta.url),{workerData:this.options,env,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:192,maxYoungGenerationSizeMb:16,stackSizeMb:1}});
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

export {collectPgCell} from './pg-stability-collector.mjs';
