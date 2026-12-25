import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { POLICY, VERSION, hash, validateRequest, checkLimits, quoteWindows, assertInactiveBuildPlan } from './contract.mjs';
import { FakeHostController } from './host-model.mjs';
import { checkNativeSource } from './source-check.mjs';

const source=fs.readFileSync(new URL('./OwnedHostTreeV6.cs',import.meta.url),'utf8');
const clone=x=>structuredClone(x);
function request(){return{image:'C:\\Node\\node.exe',args:['C:\\repo\\driver.mjs','--owned'],cwd:'C:\\repo',ownedDirectory:'C:\\Temp\\pilot',output:'C:\\Temp\\pilot\\stdout.log',error:'C:\\Temp\\pilot\\stderr.log',environment:['SystemRoot=C:\\Windows','WINDIR=C:\\Windows','TEMP=C:\\Temp\\pilot','TMP=C:\\Temp\\pilot'],imageSha256:'a'.repeat(64),workMs:300000,cleanupMs:30000};}
function limits(){return{flags:POLICY.requiredFlags,jobCommitBytes:POLICY.jobCommitBytes,processCommitBytes:POLICY.processCommitBytes,activeProcessLimit:POLICY.maxActiveProcesses};}
function fake(patch={}){
  const api={kind:'FAKE_NATIVE_V6',clock:0,trace:[],values:limits(),sample:{rootExited:false,active:1,pids:[100]},
    now(){return this.clock;},createJob(){this.trace.push('job');return 1;},setLimits(){this.trace.push('set');return true;},readLimits(){this.trace.push('read');return this.values;},
    createSuspendedInJob(){this.trace.push('create-suspended-job');return 100;},isMember(){this.trace.push('membership');return true;},snapshot(){this.trace.push('snapshot');return this.sample;},
    resume(){this.trace.push('resume');return true;},terminate(){this.trace.push('terminate');return true;},
    waitForExit(){this.trace.push('wait');this.sample={rootExited:true,active:0,pids:[]};return true;},close(){this.trace.push('close');return true;},...patch};return api;
}
function buildPlan(){return{format:'RL_SV_V6_SOURCE_BUILD_PLAN_1',contractVersion:VERSION,sourceSha256:'a'.repeat(64),policyHash:hash(POLICY),buildAuthorized:false,nativeLoadingAuthorized:false,physicalExecutionAuthorized:false,nativeCompiled:false,compiler:{architecture:'x64',sha256:'b'.repeat(64)},references:[{},{}],output:{overwriteExisting:false,location:'FRESH_OWNER_APPROVED_TEMP_DIRECTORY'},arguments:['/platform:x64','/target:library','/warnaserror+']};}

