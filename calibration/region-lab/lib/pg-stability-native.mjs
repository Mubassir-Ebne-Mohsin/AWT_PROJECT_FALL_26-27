import fs from 'node:fs';import path from 'node:path';import net from 'node:net';import os from 'node:os';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
import {workspace,repository} from './protocol.mjs';import {ensure,PG_STABILITY_SHA} from './pg-stability-core.mjs';
const exec=promisify(execFile);export const PG_BIN='C:/Program Files/PostgreSQL/17/bin';
export const PG_DATABASE=Object.freeze({host:'127.0.0.1',port:55470,user:'sf_pgdiag',database:'sf_pgdiag_r1'});
const scrub=()=>Object.fromEntries(['TEMP','TMP','SystemRoot'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
export const fileHash=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export async function readHost(){
 const host={availableMiB:os.freemem()/1048576,logicalCpus:os.availableParallelism?.()??os.cpus().length,acPower:null,platform:process.platform,node:process.version,osRelease:os.release()};
 if(process.platform==='win32')try{const {stdout}=await exec(path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command','Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()'],{windowsHide:true,timeout:5000,maxBuffer:1024});host.acPower=/^online$/i.test(stdout.trim())?true:/^offline$/i.test(stdout.trim())?false:null;}catch{host.acPower=null;}
 return host;
}
export function diagnosticSources(){
 const folder=path.join(workspace,'lib');const names=fs.readdirSync(folder).filter(n=>n.startsWith('pg-stability-')&&n.endsWith('.mjs')).map(n=>path.join(folder,n));
 names.push(path.join(workspace,'postgres-stability.mjs'),path.join(workspace,'postgres-stability-r1.proposed.json'),path.join(folder,'protocol.mjs'),path.join(folder,'collector.mjs'));
 return Object.fromEntries(names.sort().map(f=>[path.relative(repository,f).replaceAll('\\','/'),fileHash(f)]));
}
export async function nativeRuntime(){
 for(const n of['initdb.exe','postgres.exe','pg_ctl.exe','createdb.exe'])ensure(fs.existsSync(path.join(PG_BIN,n)),'POSTGRES_BINARIES_UNAVAILABLE');
 const require=createRequire(path.join(repository,'nest-boilerplate/nest-boilerplate/package.json')),pgPath=fs.realpathSync(require.resolve('pg/package.json')),pgRequire=createRequire(pgPath),poolIndex=pgRequire.resolve('pg-pool');
 const {stdout}=await exec(path.join(PG_BIN,'postgres.exe'),['--version'],{env:scrub(),windowsHide:true,timeout:5000,maxBuffer:2048});
 return{node:process.version,pg:JSON.parse(fs.readFileSync(pgPath)).version,pgPool:JSON.parse(fs.readFileSync(path.join(path.dirname(poolIndex),'package.json'))).version,postgres:stdout.trim(),binaries:Object.fromEntries(['initdb.exe','postgres.exe','pg_ctl.exe','createdb.exe'].map(n=>[n,fileHash(path.join(PG_BIN,n))])),nodeBinary:fileHash(process.execPath)};
}
export async function portFree(){return new Promise(resolve=>{const server=net.createServer();server.once('error',()=>resolve(false));server.listen(55470,'127.0.0.1',()=>server.close(()=>resolve(true)));});}
export function ownedRuntimeDirectory(root,runId){ensure(/^pg-stability-[a-z0-9-]{1,45}$/.test(runId),'RUN_ID');fs.mkdirSync(root,{recursive:true});const real=fs.realpathSync(root),dir=path.resolve(real,runId);ensure(dir.startsWith(real+path.sep),'DIRECTORY_ESCAPE');return dir;}
export async function startPgDiagnosticCluster(runId,permit){
 ensure(permit?.proposalSha256===PG_STABILITY_SHA&&permit.measurementExecution==='explicitly_authorized','NATIVE_MEASUREMENT_AUTHORIZATION');
 const base=path.join(workspace,'.runtime','pg-stability');fs.mkdirSync(base,{recursive:true});ensure(fs.realpathSync(base).toLowerCase().startsWith(fs.realpathSync(workspace).toLowerCase()+path.sep),'RUNTIME_LINK_ESCAPE');
 const dir=ownedRuntimeDirectory(base,runId);ensure(!fs.existsSync(dir),'RUNTIME_ALREADY_EXISTS');ensure(await portFree(),'DIAGNOSTIC_PORT_OCCUPIED');
 fs.mkdirSync(dir);const data=path.join(dir,'data'),marker=path.join(dir,'ownership.json');const run=(name,args,timeout)=>exec(path.join(PG_BIN,name),args,{env:scrub(),windowsHide:true,timeout,maxBuffer:4*1024*1024});
 const owner={kind:'pg-stability-r1-disposable',runId,data,database:PG_DATABASE};
 const stop=async()=>{
  ensure(fs.existsSync(marker)&&JSON.stringify(JSON.parse(fs.readFileSync(marker)))===JSON.stringify(owner),'CLUSTER_OWNERSHIP');
  ensure(fs.realpathSync(data).toLowerCase().startsWith(fs.realpathSync(dir).toLowerCase()+path.sep),'DATA_LINK_ESCAPE');
  if(fs.existsSync(path.join(data,'postmaster.pid'))){try{await run('pg_ctl.exe',['-D',data,'-m','fast','-w','-t','2','stop'],2500);}catch{await run('pg_ctl.exe',['-D',data,'-m','immediate','-w','-t','1','stop'],2000);}}
  ensure(await portFree(),'OWNED_CLUSTER_LISTENER_REMAINS');return{stopped:true,listenerAbsent:true};
 };
 try{
  await run('initdb.exe',['-D',data,'-U','sf_pgdiag','--auth-host=trust','--auth-local=trust','-E','UTF8','--no-locale'],30000);
  fs.writeFileSync(marker,JSON.stringify(owner),{flag:'wx'});
  await run('pg_ctl.exe',['-D',data,'-o','-h 127.0.0.1 -p 55470 -c shared_buffers=16MB -c max_connections=16','-l',path.join(dir,'server.log'),'-w','-t','8','start'],10000);
  await run('createdb.exe',['-h','127.0.0.1','-p','55470','-U','sf_pgdiag','--maintenance-db=postgres','sf_pgdiag_r1'],5000);
  return{config:PG_DATABASE,stop};
 }catch(error){if(fs.existsSync(marker))try{await stop();}catch{throw new Error('PG_STABILITY_START_AND_CLEANUP_FAILED');}throw new Error('PG_STABILITY_CLUSTER_START_FAILED');}
}
