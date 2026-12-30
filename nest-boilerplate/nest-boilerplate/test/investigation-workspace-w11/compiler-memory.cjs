'use strict';
// Test/rehearsal-only process sampler. No application imports, credentials or network.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
function install({fsImpl=fs,pathImpl=path,osImpl=os,proc=process,interval=setInterval}={}){
 const root=pathImpl.resolve(__dirname,'../../../..'),run=pathImpl.join(root,'docs/audit/ai-investigation-workspace-w11-20261220/runs/investigation-workspace-w11-20261220-screen1'),dir=pathImpl.join(run,'build-memory');
 if(proc.env.SF_W11_COMPILER_MEMORY_DIR!==dir)throw Error('COMPILER_MEMORY_DIRECTORY_MISMATCH');
 if(fsImpl.realpathSync(dir).toLowerCase()!==dir.toLowerCase())throw Error('COMPILER_MEMORY_REPARSE_REFUSED');
 const marker=JSON.parse(fsImpl.readFileSync(pathImpl.join(run,'ownership.json'),'utf8'));if(marker.runId!=='investigation-workspace-w11-20261220-screen1'||marker.scope!=='AI_INVESTIGATION_WORKSPACE_W11')throw Error('COMPILER_MEMORY_OWNER_MISMATCH');
 const file=pathImpl.join(dir,'memory-compiler-'+proc.pid+'.jsonl'),fd=fsImpl.openSync(file,'wx');let count=0,bytes=0,closed=false,timer;
 function stop(reason){const target=pathImpl.join(dir,'resource-stop.json');if(!fsImpl.existsSync(target))fsImpl.writeFileSync(target,JSON.stringify({reason,role:'compiler',pid:proc.pid}),{flag:'wx'});}
 function sample(){if(closed)return;try{const m=proc.memoryUsage(),availableMiB=osImpl.freemem()/1048576;for(const value of [availableMiB,m.rss,m.heapUsed,m.heapTotal,m.external,m.arrayBuffers])if(!Number.isFinite(value)||value<0)throw Error('INVALID_COMPILER_MEMORY');const row={sequence:count+1,role:'compiler',pid:proc.pid,parentPid:proc.ppid,utc:new Date().toISOString(),availableMiB,requiredAvailableMiB:1024,underFloor:availableMiB<1024,rssBytes:m.rss,heapUsedBytes:m.heapUsed,heapTotalBytes:m.heapTotal,externalBytes:m.external,arrayBuffersBytes:m.arrayBuffers};const text=JSON.stringify(row)+'\n';if(count+1>1200||bytes+Buffer.byteLength(text)>1048576)throw Error('COMPILER_MEMORY_LIMIT');fsImpl.writeSync(fd,text);count++;bytes+=Buffer.byteLength(text);if(row.underFloor)stop('COMPILER_OBSERVED_MEMORY_FLOOR');}catch{stop('COMPILER_MEMORY_OBSERVER_FAILED');}}
 function close(){if(closed)return;sample();closed=true;clearInterval(timer);fsImpl.closeSync(fd);}
 sample();timer=interval(sample,500);timer.unref?.();proc.once('exit',close);return {sample,close,file};
}
if(require.main!==module&&require('node:worker_threads').isMainThread&&process.env.SF_W11_COMPILER_MEMORY_DIR)install();
module.exports={install};