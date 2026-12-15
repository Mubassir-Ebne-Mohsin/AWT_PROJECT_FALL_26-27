const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const web=path.join(process.cwd(),'web');const own=__dirname;
const args=['--require','./tests/register.cjs','--test','tests/region-lab-m2-editor.test.cjs'];
const baseline=spawnSync(process.execPath,args,{cwd:web,encoding:'utf8',timeout:90000});
fs.writeFileSync(path.join(own,'m2-rereview-focused-baseline.log'),baseline.stdout+baseline.stderr);
if(baseline.status!==0)throw Error('BASELINE_NOT_GREEN:'+baseline.status);
const results=[];
for(const name of ['F1','F2','F3','F4']){
 const r=spawnSync(process.execPath,['--require','./tests/register.cjs','--require',path.join(own,'m2-rereview-fault-preload.cjs'),'--test','tests/region-lab-m2-editor.test.cjs'],{cwd:web,encoding:'utf8',env:{...process.env,SF_M2_FAULT:name},timeout:90000});
 const log=r.stdout+r.stderr;fs.writeFileSync(path.join(own,'m2-rereview-fault-'+name+'.log'),log);
 results.push({name,status:r.status,signal:r.signal,detected:r.status===1&&/AssertionError|ERR_ASSERTION/.test(log)&&log.includes('REVIEW_FAULT_APPLIED:'+name)&&!/REVIEW_FAULT_ANCHOR_MISSING/.test(log)});
}
const report={baselinePassed:true,results,allDetected:results.every(r=>r.detected),scope:'Four independent transient read-time source mutations; on-disk application and existing test bytes untouched.'};
fs.writeFileSync(path.join(own,'m2-rereview-faults-20261208.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
if(!report.allDetected)process.exitCode=1;
