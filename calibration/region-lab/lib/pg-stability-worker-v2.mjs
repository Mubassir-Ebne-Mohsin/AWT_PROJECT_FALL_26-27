import {parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {createRequire} from 'node:module';
import {PgDiagnosticPool} from './pg-stability-pool-v2.mjs';
import {ensure,PG_STABILITY_SHA,loadPacket} from './pg-stability-core.mjs';
ensure(parentPort&&workerData?.authorization?.proposalSha256===PG_STABILITY_SHA&&workerData.authorization.measurementExecution==='explicitly_authorized','WORKER_MEASUREMENT_AUTHORIZATION');
const config=workerData.database;
ensure(config?.host==='127.0.0.1'&&config.port===55470&&/^sf_pgdiag_[a-z0-9_]+$/.test(config.database)&&config.user==='sf_pgdiag','DISPOSABLE_DATABASE_ONLY');
const require=createRequire(new URL('../../../nest-boilerplate/nest-boilerplate/package.json',import.meta.url));
const {Pool}=require('pg');const pool=new Pool({host:'127.0.0.1',port:55470,database:config.database,user:'sf_pgdiag',password:'',ssl:false,max:2,idleTimeoutMillis:1000,connectionTimeoutMillis:1500,query_timeout:3000,statement_timeout:3000,application_name:'stressforge-pg-stability-r1',options:''});
let events=0,bytes=0,failure=false;const packet=loadPacket();
const emit=message=>{bytes+=Buffer.byteLength(JSON.stringify(message));events++;if(events>packet.transport.maxRecordsPerCell||bytes>packet.transport.maxRawBytesPerCell){if(!failure){failure=true;parentPort.postMessage({type:'recording-failure'});}return;}parentPort.postMessage(message);};
const instrument=new PgDiagnosticPool({pool,cell:workerData.cell,runId:workerData.runId,generation:workerData.generation,now:()=>performance.now(),emit});
try{const prewarm=await instrument.prewarm();parentPort.postMessage({type:'ready',prewarm,timeOrigin:performance.timeOrigin});}catch{parentPort.postMessage({type:'startup-failure'});await pool.end().catch(()=>{});parentPort.close();}
parentPort.on('message',message=>{
 if(message?.type==='begin')parentPort.postMessage({type:'begun'});
 else if(message?.type==='job'){try{instrument.accept(message.job);}catch{parentPort.postMessage({type:'recording-failure'});}}
 else if(message?.type==='memory')parentPort.postMessage({type:'memory',rssMiB:process.memoryUsage().rss/1048576});
 else if(message?.type==='close')instrument.close().then(value=>{parentPort.postMessage({type:'closed',...value});parentPort.close();}).catch(()=>{parentPort.postMessage({type:'cleanup-failure'});parentPort.close();});
});
