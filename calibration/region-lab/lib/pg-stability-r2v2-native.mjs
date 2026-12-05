/** Additive abort-aware owned PostgreSQL startup; no native action at import. */
import fs from 'node:fs';import path from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {performance} from 'node:perf_hooks';
import {workspace} from './protocol.mjs';import {ensure,PG_STABILITY_SHA} from './pg-stability-core.mjs';
import {PG_BIN,PG_DATABASE,portFree,ownedRuntimeDirectory} from './pg-stability-native.mjs';
const exec=promisify(execFile),epoch=()=>performance.timeOrigin+performance.now();
export async function startPgDiagnosticClusterV2(runId,permit,{signal,cleanupDeadlineEpochMs=()=>null,onOwnedCluster=()=>{}}={}){
 ensure(permit?.proposalSha256===PG_STABILITY_SHA&&permit.measurementExecution==='explicitly_authorized','NATIVE_MEASUREMENT_AUTHORIZATION');
 const gate=()=>ensure(!signal?.aborted,'R2_CLUSTER_START_ABORTED');gate();
 const base=path.join(workspace,'.runtime','pg-stability');fs.mkdirSync(base,{recursive:true});ensure(fs.realpathSync(base).toLowerCase().startsWith(fs.realpathSync(workspace).toLowerCase()+path.sep),'RUNTIME_LINK_ESCAPE');
 const dir=ownedRuntimeDirectory(base,runId);ensure(!fs.existsSync(dir),'RUNTIME_ALREADY_EXISTS');ensure(await portFree(),'DIAGNOSTIC_PORT_OCCUPIED');gate();
 fs.mkdirSync(dir);const data=path.join(dir,'data'),marker=path.join(dir,'ownership.json'),owner={kind:'pg-stability-r2-correction-v2-disposable',runId,data,database:PG_DATABASE};fs.writeFileSync(marker,JSON.stringify(owner),{flag:'wx'});
 let active=null,closing=false,stopPromise=null,stopCutoff=null,startIssued=false,startupConfirmed=false;
 const env=Object.fromEntries(['TEMP','TMP','SystemRoot'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 const command=(name,args,timeout,{cleanup=false,cutoff=null}={})=>{
  if(!cleanup){gate();ensure(!closing,'R2_CLUSTER_START_FENCED');}const ms=cutoff===null?timeout:Math.min(timeout,Math.max(0,cutoff-epoch()));ensure(ms>0,'R2_CLUSTER_CLEANUP_DEADLINE');
  const pending=exec(path.join(PG_BIN,name),args,{env,windowsHide:true,timeout:Math.ceil(ms),maxBuffer:4*1024*1024,...(!cleanup&&signal?{signal}:{} )});
  if(!cleanup){active=pending;pending.finally(()=>{if(active===pending)active=null;}).catch(()=>{});}return pending;
 };
 const handle={config:PG_DATABASE,stop:opts=>{
  const requested=opts?.cleanupDeadlineEpochMs??cleanupDeadlineEpochMs()??epoch()+5000;
  if(stopCutoff!==null)ensure(requested===stopCutoff,'R2_CLUSTER_CUTOFF_IMMUTABLE');
  if(!stopPromise){stopCutoff=requested;closing=true;stopPromise=(async()=>{
   ensure(JSON.stringify(JSON.parse(fs.readFileSync(marker)))===JSON.stringify(owner),'CLUSTER_OWNERSHIP');
   if(active){let timer;try{await Promise.race([active.catch(()=>{}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('PG_CLUSTER_START_STILL_PENDING')),Math.max(0,stopCutoff-epoch()));})]);}finally{clearTimeout(timer);}}
   ensure(epoch()<stopCutoff,'R2_CLUSTER_CLEANUP_DEADLINE');
   if(fs.existsSync(data)){ensure(fs.realpathSync(data).toLowerCase().startsWith(fs.realpathSync(dir).toLowerCase()+path.sep),'DATA_LINK_ESCAPE');if(fs.existsSync(path.join(data,'postmaster.pid'))){try{await command('pg_ctl.exe',['-D',data,'-m','fast','-w','-t','2','stop'],2500,{cleanup:true,cutoff:stopCutoff});}catch{await command('pg_ctl.exe',['-D',data,'-m','immediate','-w','-t','1','stop'],2000,{cleanup:true,cutoff:stopCutoff});}}}
   ensure(!startIssued||startupConfirmed,'R2_CLUSTER_START_UNRESOLVED');
   ensure(epoch()<stopCutoff,'R2_CLUSTER_CLEANUP_DEADLINE');ensure(await portFree(),'OWNED_CLUSTER_LISTENER_REMAINS');ensure(epoch()<stopCutoff,'R2_CLUSTER_CLEANUP_DEADLINE');return{stopped:true,listenerAbsent:true,cleanupDeadlineEpochMs:stopCutoff};
  })();}return stopPromise;
 }};onOwnedCluster(handle);
 try{
  await command('initdb.exe',['-D',data,'-U','sf_pgdiag','--auth-host=trust','--auth-local=trust','-E','UTF8','--no-locale'],30000);gate();
  startIssued=true;await command('pg_ctl.exe',['-D',data,'-o','-h 127.0.0.1 -p 55470 -c shared_buffers=16MB -c max_connections=16','-l',path.join(dir,'server.log'),'-w','-t','8','start'],10000);startupConfirmed=true;gate();
  await command('createdb.exe',['-h','127.0.0.1','-p','55470','-U','sf_pgdiag','--maintenance-db=postgres','sf_pgdiag_r1'],5000);gate();return handle;
 }catch(error){error.ownedClusterRegistered=true;throw error;}
}
