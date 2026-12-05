const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process'),crypto=require('node:crypto');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stressforge-pgcpu1-late-work-'));
try{
 fs.mkdirSync(path.join(dir,'lib'));fs.mkdirSync(path.join(dir,'test'));
 for(const n of ['pgcpu1-spec-v1.mjs','pgcpu1-allocator-v1.mjs','pgcpu1-clock-v1.mjs','pgcpu1-provenance-v1.mjs','pgcpu1-qualification-v1.mjs','analysis.mjs'])fs.copyFileSync(path.join(root,'calibration/region-lab/lib',n),path.join(dir,'lib',n));
 fs.copyFileSync(path.join(root,'calibration/region-lab/test/pgcpu1-integration-v1.test.mjs'),path.join(dir,'test/pgcpu1-integration-v1.test.mjs'));
 fs.copyFileSync(path.join(root,'calibration/region-lab/m4-postgres-cpu1-method.proposed.json'),path.join(dir,'m4-postgres-cpu1-method.proposed.json'));
 const p=path.join(dir,'lib/pgcpu1-qualification-v1.mjs'),source=fs.readFileSync(p,'utf8'),from="l.outcome!=='pending'&&roots.get(l.rootId).scheduledMs>=qualification.warmupMs";
 if(source.split(from).length!==2)throw Error('ANCHOR');fs.writeFileSync(p,source.replace(from,"l.outcome!=='pending'&&roots.get(l.rootId).status==='success'&&roots.get(l.rootId).scheduledMs>=qualification.warmupMs"));
 const r=spawnSync(process.execPath,['--max-old-space-size=192','--test',path.join(dir,'test/pgcpu1-integration-v1.test.mjs')],{encoding:'utf8',timeout:20000,windowsHide:true});
 const out=(r.stdout??'')+(r.stderr??'');if(r.error||r.signal||r.status===0||!out.includes('tests 19')||!out.includes('completed resource work from a timed-out client'))throw Error('FAULT_NOT_DETECTED');
 const audit=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/pgcpu1-integration-20261204');fs.writeFileSync(path.join(audit,'late-work-fault.json'),JSON.stringify({fault:'filter resource spans to successful clients',tests:19,exitCode:r.status,detected:true,sourceSha256:hash(source),testSha256:hash(fs.readFileSync(path.join(dir,'test/pgcpu1-integration-v1.test.mjs'))),sourceUnchanged:source===fs.readFileSync(path.join(root,'calibration/region-lab/lib/pgcpu1-qualification-v1.mjs'),'utf8'),liveSqlExecuted:false},null,2)+'\n',{flag:'wx'});
 fs.copyFileSync(__filename,path.join(audit,'pgcpu1-late-work-fault.cjs'),fs.constants.COPYFILE_EXCL);console.log('Late-work source fault detected by final19-test suite.');
}finally{const p=path.resolve(dir);if(path.dirname(p)!==path.resolve(os.tmpdir())||!path.basename(p).startsWith('stressforge-pgcpu1-late-work-'))throw Error('CLEANUP_PATH');fs.rmSync(p,{recursive:true,force:true});}
