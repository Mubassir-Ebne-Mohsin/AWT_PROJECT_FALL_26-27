'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const S=require('./common.cjs'),D=require('./driver.cjs'),C=require('./check.cjs');

test('REHEARSAL_MINIMUM_MIB is exactly 768',()=>{assert.equal(S.REHEARSAL_MINIMUM_MIB,768);});

test('backend.cjs uses local memory-parent.cjs with 768MiB floor, checks S.pgDataDir(), and never loads memory-r3.cjs',()=>{
  const src=fs.readFileSync(path.join(__dirname,'backend.cjs'),'utf8');
  assert.ok(src.includes("require('./memory-parent.cjs')"),'backend must use ./memory-parent.cjs');
  assert.ok(!src.includes('memory-r3.cjs'),'backend must not use frozen memory-r3.cjs (hardcoded 2048 MiB)');
  assert.ok(src.includes('minimumAvailableMiB:S.REHEARSAL_MINIMUM_MIB'),'backend must pass S.REHEARSAL_MINIMUM_MIB');
  assert.ok(src.includes('S.pgDataDir()'));
  assert.ok(src.includes('sf_iw13r7_fixture'));
  assert.ok(src.includes('iw13r7.backend.start'));
  assert.ok(src.includes('iw13r7.backend.closed'));
});

test('driver.cjs delegates PostgreSQL lifecycle to host PowerShell, verifies postmaster.pid, uses 768MiB parent recorder, and points next start read-only to W13 build with SF_W13_PHASE=build',()=>{
  const src=fs.readFileSync(path.join(__dirname,'driver.cjs'),'utf8');
  assert.ok(src.includes('minimumAvailableMiB:S.REHEARSAL_MINIMUM_MIB'));
  assert.ok(src.includes("assert.equal(mode,'runtime','MODE_REJECTED')"));
  assert.ok(!src.includes('async function build('));
  assert.ok(!src.includes('initdb.exe'),'driver must not spawn initdb.exe inside OwnedHostTree');
  assert.ok(!src.includes('pg_ctl.exe'),'driver must not spawn pg_ctl.exe inside OwnedHostTree');
  assert.ok(src.includes("path.join(data,'postmaster.pid')"),'driver must verify host started PostgreSQL');
  assert.ok(src.includes("postgres-intent.json"),'driver must verify postgres-intent.json');
  assert.ok(src.includes('pgManagedByHost:true'));
  assert.ok(src.includes('if(!cleanProcesses||(api&&!apiClean)||!redisStopped)'));
  const ps=fs.readFileSync(path.join(S.audit,'Run-WorkspaceRehearsal.ps1'),'utf8');
  assert.ok(ps.includes('Invoke-PgUtility'),'launcher must run PG utilities via Invoke-PgUtility');
  assert.ok(ps.includes('initdb.exe'));
  assert.ok(ps.includes('pg_ctl.exe'));
  assert.ok(ps.includes('pg-stop-host.json'));
  assert.ok(ps.includes('shared_buffers=16MB'));
  assert.ok(ps.includes('$null=$proc.Handle'),'Invoke-PgUtility must cache $proc.Handle before WaitForExit for PS5 ExitCode');
  assert.ok(ps.includes('$proc.WaitForExit()'),'Invoke-PgUtility must call parameterless WaitForExit() after timeout wait');
  const spec=D.nextStartSpec();
  assert.equal(spec.cwd,path.join(S.W13_BUILD_RUN,'source/web'));
  assert.ok(spec.args.includes('--max-old-space-size=384'));
  assert.ok(spec.args.includes('start'));
  assert.ok(spec.args.includes(path.join(S.W13_BUILD_RUN,'source/web')));
  assert.equal(spec.env.SF_W13_PHASE,'build');
  assert.equal(spec.env.NODE_ENV,'production');
  assert.equal(spec.env.NEXT_PUBLIC_API_URL,'http://127.0.0.1:55448/v1');
});

test('W13 binding assertSnapshot passes read-only for SF_W13_PHASE=build and fails closed for rehearsal',()=>{
  const w13Binding=require('../investigation-workspace-w13/binding.cjs');
  const project=path.join(S.W13_BUILD_RUN,'source/web');
  assert.equal(w13Binding.assertSnapshot(project,'build'),true);
  assert.throws(()=>w13Binding.assertSnapshot(project,'rehearsal'));
});

test('verifyBuild passes read-only against the sealed W13 build and matches pinned hashes',async()=>{
  const binding=await C.verifyBuild();
  assert.equal(binding.buildManifestSha256,S.W13_BUILD_MANIFEST_SHA256);
  assert.equal(binding.buildEvidenceSha256,S.W13_BUILD_EVIDENCE_SHA256);
});

test('memory() validates both parent and host logs at 768MiB and rejects 767.99MiB in either role',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-iw13r7-mem-'));
  const memDir=path.join(dir,'rehearsal-memory');
  fs.mkdirSync(memDir);
  try{
    const writeLog=(role,pid,avail)=>fs.writeFileSync(path.join(memDir,`memory-${role}-${pid}.jsonl`),JSON.stringify({sequence:1,role,pid,availableMiB:avail,requiredAvailableMiB:768,underFloor:false})+'\n');
    writeLog('parent',101,768);
    writeLog('host',202,768);
    C.memory(dir,'rehearsal');
    fs.writeFileSync(path.join(memDir,'memory-host-202.jsonl'),JSON.stringify({sequence:1,role:'host',pid:202,availableMiB:767.99,requiredAvailableMiB:768,underFloor:false})+'\n');
    assert.throws(()=>C.memory(dir,'rehearsal'),/MEMORY_FLOOR/);
  }finally{
    for(const n of fs.readdirSync(memDir))fs.unlinkSync(path.join(memDir,n));
    fs.rmdirSync(memDir);
    fs.rmdirSync(dir);
  }
});

test('cleanup.cjs requires cleanup authority and verifies Redis identity before removal',()=>{
  const src=fs.readFileSync(path.join(__dirname,'cleanup.cjs'),'utf8');
  assert.ok(src.includes('assertCleanupAuthority()'));
  assert.ok(src.includes('S.verifyRedis'));
});

test('driver.cjs runtime() verifies derived W13 build before and after and checks empty model ledger',()=>{
  const src=D.runtime.toString();
  assert.ok(src.indexOf('verifyDerivedBuild()')>=0);
  assert.ok(src.indexOf('verifyDerivedBuild()')!==src.lastIndexOf('verifyDerivedBuild()'));
  assert.ok(src.includes('nextStartSpec()'));
  assert.ok(src.includes('ai_investigation_model_requests'));
  assert.ok(src.includes('S.SCOPE'));
});

test('check.cjs verifyRehearsal() enforces pg-stop-host.json pgStopped and postmasterPidAbsent',()=>{
  const src=C.verifyRehearsal.toString();
  assert.ok(src.includes("pg-stop-host.json"),'must read pg-stop-host.json');
  assert.ok(src.includes("assert.equal(pgStop.pgStopped,true,'PG_STOP_UNVERIFIED')"),'must enforce pgStopped');
  assert.ok(src.includes("assert.equal(pgStop.postmasterPidAbsent,true,'PG_POSTMASTER_PRESENT')"),'must enforce postmasterPidAbsent');
});
