const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createMemoryRecorder,MINIMUM_BYTES,INTERVAL_MS,MAX_SAMPLES}=require('./memory-r3.cjs');
const root=path.resolve(__dirname,'../../../../docs/audit/ai-investigation-memory-r3-20261217/memory-tests');fs.mkdirSync(root,{recursive:true});
const directory=()=>{const dir=path.join(root,randomUUID());fs.mkdirSync(dir);return dir;};
const usage=()=>({rss:123,heapUsed:45,heapTotal:67,external:8,arrayBuffers:9});
test('uses exactly the unchanged 2048MiB boundary and 500ms interval',()=>{
  assert.equal(MINIMUM_BYTES,2048*1048576);assert.equal(INTERVAL_MS,500);
  let free=MINIMUM_BYTES,violations=[];const r=createMemoryRecorder({directory:directory(),role:'test',auto:false,freeBytes:()=>free,usage,onViolation:v=>violations.push(v)});
  assert.equal(r.phase('equal_floor').underFloor,false);free--;const row=r.phase('one_byte_below');assert.equal(row.underFloor,true);assert.equal(violations.length,1);r.sample();assert.equal(violations.length,1);r.close();
});
test('persists the triggering sample and its phase before invoking the kill callback',()=>{
  const d=directory();let recorder,called=false;
  recorder=createMemoryRecorder({directory:d,role:'test',auto:false,freeBytes:()=>MINIMUM_BYTES-1,usage,context:()=>({peerPid:1234,peerPhase:'host.module_compile'}),onViolation:row=>{
    const saved=fs.readFileSync(recorder.file,'utf8').trim().split('\n').map(JSON.parse).at(-1);assert.equal(saved.sequence,row.sequence);assert.equal(saved.peerPhase,'host.module_compile');
    const trigger=JSON.parse(fs.readFileSync(path.join(d,'memory-test-'+process.pid+'-trigger.json'),'utf8'));assert.equal(trigger.availableBytes,MINIMUM_BYTES-1);called=true;
  }});recorder.phase('parent.host_spawned');assert.equal(called,true);recorder.close();
});
test('retains finite RSS/heap fields and sequence without success defaults',()=>{
  const r=createMemoryRecorder({directory:directory(),role:'test',auto:false,freeBytes:()=>MINIMUM_BYTES+100,usage});
  const row=r.phase('before_dependencies');assert.equal(row.rssBytes,123);assert.equal(row.heapUsedBytes,45);assert.equal(row.requiredAvailableMiB,2048);assert.equal(r.sample().sequence,2);r.close();
});
test('invalid memory data fails closed and does not invent a zero value',()=>{
  const failures=[];const r=createMemoryRecorder({directory:directory(),role:'test',auto:false,freeBytes:()=>NaN,usage,onFailure:e=>failures.push(e)});
  assert.equal(r.sample(),null);assert.equal(failures.length,1);assert.equal(failures[0].code,'MEMORY_OBSERVER_FAILED');assert.equal(fs.readFileSync(r.file,'utf8'),'');assert.equal(r.summary().failed,true);r.close();
});
test('bounded evidence refuses overflow instead of silently dropping samples',()=>{
  const failures=[];const r=createMemoryRecorder({directory:directory(),role:'test',auto:false,freeBytes:()=>MINIMUM_BYTES,usage,onFailure:e=>failures.push(e)});
  for(let i=0;i<MAX_SAMPLES;i++)assert.ok(r.sample());assert.equal(r.sample(),null);assert.equal(r.summary().samples,MAX_SAMPLES);assert.equal(failures[0].detail,'MEMORY_EVIDENCE_LIMIT');r.close();
});
test('host observation does not replace the independent parent guard',()=>{
  let called=false;const r=createMemoryRecorder({directory:directory(),role:'test',auto:false,enforce:false,freeBytes:()=>MINIMUM_BYTES-1,usage,onViolation:()=>{called=true;}});
  assert.equal(r.phase('host.before_dependencies').underFloor,true);assert.equal(called,false);r.close();
});
test('refuses arbitrary context fields and stops writing after close',()=>{
  const r=createMemoryRecorder({directory:directory(),role:'test',auto:false,freeBytes:()=>MINIMUM_BYTES,usage,context:()=>({secret:'must-not-record'})});
  assert.equal(r.sample(),null);assert.equal(fs.readFileSync(r.file,'utf8'),'');r.close();assert.equal(r.sample(),null);
});
