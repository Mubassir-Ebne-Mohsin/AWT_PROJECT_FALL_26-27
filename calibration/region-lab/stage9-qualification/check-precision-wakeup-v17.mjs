/** Baseline-gated source faults; only injected clocks/providers, never a live workload. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const directory=path.dirname(fileURLToPath(import.meta.url));
const run=cwd=>spawnSync(process.execPath,['--test','precision-wakeup-v17.test.mjs'],{cwd,encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:4194304});
const baseline=run(directory);if(baseline.status!==0)throw Error('BASELINE_FAILED:'+baseline.stdout+baseline.stderr);
const faults=[
 ['early-dispatch','if(remaining>0){','if(false){'],
 ['per-wake-poll-budget','localPolls<limits.pollsPerWake','true'],
 ['global-poll-budget','polls<limits.totalPolls','true'],
 ['stale-generation','g!==generation','false'],
 ['timer-cancel','io.clearTimer(handle)','void 0'],
 ['immediate-cancel','io.clearImmediate(handle)','void 0'],
 ['per-wake-callback-bound','++localCallbacks>limits.callbacksPerWake','false'],
 ['global-callback-bound','++callbacks>limits.totalCallbacks','false'],
 ['registration-cleanup',"handle=type==='timer'?io.setTimer(callback,delay):io.setImmediate(callback);}catch(error){close();throw error;}","handle=type==='timer'?io.setTimer(callback,delay):io.setImmediate(callback);}catch(error){throw error;}"]
];
const results=[];for(const [id,before,after]of faults){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-s9-v17-precision-fault-'));
 try{
  for(const n of fs.readdirSync(directory).filter(n=>n.endsWith('.mjs')))fs.copyFileSync(path.join(directory,n),path.join(temp,n));
  const target=path.join(temp,'precision-wakeup-v17.mjs'),source=fs.readFileSync(target,'utf8');if(source.split(before).length!==2)throw Error('FAULT_ANCHOR:'+id);fs.writeFileSync(target,source.replace(before,after));
  const syntax=spawnSync(process.execPath,['--check',target],{encoding:'utf8',windowsHide:true});if(syntax.status!==0)throw Error('FAULT_SYNTAX:'+id);
  const result=run(temp),assertionDetected=result.status!==0&&/AssertionError|ERR_ASSERTION/.test(result.stdout+result.stderr);results.push({id,syntaxValid:true,exitCode:result.status,assertionDetected});if(!assertionDetected)throw Error('FAULT_ESCAPED:'+id+' '+result.stdout+result.stderr);
 }finally{
  if(!path.resolve(temp).startsWith(path.resolve(os.tmpdir())+path.sep+'sf-s9-v17-precision-fault-'))throw Error('TEMP_PATH');fs.rmSync(temp,{recursive:true,force:false});
 }
}
console.log(JSON.stringify({scope:'INJECTED_PRECISION_DRIVER_ONLY',baselinePassed:true,baselineChecks:14,total:results.length,detected:results.filter(x=>x.assertionDetected).length,results,nativeExecuted:false}));
