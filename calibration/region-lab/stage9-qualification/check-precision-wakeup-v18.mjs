/** Injected-only syntax-valid faults; no native or physical execution. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const directory=path.dirname(fileURLToPath(import.meta.url));
const quick='coarse|early|overdue|cancellation|duplicate|per-wake|each wake|frozen|lifetime|invalid|injected collector|live entry|failed timer|fallback diagnostics';
const run=(cwd,pattern)=>spawnSync(process.execPath,['--max-old-space-size=96','--test',...(pattern?['--test-name-pattern',pattern]:[]),'precision-wakeup-v18.test.mjs'],{cwd,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4194304});
const baseline=run(directory);if(baseline.status!==0)throw Error('BASELINE_FAILED:'+baseline.stdout+baseline.stderr);
const faults=[
 ['early-dispatch','if(remaining>0){','if(false){'],
 ['per-wake-budget','localPolls<limits.pollsPerWake','true'],
 ['cross-wake-budget-theft','localPolls<limits.pollsPerWake','localPolls<limits.pollsPerWake&&polls<limits.pollsPerWake'],
 ['old-ten-million-ceiling','localPolls<limits.pollsPerWake','localPolls<limits.pollsPerWake&&polls<10000000','full-duration high-rate'],
 ['registration-limit','registrations>=limits.maxRegistrations','false'],
 ['stale-generation','g!==generation','false'],
 ['timer-cancel','io.clearTimer(handle)','void 0'],
 ['immediate-cancel','io.clearImmediate(handle)','void 0'],
 ['callback-budget','++localCallbacks>limits.callbacksPerWake','false'],
 ['registration-cleanup',"handle=type==='timer'?io.setTimer(callback,delay):io.setImmediate(callback);}catch(error){close();throw error;}","handle=type==='timer'?io.setTimer(callback,delay):io.setImmediate(callback);}catch(error){throw error;}"],
 ['fallback-timestamp','observedMs:observed-originMs','observedMs:deadline-originMs']
];
const results=[];for(const [id,before,after,pattern]of faults){const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-s9-v18-precision-fault-'));try{
 for(const n of fs.readdirSync(directory).filter(n=>n.endsWith('.mjs')))fs.copyFileSync(path.join(directory,n),path.join(temp,n));
 const target=path.join(temp,'precision-wakeup-v18.mjs'),source=fs.readFileSync(target,'utf8');if(source.split(before).length!==2)throw Error('FAULT_ANCHOR:'+id);fs.writeFileSync(target,source.replace(before,after));
 const syntax=spawnSync(process.execPath,['--check',target],{encoding:'utf8',windowsHide:true});if(syntax.status!==0)throw Error('FAULT_SYNTAX:'+id);
 const r=run(temp,pattern??quick),assertionDetected=r.status!==0&&/AssertionError|ERR_ASSERTION/.test(r.stdout+r.stderr);results.push({id,syntaxValid:true,exitCode:r.status,assertionDetected});if(!assertionDetected)throw Error('FAULT_ESCAPED:'+id+' '+r.stdout+r.stderr);
 }finally{if(!path.resolve(temp).startsWith(path.resolve(os.tmpdir())+path.sep+'sf-s9-v18-precision-fault-'))throw Error('TEMP_PATH');fs.rmSync(temp,{recursive:true,force:false});}}
console.log(JSON.stringify({scope:'INJECTED_ONLY',baselineChecks:17,baselinePassed:true,total:results.length,detected:results.filter(x=>x.assertionDetected).length,heapLimitMiB:96,results,nativeExecuted:false}));
