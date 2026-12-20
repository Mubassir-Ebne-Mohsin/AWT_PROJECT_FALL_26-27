'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {performance}=require('node:perf_hooks');
const DEFAULT_MINIMUM_MIB=2048,INTERVAL_MS=500,MAX_SAMPLES=1200,MAX_BYTES=1048576;
function createMemoryRecorder(options){
  const role=options.role;if(!['parent','host','test'].includes(role))throw Error('INVALID_MEMORY_ROLE');const requiredAvailableMiB=options.minimumAvailableMiB??DEFAULT_MINIMUM_MIB;if(![768,1024,2048].includes(requiredAvailableMiB))throw Error('INVALID_MINIMUM_AVAILABLE_MIB');const minimumBytes=requiredAvailableMiB*1048576;
  const file=path.join(options.directory,'memory-'+role+'-'+process.pid+'.jsonl');
  const fd=fs.openSync(file,'wx'),start=performance.now();let count=0,bytes=0,phase='initial',failed=false,closed=false,triggered=false,timer;
  const free=options.freeBytes||(()=>os.freemem()),usage=options.usage||(()=>process.memoryUsage());
  const fail=error=>{if(failed)return;failed=true;clearInterval(timer);options.onFailure?.({code:'MEMORY_OBSERVER_FAILED',detail:error.code||(/^[A-Z_]+$/.test(error.message)?error.message:error.name)});};
  const sample=next=>{
    if(closed||failed)return null;
    try{
      if(next!==undefined){if(!/^[a-z0-9_.:-]{1,80}$/.test(next))throw Error('INVALID_MEMORY_PHASE');phase=next;}
      const availableBytes=free(),m=usage();
      for(const n of [availableBytes,m.rss,m.heapUsed,m.heapTotal,m.external,m.arrayBuffers])if(!Number.isFinite(n)||n<0)throw Error('INVALID_MEMORY_VALUE');
      const context=options.context?.()||{},keys=Object.keys(context);
      if(keys.some(k=>!['peerPid','peerPhase'].includes(k)))throw Error('INVALID_MEMORY_CONTEXT');
      if(context.peerPid!==undefined&&context.peerPid!==null&&(!Number.isInteger(context.peerPid)||context.peerPid<1))throw Error('INVALID_PEER_PID');
      if(context.peerPhase!==undefined&&context.peerPhase!==null&&!/^[a-z0-9_.:-]{1,80}$/.test(context.peerPhase))throw Error('INVALID_PEER_PHASE');
      const row={sequence:count+1,role,pid:process.pid,phase,utc:new Date().toISOString(),elapsedMs:performance.now()-start,
        availableBytes,availableMiB:availableBytes/1048576,requiredAvailableMiB,underFloor:availableBytes<minimumBytes,
        rssBytes:m.rss,heapUsedBytes:m.heapUsed,heapTotalBytes:m.heapTotal,externalBytes:m.external,arrayBuffersBytes:m.arrayBuffers,...context};
      const encoded=JSON.stringify(row)+'\n',size=Buffer.byteLength(encoded);
      if(count+1>MAX_SAMPLES||bytes+size>MAX_BYTES)throw Error('MEMORY_EVIDENCE_LIMIT');
      fs.writeSync(fd,encoded);count++;bytes+=size;
      if(row.underFloor&&options.enforce!==false&&!triggered){triggered=true;fs.writeFileSync(path.join(options.directory,'memory-'+role+'-'+process.pid+'-trigger.json'),JSON.stringify(row,null,2)+'\n',{flag:'wx'});options.onViolation?.(row);}
      return row;
    }catch(error){fail(error);return null;}
  };
  if(options.auto!==false){timer=setInterval(()=>sample(),INTERVAL_MS);timer.unref();}
  return {file,sample,phase:sample,summary:()=>({file,samples:count,bytes,triggered,failed,requiredAvailableMiB,intervalMs:INTERVAL_MS}),close:()=>{if(closed)return;clearInterval(timer);closed=true;try{fs.closeSync(fd);}catch(error){fail(error);}}};
}
module.exports={createMemoryRecorder,MINIMUM_BYTES:DEFAULT_MINIMUM_MIB*1048576,INTERVAL_MS,MAX_SAMPLES,MAX_BYTES};
