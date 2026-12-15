/** V4 runtime-qualification CHILD role. Runs only when executed directly with watchdog arguments and an IPC parent. No other activation path. */
import {pathToFileURL} from 'node:url';import {spawn,execFile} from 'node:child_process';import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {performance} from 'node:perf_hooks';import {createHash} from 'node:crypto';
import {createWorkloadEndpoint} from './watchdog-workload-endpoint-v4.mjs';import {parseWorkloadArgs,runWorkload,workloadBounds} from './runtime-qualification-workload-v4.mjs';
const POWER="Add-Type -AssemblyName System.Windows.Forms; @{ acOnline = ([System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus -eq 'Online') } | ConvertTo-Json -Compress";
function quantile(a,q){const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.min(s.length-1,Math.ceil(q*s.length)-1)]:null;}
export function createRealHost({args,systemRoot=process.env.SystemRoot??'C:\\Windows'}){
  throw Error('V4_DIRECT_CHILD_EXECUTION_DISABLED');
  const powershell=path.join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),evidence={};
  const write=()=>{if(!args.evidenceDir)return;const bytes=Buffer.from(JSON.stringify({mode:args.mode,runId:args.runId,evidence})+'\n');if(bytes.length>workloadBounds.maxEvidenceBytes)throw Error('EVIDENCE_BYTES');fs.writeFileSync(path.join(args.evidenceDir,'evidence-'+args.mode+'-'+args.runId+'.json'),bytes,{flag:'wx'});};
  return{
   after:(ms,fn)=>{setTimeout(fn,ms);},exit:code=>{try{write();}catch{}process.exit(code);},
   block:ms=>{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,Math.min(ms,workloadBounds.maxBlockMs));},
   spawnDescendant({marked,chain=false}){const tag=marked?'# '+args.nonce+' ':'';const inner=tag+'Start-Sleep -Seconds '+workloadBounds.descendantSleepSeconds;const command=chain?tag+"Start-Process -WindowStyle Hidden '"+powershell+"' -ArgumentList '-NoProfile','-NonInteractive','-Command','"+inner.replace(/'/g,"''")+"'":inner;spawn(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],{stdio:'ignore',windowsHide:true,shell:false,detached:false}).unref();},
   async measurePower(n){const durations=[];let failures=0;for(let i=0;i<n;i++){const t=performance.now();await new Promise(r=>execFile(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',POWER],{windowsHide:true,shell:false,timeout:1200,maxBuffer:1024},(e)=>{if(e)failures++;r();}));durations.push(performance.now()-t);}evidence.power={samples:n,failures,p50:quantile(durations,.5),p95:quantile(durations,.95),max:Math.max(...durations),durations};},
   async measureHttp(n,rps){const lateness=[],latency=[];const server=http.createServer((q,r)=>{r.end('ok');});await new Promise(r=>server.listen({host:'127.0.0.1',port:0,exclusive:true},r));const port=server.address().port,agent=new http.Agent({keepAlive:true,maxSockets:4});const start=performance.now();
    await new Promise(resolve=>{let done=0;for(let i=0;i<n;i++){const due=start+i*1000/rps;setTimeout(()=>{lateness.push(performance.now()-due);const t=performance.now();const req=http.get({host:'127.0.0.1',port,agent,path:'/'},res=>{res.resume();res.on('end',()=>{latency.push(performance.now()-t);if(++done===n)resolve();});});req.on('error',()=>{if(++done===n)resolve();});},Math.max(0,due-performance.now()));}});
    agent.destroy();await new Promise(r=>server.close(r));evidence.http={requests:n,rps,timerLatenessP50:quantile(lateness,.5),timerLatenessP99:quantile(lateness,.99),timerLatenessMax:Math.max(...lateness),requestP50:quantile(latency,.5),requestP99:quantile(latency,.99),completed:latency.length};},
   digest:()=>createHash('sha256').update(JSON.stringify(evidence)).digest('hex'),
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href&&typeof process.send==='function'){
  throw Error('V4_DIRECT_CHILD_EXECUTION_DISABLED');
  const args=parseWorkloadArgs(process.argv.slice(2)),host=createRealHost({args});
  const channel={send:m=>process.send(m),onMessage:f=>process.on('message',f),onClose:f=>process.on('disconnect',f)};
  const clock={now:()=>performance.now(),at:(t,fn)=>{const h=setTimeout(fn,Math.max(0,t-performance.now()));return()=>clearTimeout(h);}};
  const endpoint=createWorkloadEndpoint({channel,clock,runId:args.runId,nonce:args.nonce,pid:process.pid,heartbeatIntervalMs:250});
  runWorkload({mode:args.mode,endpoint,host:{...host,after:host.after},digest:host.digest});
}