test('C# structural checks pass without compiling or loading it',()=>{
  const r=checkNativeSource(source);assert(r.sourceStructureChecked);assert.equal(r.compiled,false);assert.equal(r.nativeLoaded,false);assert.equal(r.nativeQualified,false);
});
test('memory policy is committed bytes, not physical RAM, with two active processes',()=>{
  assert.equal(POLICY.jobCommitBytes,256*1024*1024);assert.equal(POLICY.processCommitBytes,POLICY.jobCommitBytes);assert.equal(POLICY.maxActiveProcesses,2);
  assert.equal(POLICY.requiredFlags,0x2308);assert.equal(POLICY.rssHardCapSupported,false);assert.equal(POLICY.rssMonitoringRequired,true);
});
test('requests require explicit local owned paths and complete allowlisted environment',()=>{
  assert.deepEqual(validateRequest(request()),request());
  for(const change of [{image:'\\\\remote\\node.exe'},{image:'C:\\Node\\cmd.exe'},{output:'C:\\other\\out.log'},{error:request().output},{workMs:300001},{cleanupMs:30001},{imageSha256:'bad'},{unexpected:true}])assert.throws(()=>validateRequest({...request(),...change}));
});
test('inherited options, duplicate environment names and temporary escape are refused',()=>{
  for(const environment of [[],[...request().environment,'NODE_OPTIONS=--inspect'],['SystemRoot=C:\\Windows','WINDIR=C:\\Windows','TEMP=C:\\Temp\\pilot','temp=C:\\Temp\\pilot'],['SystemRoot=C:\\Windows','WINDIR=C:\\Windows','TEMP=C:\\outside','TMP=C:\\Temp\\pilot']])assert.throws(()=>validateRequest({...request(),environment}));
  assert.throws(()=>validateRequest({...request(),args:['bad\0arg']}));
});
test('Windows argument quotation retains spaces, quotes and trailing backslashes',()=>{
  for(const [input,expected] of [['','""'],['hello world','"hello world"'],['a"b','"a\\"b"'],['C:\\tail\\','"C:\\tail\\\\"'],['a\\"b','"a'+'\\'.repeat(3)+'"b"']])assert.equal(quoteWindows(input),expected);
});
test('fake creation reads limits before atomic suspended launch and before resume',()=>{
  const n=fake(),h=new FakeHostController(n).create(request());
  assert.deepEqual(n.trace,['job','set','read','create-suspended-job','membership']);h.resume();
  assert.deepEqual(n.trace.slice(5),['read','membership','snapshot','resume']);assert.equal(h.state,'running');
});
test('limit-setting failure never creates or resumes a root',()=>{
  const n=fake({setLimits(){this.trace.push('set');return false;}}),h=new FakeHostController(n);
  assert.throws(()=>h.create(request()),/SET_LIMITS/);assert(!n.trace.includes('create-suspended-job'));assert(!n.trace.includes('resume'));assert.equal(h.verified,false);
});
test('each readback mismatch fails before creation, including larger limits',()=>{
  for(const key of ['flags','jobCommitBytes','processCommitBytes','activeProcessLimit']){
    const n=fake();n.values[key]++;const h=new FakeHostController(n);
    assert.throws(()=>h.create(request()),/LIMIT_READBACK/);assert(!n.trace.includes('create-suspended-job'));assert(n.trace.includes('terminate'));
  }
});
test('membership failure kills/closes the suspended tree and never resumes',()=>{
  const n=fake({isMember(){return false;}}),h=new FakeHostController(n);
  assert.throws(()=>h.create(request()),/ROOT_NOT_IN_JOB/);assert(!n.trace.includes('resume'));assert(n.trace.includes('terminate'));assert(n.trace.includes('close'));assert.equal(h.verified,false);
});
test('resume rechecks readback, membership and root exit rather than trusting creation',()=>{
  for(const failure of ['limits','membership','exit']){
    const n=fake(),h=new FakeHostController(n).create(request());
    if(failure==='limits')n.values.activeProcessLimit=3;
    if(failure==='membership')n.isMember=()=>false;
    if(failure==='exit')n.sample={rootExited:true,active:0,pids:[]};
    assert.throws(()=>h.resume());assert(!n.trace.includes('resume'));assert.equal(h.verified,false);
  }
});
test('expired or regressed fake clock refuses resume',()=>{
  for(const clock of [300000,-1]){const n=fake(),h=new FakeHostController(n).create(request());n.clock=clock;assert.throws(()=>h.resume(),/RESUME|CLOCK/);assert(!n.trace.includes('resume'));}
});
test('root exit alone cannot prove zero descendants',()=>{
  for(const sample of [{rootExited:true,active:1,pids:[101]},{rootExited:true,active:0,pids:[101]},{rootExited:false,active:0,pids:[]}]){
    const n=fake(),h=new FakeHostController(n).create(request());n.sample=sample;
    assert.throws(()=>h.closeVerified(),/UNVERIFIED_TREE/);assert.equal(h.verified,false);
  }
});
test('successful fake cleanup terminates, waits, proves emptiness and then closes',()=>{
  const n=fake(),h=new FakeHostController(n).create(request());h.resume();const result=h.cleanup(1000);
  assert.equal(h.state,'closed');assert(result.modelCleanupVerified);assert.equal(result.nativeQualified,false);assert.equal(result.physicalExecuted,false);
  assert(n.trace.indexOf('terminate')<n.trace.indexOf('wait'));assert(n.trace.indexOf('wait')<n.trace.indexOf('close'));
});
test('timeout, query and termination failures never become verified cleanup',()=>{
  for(const fault of ['timeout','query','kill']){
    const n=fake(),h=new FakeHostController(n).create(request());
    if(fault==='timeout')n.waitForExit=()=>false;
    if(fault==='query')n.snapshot=()=>{throw Error('QUERY_FAILED');};
    if(fault==='kill')n.terminate=()=>false;
    assert.throws(()=>h.cleanup(1000));assert.equal(h.verified,false);assert.equal(h.state,'failed');
  }
});
test('cleanup is bounded and handle-close failure is not accepted',()=>{
  for(const timeout of [0,-1,30001,Infinity]){const h=new FakeHostController(fake()).create(request());assert.throws(()=>h.cleanup(timeout),/BOUNDS/);}
  const n=fake(),h=new FakeHostController(n).create(request());n.close=()=>false;assert.throws(()=>h.cleanup(1),/HANDLE_CLOSE/);assert.equal(h.verified,false);
});
test('fake watchdog cannot fire early and cannot certify native behavior',()=>{
  const n=fake(),h=new FakeHostController(n).create(request());assert.throws(()=>h.expire(),/EARLY_WATCHDOG/);n.clock=300000;
  assert.equal(h.expire().nativeQualified,false);assert.throws(()=>new FakeHostController({kind:'REAL_NATIVE'}),/FAKE_TRANSPORT_ONLY/);
});
test('inactive build plan cannot silently authorize compilation, loading or execution',()=>{
  assert(assertInactiveBuildPlan(buildPlan()));
  for(const key of ['buildAuthorized','nativeLoadingAuthorized','physicalExecutionAuthorized','nativeCompiled'])assert.throws(()=>assertInactiveBuildPlan({...buildPlan(),[key]:true}),/SOURCE_ONLY/);
});

