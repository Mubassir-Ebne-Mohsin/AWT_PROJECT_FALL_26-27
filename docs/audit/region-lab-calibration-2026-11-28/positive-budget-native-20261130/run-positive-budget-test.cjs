const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const repo=process.argv[2],base=path.join(repo,'docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130');
for(const f of ['native-evidence.json','test-run.json'])if(fs.existsSync(path.join(base,f)))throw Error('Exclusive evidence exists '+f);
const run=cp.spawnSync(process.execPath,['--test','--test-concurrency=1','--test-reporter=tap','calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs'],{
 cwd:repo,env:{...process.env,STRESSFORGE_POSITIVE_BUDGET_EVIDENCE:path.join(base,'native-evidence.json')},
 encoding:'utf8',windowsHide:true,timeout:45000,maxBuffer:1024*1024,
});
const result={command:'node --test --test-concurrency=1 --test-reporter=tap calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs',status:run.status,signal:run.signal,error:run.error?.message??null,stdout:run.stdout,stderr:run.stderr};
fs.writeFileSync(path.join(base,'test-run.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
process.stdout.write(run.stdout||'');process.stderr.write(run.stderr||'');
process.exitCode=run.status??1;
