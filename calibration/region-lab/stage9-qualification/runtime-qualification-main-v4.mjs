/** V4 runtime-qualification PARENT role. Runs only when executed directly; requires an ACTIVE owner receipt bound to the exact reviewed packet. Consumes exactly one attempt before any process is created. */
import {pathToFileURL,fileURLToPath} from 'node:url';import path from 'node:path';import fs from 'node:fs';import {spawn,execFile} from 'node:child_process';import {performance} from 'node:perf_hooks';import {randomBytes} from 'node:crypto';
import {createExternalWatchdog} from './external-watchdog-v4.mjs';import {createWatchdogProcessPorts} from './watchdog-system-ports-v4.mjs';
import {loadQualificationReceipt,consumeQualificationAttempt} from './runtime-qualification-gate-v4.mjs';import {qualificationPlan,runQualificationSuite} from './runtime-qualification-cases-v4.mjs';
const self=fileURLToPath(import.meta.url),here=path.dirname(self),repository=path.resolve(here,'../../..');
function realClock(){const timers=new Set();return{now:()=>performance.now(),at(at,fn){const h=setTimeout(()=>{timers.delete(h);fn();},Math.max(0,at-performance.now()));timers.add(h);return()=>{clearTimeout(h);timers.delete(h);};},close(){for(const h of timers)clearTimeout(h);timers.clear();}};}
function durableAppend(file,value){const bytes=Buffer.from(JSON.stringify(value)+'\n');const fd=fs.openSync(file,'a');try{fs.writeSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}return{durable:true};}
export async function runCaseUnderWatchdog({def,runId,evidenceDir,ledgerFile,nodePath=process.execPath}){
  throw Error('V4_PHYSICAL_QUALIFICATION_DISABLED_PENDING_HELD_JOB_BINDING');
  const clock=realClock(),nonce=randomBytes(16).toString('hex'),entry=path.join(here,'runtime-qualification-child-v4.mjs');
  const io={scope:'PHYSICAL_WATCHDOG_IO',systemRoot:process.env.SystemRoot,spawn,execFile};
  try{const proc=createWatchdogProcessPorts({io,nonce,entryPath:entry,nodePath,extraArgs:['--qual-mode='+def.mode,'--evidence-dir='+evidenceDir]});
    const wd=createExternalWatchdog({plan:qualificationPlan,clock,proc,persist:{record:(kind,payload)=>durableAppend(ledgerFile,{case:def.id,kind,payload})},runId:runId+'-'+def.id.toLowerCase(),nonce,selfPid:process.pid});
    return await wd.run();}finally{clock.close();}
}
async function main(){
  throw Error('V4_PHYSICAL_QUALIFICATION_DISABLED_PENDING_HELD_JOB_BINDING');
  const get=n=>process.argv.find(a=>a.startsWith('--'+n+'='))?.slice(n.length+3);
  const permit=loadQualificationReceipt({repository,packetPath:get('packet'),receiptPath:get('receipt'),ledgerDir:get('ledger-dir')});
  consumeQualificationAttempt(permit);
  const evidenceDir=get('evidence-dir');fs.mkdirSync(evidenceDir,{recursive:true});const ledgerFile=path.join(evidenceDir,'watchdog-ledger.jsonl');
  const suite=await runQualificationSuite({runCase:def=>runCaseUnderWatchdog({def,runId:permit.runId,evidenceDir,ledgerFile}),persistCase:row=>durableAppend(path.join(evidenceDir,'cases.jsonl'),row)});
  fs.writeFileSync(path.join(evidenceDir,'suite.json'),JSON.stringify(suite)+'\n',{flag:'wx'});process.exitCode=suite.verdict==='STOPPED_FAILED'?2:0;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error(String(error?.message??error));process.exitCode=1;});
