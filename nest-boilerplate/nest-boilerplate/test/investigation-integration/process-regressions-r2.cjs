const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process'), { randomUUID, createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../../../..'), audit = path.join(root, 'docs/audit/ai-investigation-startup-r2-20261217');
const directory = path.join(audit, 'regressions', randomUUID()); fs.mkdirSync(directory, { recursive: true });
const fixture = path.join(__dirname, 'inherited-handles-fixture-r2.cjs');
const ps = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const environment = Object.fromEntries(['SystemRoot', 'WINDIR', 'COMSPEC', 'PATH', 'TEMP', 'TMP'].filter(k => process.env[k]).map(k => [k,process.env[k]]));
environment.SF_PRIVATE_SENTINEL = 'fixture-do-not-forward';
const results = [], children = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function start(script, args, folder) {
  const log = fs.openSync(path.join(folder, 'powershell.log'), 'w');
  const child = spawn(ps, ['-NoProfile','-NonInteractive','-File',path.join(audit,script),'-NodeExecutable',process.execPath,...args], { cwd: folder, env: environment, windowsHide: true, stdio: ['ignore',log,log] });
  fs.closeSync(log); children.push(child); return child;
}
async function waitExit(child, limit = 5000) {
  const start = Date.now(); while(child.exitCode === null && !child.signalCode) { if(Date.now()-start>limit)throw Error('OUTER_REGRESSION_DEADLINE'); await sleep(25); }
}
const json = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const alive = pid => { try { process.kill(pid,0); return true; } catch(error) { if(error.code==='ESRCH')return false; throw error; } };
function stopDaemon(folder) {
  const receipt = path.join(folder,'daemon.json'); if(!fs.existsSync(receipt))return;
  const owned = json(receipt); assert.equal(owned.script,fixture); assert.equal(owned.directory,folder);
  const stopped = spawnSync(ps,['-NoProfile','-NonInteractive','-File',path.join(audit,'Stop-FixtureProcess.ps1'),'-NodeExecutable',process.execPath,'-OwnedProcessId',String(owned.pid),'-CaseDirectory',folder,'-Fixture',fixture],{env:environment,windowsHide:true,encoding:'utf8',timeout:5000});
  fs.writeFileSync(path.join(folder,'fixture-cleanup.log'),stopped.stdout+stopped.stderr); assert.equal(stopped.status,0,'FIXTURE_CLEANUP_UNVERIFIED');
}
async function main() {
  const legacy = path.join(directory,'legacy');fs.mkdirSync(legacy);
  const old = start('Legacy-DrainRegression.ps1',['-CaseDirectory',legacy,'-Fixture',fixture],legacy);
  try {
    const start = Date.now(); while(!fs.existsSync(path.join(legacy,'daemon-ready.json'))) { if(Date.now()-start>4000)throw Error('LEGACY_FIXTURE_NOT_READY'); await sleep(25); }
    await sleep(2200); const owner=json(path.join(legacy,'daemon.json'));
    assert.equal(alive(owner.parentPid),false,'Native parent must already have exited');
    assert.equal(alive(owner.pid),true,'Descendant must retain inherited handles');
    assert.equal(old.exitCode,null);assert.equal(fs.existsSync(path.join(legacy,'returned.json')),false);
    results.push({name:'original exited-parent/open-descendant drain hang reproduced beyond one-second budget',passed:true});
  } finally { if(old.exitCode===null&&!old.signalCode){old.kill();await waitExit(old,2000);} stopDaemon(legacy); }
  for(const mode of ['parent','linger','overflow','nonzero','environment']) {
    const folder=path.join(directory,mode);fs.mkdirSync(folder);
    const child=start('Process-FixtureRegression.ps1',['-CaseDirectory',folder,'-Fixture',fixture,'-Mode',mode,'-Seconds',mode==='linger'?'1':'3'],folder);
    try {
      await waitExit(child,7000);assert.equal(child.exitCode,0,'DRIVER_FAILED');
      const value=json(path.join(folder,'driver-result.json')),receipt=json(path.join(folder,'case-'+mode+'.process.json'));
      if(mode==='parent') { assert.equal(value.code,0);assert.equal(value.exception,null);assert.equal(receipt.status,'SUCCEEDED');assert.equal(alive(json(path.join(folder,'daemon.json')).pid),true);assert.ok(value.elapsedMs<4000); }
      if(mode==='linger') { assert.match(value.exception,/TIMED_OUT/);assert.equal(receipt.status,'TIMED_OUT');assert.ok(value.elapsedMs<4000);assert.equal(alive(receipt.childPid),false); }
      if(mode==='overflow') { assert.match(value.exception,/OUTPUT_LIMIT/);assert.equal(receipt.status,'OUTPUT_LIMIT');assert.equal(receipt.outputBytes,5000000);const file=path.join(folder,'case-overflow.stdout.log');receipt.outputSha256=createHash('sha256').update(fs.readFileSync(file)).digest('hex');fs.writeFileSync(path.join(folder,'output-proof.json'),JSON.stringify(receipt,null,2));fs.unlinkSync(file); }
      if(mode==='nonzero') { assert.equal(value.code,7);assert.equal(receipt.status,'FAILED'); }
      if(mode==='environment') { const output=json(path.join(folder,'case-environment.stdout.log'));assert.deepEqual(output,{nodeEnv:'test',ai:'false',sentinelPresent:false});assert.equal(value.code,0); }
      results.push({name:'R2 '+mode,passed:true,elapsedMs:value.elapsedMs});
    } finally { if(child.exitCode===null&&!child.signalCode){child.kill();await waitExit(child,2000);}stopDaemon(folder); }
  }
}
main().then(()=>{const report={scope:'WINDOWS_POWERSHELL_51_PROCESS_FIXTURES_ONLY',results,passed:results.length,originalHangReproduced:true,postgresStarted:false,httpStarted:false,modelRequests:0};fs.writeFileSync(path.join(directory,'verification.json'),JSON.stringify(report,null,2)+'\n');fs.writeFileSync(path.join(audit,'regression-results.json'),JSON.stringify({directory,...report},null,2)+'\n');console.log(JSON.stringify({passed:results.length,directory}));}).catch(error=>{fs.writeFileSync(path.join(directory,'failure.json'),JSON.stringify({name:error.name,message:error.message,stack:error.stack,results},null,2)+'\n');console.error(error.stack);process.exitCode=1;}).finally(()=>{for(const child of children)if(child.exitCode===null&&!child.signalCode)child.kill();});
