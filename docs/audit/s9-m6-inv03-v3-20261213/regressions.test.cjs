const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process'),crypto=require('node:crypto');
const prefix=crypto.randomUUID(),base=path.join(__dirname,'regression-output');
for(const fault of ['none','R1','R2','R3','R5'])test('PowerShell 5.1 behavioral '+(fault==='none'?'baseline':'fault detected: '+fault),()=>{
 const out=path.join(base,prefix+'-'+fault),r=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-File',path.join(__dirname,'regressions.ps1'),'-OutputDirectory',out,'-Fault',fault],{encoding:'utf8',windowsHide:true,timeout:30000});
 if(r.error)throw r.error;fs.writeFileSync(path.join(out,'runner.log'),(r.stdout||'')+(r.stderr||''),{flag:'wx'});
 if(fault==='none'){assert.equal(r.status,0,r.stderr);const result=JSON.parse(fs.readFileSync(path.join(out,'result.json'),'utf8').replace(/^\uFEFF/,''));assert.equal(result.passed,37);assert.match(result.powershellVersion,/^5\.1/);assert.equal(result.liveServicesStarted,false);}else{assert.notEqual(r.status,0);assert.match(r.stderr,/REGRESSION_FAILED/);}
});
