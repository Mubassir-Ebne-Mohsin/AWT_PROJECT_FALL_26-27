const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const runKey=crypto.randomUUID();
test('V4 actual lifecycle coordinator and current guard behavior (PS5, fake native API)',()=>{
 const out=path.join(__dirname,'lifecycle-output',runKey),r=cp.spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-File',path.join(__dirname,'lifecycle-regressions.ps1'),'-OutputDirectory',out],{encoding:'utf8',windowsHide:true,timeout:30000});if(r.error)throw r.error;fs.writeFileSync(path.join(out,'runner.log'),(r.stdout||'')+(r.stderr||''),{flag:'wx'});assert.equal(r.status,0,r.stderr);const result=JSON.parse(fs.readFileSync(path.join(out,'result.json'),'utf8').replace(/^\uFEFF/,''));assert.ok(result.passed>=25);assert.equal(result.nativeLoaded,false);assert.equal(result.realChildrenStarted,false);
});
for(const fault of ['R6','R7-root-only','R7-register','R7-proof'])test('V4 lifecycle source fault rejected: '+fault,()=>{
 const out=path.join(__dirname,'lifecycle-output',runKey+'-'+fault),r=cp.spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-File',path.join(__dirname,'lifecycle-regressions.ps1'),'-OutputDirectory',out,'-Fault',fault],{encoding:'utf8',windowsHide:true,timeout:30000});if(r.error)throw r.error;fs.writeFileSync(path.join(out,'runner.log'),(r.stdout||'')+(r.stderr||''),{flag:'wx'});assert.notEqual(r.status,0);assert.match(r.stderr,/LIFECYCLE_REGRESSION_FAILED/);
});