const sourceFaults=[
  ['S01_NO_JOB_MEMORY_FLAG','0x00000200U','0x00000000U'],
  ['S02_ENLARGED_JOB_CAP','lim.JobMemoryLimit = new UIntPtr(JobCommitLimitBytes)','lim.JobMemoryLimit = new UIntPtr(536870912UL)'],
  ['S03_ENLARGED_PROCESS_COUNT','ActiveProcessLimit = 2U','ActiveProcessLimit = 32U'],
  ['S04_UNSUSPENDED_CREATE','NativeMethods.CREATE_SUSPENDED | NativeMethods.EXTENDED_STARTUPINFO_PRESENT','NativeMethods.EXTENDED_STARTUPINFO_PRESENT'],
  ['S05_NO_ATOMIC_JOB_LIST','Attribute(attrs, 0x2000D, jobs, IntPtr.Size);','/* atomic membership disabled */'],
  ['S06_NO_PRECREATE_READBACK','tree.VerifyInstalledLimits();','/* precreate readback disabled */'],
  ['S07_NO_RESUME_READBACK','VerifyInstalledLimits(); VerifyMembership();','VerifyMembership();'],
  ['S08_IGNORED_MEMBERSHIP','if (!member)','if (false)'],
  ['S09_INHERITED_ENVIRONMENT','environment, cwd, ref si','IntPtr.Zero, cwd, ref si'],
  ['S10_UNVERIFIED_CLOSE','disposed || !HasExited','disposed'],
  ['S11_DESCENDANT_LIST_IGNORED','RootExited && ActiveProcesses == 0 && ProcessIds.Length == 0','RootExited && ActiveProcesses == 0'],
  ['S12_UNBOUNDED_CLEANUP','timeoutMs < 1 || timeoutMs > cleanupBudgetMs','timeoutMs < 1'],
  ['S13_IMAGE_HASH_IGNORED','actualHash, expectedImageSha256','actualHash, actualHash'],
  ['S14_ENV_ALLOWLIST_EXPANDED','entries.Length != 4','entries.Length > 8'],
  ['S15_NON_MONOTONIC_CLOCK','Stopwatch.GetTimestamp()','DateTime.UtcNow.Ticks'],
  ['S16_SWALLOWED_RESUME_FAILURE','catch { EmergencyClose(); throw; }','catch { }'],
  ['S17_EARLY_TIMER_KILL','if (now < tree.cutoff)','if (false)'],
];
for(const [id,before,after] of sourceFaults)test(`baseline-gated source fault ${id}`,()=>{
  checkNativeSource(source);assert(source.includes(before));assert.throws(()=>checkNativeSource(source.replace(before,after)));
});
async function modelFault(before,after){
  const url=new URL('./host-model.mjs',import.meta.url);let body=fs.readFileSync(url,'utf8');assert(body.includes(before));
  body=body.replace(before,after).replace("from './contract.mjs'",`from '${new URL('./contract.mjs',import.meta.url).href}'`);
  return import('data:text/javascript;base64,'+Buffer.from(body).toString('base64'));
}
test('baseline-gated fake fault M01 skipped limit readback',async()=>{
  const verify=Class=>{const n=fake();n.values.jobCommitBytes++;assert.throws(()=>new Class(n).create(request()),/LIMIT_READBACK/);};
  verify(FakeHostController);const bad=await modelFault('checkLimits(this.native.readLimits(this.job));','/* deliberately ignored readback */');assert.throws(()=>verify(bad.FakeHostController));
});
test('baseline-gated fake fault M02 ignored wait failure',async()=>{
  const verify=Class=>{const n=fake(),h=new Class(n).create(request());n.sample={rootExited:true,active:0,pids:[]};n.waitForExit=()=>false;assert.throws(()=>h.cleanup(1000),/CLEANUP_TIMEOUT/);};
  verify(FakeHostController);const bad=await modelFault("check(this.native.waitForExit(this.job,timeoutMs)===true,'CLEANUP_TIMEOUT');",'this.native.waitForExit(this.job,timeoutMs);');assert.throws(()=>verify(bad.FakeHostController));
});
test('baseline-gated fake fault M03 root-only cleanup proof',async()=>{
  const verify=Class=>{const n=fake(),h=new Class(n).create(request());n.sample={rootExited:true,active:1,pids:[101]};assert.throws(()=>h.closeVerified(),/UNVERIFIED_TREE/);};
  verify(FakeHostController);const bad=await modelFault('return s.rootExited&&s.active===0&&s.pids.length===0;','return s.rootExited;');assert.throws(()=>verify(bad.FakeHostController));
});
