/**
 * V4 concrete process ports for the external watchdog. NEVER invoked by import or offline tests; every I/O primitive is injected.
 * Physical use requires a separately authorized, exactly pinned execution packet. Uses documented OS tools only (no native helper).
 */
import path from 'node:path';
const SNAPSHOT_SCRIPT="Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid=[int]$_.ProcessId; parentPid=[int]$_.ParentProcessId; created=$_.CreationDate.ToUniversalTime().ToString('o'); image=$_.Name; commandLine=$_.CommandLine } } | ConvertTo-Json -Compress";
export const portLimits=Object.freeze({snapshotTimeoutMs:3000,snapshotMaxBytes:1048576,killTimeoutMs:2000,maxEntries:4096});
export function parseProcessSnapshot(stdout,nonce){
  if(typeof stdout!=='string'||stdout.length>portLimits.snapshotMaxBytes)throw Error('SNAPSHOT_BYTES');
  let rows=JSON.parse(stdout);if(!Array.isArray(rows))rows=[rows];if(rows.length>portLimits.maxEntries)throw Error('SNAPSHOT_ENTRIES');
  return{verified:true,entries:rows.map(r=>{const created=Date.parse(r?.created);if(!Number.isSafeInteger(r?.pid)||!Number.isSafeInteger(r.parentPid)||!Number.isFinite(created))throw Error('SNAPSHOT_ROW');
    return{pid:r.pid,parentPid:r.parentPid,createdAt:created,image:typeof r.image==='string'?r.image.slice(0,64):null,marker:typeof r.commandLine==='string'&&r.commandLine.includes(nonce)?nonce:null};})};
}
export function createWatchdogProcessPorts({io,nonce,entryPath,nodePath,extraArgs=[]}){
  if(io?.scope==='PHYSICAL_WATCHDOG_IO')throw Error('V4_PROCESS_TABLE_EXECUTION_DISABLED');
  if(io?.scope!=='OFFLINE_FAKE_WATCHDOG_IO'&&io?.scope!=='PHYSICAL_WATCHDOG_IO')throw Error('WATCHDOG_IO_SCOPE_REQUIRED');
  if(typeof io.spawn!=='function'||typeof io.execFile!=='function'||typeof nonce!=='string'||nonce.length<16||!path.isAbsolute(entryPath)||!path.isAbsolute(nodePath)||!Array.isArray(extraArgs)||extraArgs.length>4||extraArgs.some(a=>typeof a!=='string'||!/^--[a-z-]+=[^\s"']{1,260}$/.test(a)))throw Error('INVALID_WATCHDOG_PORTS');
  const run=(file,args,timeout)=>new Promise((resolve,reject)=>{try{io.execFile(file,args,{windowsHide:true,shell:false,timeout,maxBuffer:portLimits.snapshotMaxBytes},(error,stdout)=>error?reject(error):resolve(stdout));}catch(e){reject(e);}});
  const system32=io.systemRoot?path.join(io.systemRoot,'System32'):null;if(!system32)throw Error('SYSTEM_ROOT_REQUIRED');
  const powershell=path.join(system32,'WindowsPowerShell','v1.0','powershell.exe'),taskkill=path.join(system32,'taskkill.exe');
  return Object.freeze({
    scope:io.scope,
    spawn({runId,nonce:n}){
      if(n!==nonce)throw Error('NONCE_MISMATCH');
      const child=io.spawn(nodePath,[entryPath,'--watchdog-run-id='+runId,'--watchdog-nonce='+nonce,...extraArgs],{stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,shell:false,detached:false});
      if(!child||!Number.isSafeInteger(child.pid))throw Error('SPAWN_NO_PID');
      return{pid:child.pid,onMessage:cb=>child.on('message',cb),onExit:cb=>child.once('exit',(code,signal)=>cb({code,signal})),onError:cb=>child.on('error',cb),send:m=>{child.send(m);},closeChannel:()=>{if(child.connected)child.disconnect();}};
    },
    async snapshot(){return parseProcessSnapshot(await run(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',SNAPSHOT_SCRIPT],portLimits.snapshotTimeoutMs),nonce);},
    async killTree({pid}){if(!Number.isSafeInteger(pid)||pid<1)throw Error('KILL_TARGET');try{await run(taskkill,['/PID',String(pid),'/T','/F'],portLimits.killTimeoutMs);}catch(e){if(e?.code!==128)throw e;}},
    async killPid({pid,createdAt}){if(!Number.isSafeInteger(pid)||pid<1||!Number.isFinite(createdAt))throw Error('KILL_TARGET');const snap=parseProcessSnapshot(await run(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',SNAPSHOT_SCRIPT],portLimits.snapshotTimeoutMs),nonce);if(!snap.entries.some(e=>e.pid===pid&&e.createdAt===createdAt))return;try{await run(taskkill,['/PID',String(pid),'/F'],portLimits.killTimeoutMs);}catch(e){if(e?.code!==128)throw e;}},
  });
}
