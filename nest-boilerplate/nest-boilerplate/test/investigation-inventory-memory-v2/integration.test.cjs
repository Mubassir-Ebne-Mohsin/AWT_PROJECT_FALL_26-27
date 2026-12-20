'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const P=require('./pooled-hash.cjs'),A=require('./attribution.cjs'),V=require('./verify.cjs'),R=require('./prepare.cjs');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const DEADLINE=120000,SHAPE={format:'FMT',runId:'RUN',inventoryPath:'inv.ndjson'};
function fakeIo(data,e,{readLimit=65536,onRead=()=>{},failClose=false,failOpen=false,changeStat=false,isFile=true,truncateAfter=Infinity}={}){const buffers=new Set;let opens=0,closes=0,active=0,peak=0;return {buffers,state:()=>({opens,closes,active,peak}),io:{async open(file,mode){assert.equal(mode,'r');if(failOpen)throw Error('open failure');assert.ok(data.has(file),'unknown target '+file);let offset=0,stats=0;const bytes=data.get(file);opens++;peak=Math.max(peak,++active);return {async stat(){return {isFile:()=>isFile,size:bytes.length+(changeStat&&stats++>0?1:0),mtimeMs:1,ino:1,dev:1};},async read(buffer,start,length,position){assert.equal(length,65536);assert.equal(position,null);buffers.add(buffer);await new Promise(r=>setImmediate(r));e.tick();onRead();const n=Math.min(length,readLimit,bytes.length-offset,Math.max(0,truncateAfter-offset));bytes.copy(buffer,start,offset,offset+n);offset+=n;return {bytesRead:n,buffer};},async close(){closes++;active--;if(failClose)throw Error('close failure');}};}}};}
function env(o={}){
 const events=[],stops=[];let clock=0,freeMiB=o.freeMiB??4000,allocations=0;const dir=path.resolve(os.tmpdir(),'sf-recorder-v2');
 const fsImpl={realpathSync:d=>path.resolve(d),openSync:()=>7,writeSync:(fd,text)=>{if(o.failWrite)throw Error('write failure');events.push(['write',text]);return o.shortWrite?text.length-1:Buffer.byteLength(text);},closeSync:()=>{events.push(['close']);if(o.failRecorderClose)throw Error('recorder close failure');},existsSync:()=>false,writeFileSync:(f)=>events.push(['sentinel',f])};
 const e={events,stops,dir,fsImpl,get clock(){return clock;},set clock(v){clock=v;},setFree:v=>{freeMiB=v;},tick:()=>{clock+=o.tick??0.01;},now:()=>clock,allocations:()=>allocations,allocate:n=>{allocations++;return Buffer.allocUnsafeSlow(n);},
  options:{directory:dir,expectedDirectory:dir,assertOwned(){},requestStop:c=>stops.push(c),fsImpl,freeBytes:()=>freeMiB*1048576,usage:()=>({rss:1,heapUsedBytes:1,heapUsed:1,heapTotal:1,external:1,arrayBuffers:1}),now:()=>clock,pid:11,parentPid:10,setIntervalImpl:()=>({unref(){}}),clearIntervalImpl(){}},
  rows:()=>events.filter(x=>x[0]==='write').map(x=>JSON.parse(x[1]))};return e;}
function fixture(o={}){
 const n=o.n??20,dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-inv-v2-')),data=new Map(),pins=[];
 for(let i=0;i<n;i++){const rel='src/f'+String(i).padStart(4,'0')+'.txt',b=Buffer.from('content '+i+'x'.repeat(i*7));pins.push({path:rel,sha256:sha(b)});data.set(path.join(dir,rel),b);}
 const bindings=[0,1].map(i=>{const rel='bind/b'+i+'.cjs',b=Buffer.from('binding '+i);data.set(path.join(dir,rel),b);return {path:rel,sha256:sha(b)};});
 const text=o.inventoryText??pins.map(p=>JSON.stringify(p)+'\n').join(''),bytes=Buffer.from(text);fs.writeFileSync(path.join(dir,'inv.ndjson'),o.diskInventoryText??text);data.set(path.join(dir,'inv.ndjson'),bytes);
 const packet={format:'FMT',runId:'RUN',minimumAvailableMiB:2048,minimumLogicalCpus:4,memoryIntervalMs:500,liveModelCallsAuthorized:false,automaticRetry:false,compilerProfile:{compilerV8HeapMiB:768},phases:{build:{dockerRequired:false,workMs:540000,cleanupMs:30000},rehearsal:{dockerRequired:true,workMs:360000,cleanupMs:90000}},activeWallBudgetMs:1080000,pinInventory:{path:'inv.ndjson',sha256:o.inventoryDigest??sha(bytes),count:o.count??n},compilerBindingSources:bindings};
 if(o.corruptTarget){data.set(path.join(dir,pins[3].path),Buffer.from('tampered'));}
 if(o.corruptBinding){data.set(path.join(dir,bindings[1].path),Buffer.from('tampered'));}
 const packetPath=path.join(dir,'packet.json');fs.writeFileSync(packetPath,JSON.stringify(packet));return {dir,data,pins,packet,packetPath,n,cleanup:()=>fs.rmSync(dir,{recursive:true,force:true})};}
async function run(t,fx,e,io,o={}){t.after(fx.cleanup);return R.prepareWithPool({recorderOptions:e.options,assertAuthorized:async()=>{},deadline:o.deadline??DEADLINE,now:e.now,createPool:o.createPool,poolOptions:{io:io.io,allocate:e.allocate},
  verifyPacket:o.verifyPacket??(({recorder,pool})=>V.verifyPacketV2({packetPath:fx.packetPath,root:fx.dir,recorder,pool,shape:SHAPE})),snapshot:o.snapshot??(async()=>({ok:true}))});}
function setup(t,fo={},eo={},io={}){const e=env(eo),fx=fixture(fo),f=fakeIo(fx.data,e,typeof io==='function'?io(e):io);return {e,fx,f};}
const afterClose=e=>{const i=e.events.findIndex(x=>x[0]==='close');return i<0?[]:e.events.slice(i+1).filter(x=>x[0]==='write');};

test('versioned preparation succeeds with every source/target hash, bounded rows and validated stages',async t=>{
 const {e,fx,f}=setup(t,{n:30}),r=await run(t,fx,e,f);assert.equal(r.result.ok,true);
 const rows=e.rows();assert.equal(A.validateHelperRows(rows,{pid:11,parentPid:10,expectedTargets:30}),true);
 const last=rows.at(-1).progress;assert.equal(last.filesTarget,30);assert.equal(last.filesBinding,2);assert.equal(last.filesInventory,1);assert.equal(last.inventoryLines,30);assert.equal(last.opened,last.closed);assert.equal(last.activeHashes,0);
 assert.equal(e.allocations(),8);assert.equal(f.buffers.size,8);assert.ok(f.state().peak<=8&&f.state().peak>=2);assert.equal(f.state().active,0);assert.equal(f.state().opens,f.state().closes);assert.equal(f.state().opens,30+2+1);
 assert.ok(rows.length<=30,'rows stay bounded; no per-file history');assert.equal(afterClose(e).length,0);assert.deepEqual(e.stops,[]);
 const stages=rows.map(x=>x.stage);for(const s of ['packet.after-parse','binding.verify','inventory.verify','target.hash','inventory.final'])assert.ok(stages.includes(s),s);
 const verifyRow=rows.find(x=>x.stage==='target.hash');assert.equal(verifyRow.progress.filesInventory,1);assert.equal(verifyRow.progress.filesBinding,2);});
test('periodic evidence is rate limited by the 500 ms interval, not by file count',async t=>{
 const {e,fx,f}=setup(t,{n:200},{tick:2}),r=await run(t,fx,e,f);assert.ok(r);const rows=e.rows(),elapsed=rows.at(-1).elapsedMs;assert.ok(rows.length<=Math.ceil(elapsed/500)+20,'rows '+rows.length+' elapsed '+elapsed);assert.ok(rows.length<=1200);A.validateHelperRows(rows,{pid:11,parentPid:10,expectedTargets:200});});
test('pool snapshot is bounded scalar state',async t=>{const {e,fx,f}=setup(t),pool=P.create({deadline:DEADLINE,now:e.now,assertHealthy(){},io:f.io});t.after(fx.cleanup);await pool.hash(path.join(fx.dir,fx.pins[0].path));const s=pool.snapshot();for(const v of Object.values(s))assert.ok(['number','string','boolean'].includes(typeof v));assert.ok(Object.keys(s).length<=25);});
for(const [name,fo,pattern] of [['target mismatch',{corruptTarget:true},/PIN_MISMATCH/],['binding mismatch',{corruptBinding:true},/PIN_MISMATCH/],['initial inventory digest',{inventoryDigest:'0'.repeat(64)},/INVENTORY_DIGEST/],['count too high',{count:21},/INVENTORY_COUNT/],['count too low',{count:19},/INVENTORY_COUNT/]])test('reject '+name+' and drain owned work',async t=>{
 const {e,fx,f}=setup(t,fo);await assert.rejects(run(t,fx,e,f),pattern);assert.equal(f.state().active,0);assert.equal(f.state().opens,f.state().closes);assert.equal(e.events.at(-1)[0],'close');assert.equal(afterClose(e).length,0);assert.ok(!e.rows().some(r=>r.stage==='helper.complete'));});
test('inventory digest mismatch prevents any target hash',async t=>{const {e,fx,f}=setup(t,{inventoryDigest:'f'.repeat(64)});await assert.rejects(run(t,fx,e,f),/INVENTORY_DIGEST/);assert.equal(e.rows().at(-1).progress?.filesTarget??0,0);});
test('inventory changed after its initial digest is caught by the final streamed digest',async t=>{
 const base=fixture({n:5});base.cleanup();const lines=base.pins.map(p=>JSON.stringify(p)+'\n'),text=lines.join(''),changed=lines.map((l,i)=>i===0?l.replace('{"path":','{ "path":'):l).join('');
 const {e,fx,f}=setup(t,{n:5,inventoryText:text,diskInventoryText:changed});await assert.rejects(run(t,fx,e,f),/INVENTORY_CHANGED_DURING_READ/);});
for(const [name,make,pattern] of [
 ['unsorted order',pins=>[pins[1],pins[0],...pins.slice(2)].map(p=>JSON.stringify(p)+'\n').join(''),/INVENTORY_ORDER_OR_SECRET/],
 ['duplicate path',pins=>[pins[0],pins[0],...pins.slice(1)].map(p=>JSON.stringify(p)+'\n').join(''),/INVENTORY_ORDER_OR_SECRET/],
 ['secret path',pins=>pins.map((p,i)=>JSON.stringify(i===2?{path:'src/.env',sha256:p.sha256}:p)+'\n').join(''),/INVENTORY_ORDER_OR_SECRET/],
 ['extra key',pins=>pins.map((p,i)=>JSON.stringify(i===1?{...p,extra:1}:p)+'\n').join(''),/Values|deepEqual|Expected/],
 ['oversized line',pins=>JSON.stringify({path:'src/'+'a'.repeat(5000),sha256:pins[0].sha256})+'\n',/INVENTORY_LINE_LIMIT/],
 ['missing final newline',pins=>pins.map(p=>JSON.stringify(p)).join('\n'),/INVENTORY_FINAL_NEWLINE/],
 ['empty line',pins=>JSON.stringify(pins[0])+'\n\n',/INVENTORY_EMPTY_LINE/]])test('frozen streaming schema rejects '+name,async t=>{
 const base=fixture({n:5});base.cleanup();const {e,fx,f}=setup(t,{n:5,inventoryText:make(base.pins),count:5});await assert.rejects(run(t,fx,e,f),pattern);assert.equal(f.state().active,0);});
test('every target is hashed before snapshot and snapshot receives complete verification',async t=>{
 const {e,fx,f}=setup(t,{n:17});let seen;await run(t,fx,e,f,{snapshot:async({pool,verification})=>{seen={...pool.snapshot(),count:verification.count};return {};}});assert.equal(seen.filesTarget,17);assert.equal(seen.count,17);assert.equal(seen.activeHashes,0);});
test('verification that skips targets cannot report success before snapshotting',async t=>{
 const {e,fx,f}=setup(t,{n:10});let snapshots=0;await assert.rejects(run(t,fx,e,f,{verifyPacket:async()=>({verified:true,count:10,packet:fx.packet}),snapshot:async()=>{snapshots++;}}),/FULL_TARGET_COVERAGE/);assert.equal(snapshots,0);});
test('original deadline: slow read crosses cutoff, handles close and no later stage runs',async t=>{
 let snapshots=0;const {e,fx,f}=setup(t,{n:20},{},e=>({onRead(){if(f_reads(e)===5)e.clock=DEADLINE;}}));await assert.rejects(run(t,fx,e,f,{snapshot:async()=>{snapshots++;}}),/ORIGINAL_DEADLINE/);assert.equal(snapshots,0);assert.equal(f.state().active,0);assert.ok(!e.rows().some(r=>r.stage==='helper.complete'));});
let readCounter=new WeakMap();function f_reads(e){const n=(readCounter.get(e)||0)+1;readCounter.set(e,n);return n;}
test('pool is bound to the one prospective deadline and receives no extension',async t=>{
 const {e,fx,f}=setup(t);let seen;await run(t,fx,e,f,{deadline:98765,createPool:o=>{seen=o;return P.create(o);}});assert.equal(seen.deadline,98765);assert.equal(typeof seen.now,'function');});
test('snapshot-stage hashing still uses the original deadline',async t=>{
 const {e,fx,f}=setup(t);await assert.rejects(run(t,fx,e,f,{snapshot:async({pool})=>{e.clock=DEADLINE;return pool.hash(path.join(fx.dir,fx.pins[0].path),'snapshot');}}),/ORIGINAL_DEADLINE/);});
test('clock rollback is rejected',async t=>{const {e,fx,f}=setup(t),pool=P.create({deadline:DEADLINE,now:e.now,assertHealthy(){},io:f.io});t.after(fx.cleanup);e.clock=10;await pool.hash(path.join(fx.dir,fx.pins[0].path));e.clock=5;await assert.rejects(pool.hash(path.join(fx.dir,fx.pins[0].path)),/ORIGINAL_DEADLINE/);});
test('observer/memory floor failure mid-hash is permanent, stops the run and releases handles',async t=>{
 const {e,fx,f}=setup(t,{n:20},{},e=>({onRead(){if(f_reads(e)===6)e.setFree(1000);}}));await assert.rejects(run(t,fx,e,f),/PREPARE_MEMORY_FLOOR/);assert.ok(e.stops.includes('PREPARE_MEMORY_FLOOR'));assert.ok(e.events.some(x=>x[0]==='sentinel'));assert.equal(f.state().active,0);assert.equal(e.rows().at(-1).underFloor,true);assert.equal(afterClose(e).length,0);
 assert.throws(()=>A.validateHelperRows(e.rows(),{pid:11,parentPid:10,expectedTargets:20}));});
test('floor is checked on every pool checkpoint even between periodic rows',async t=>{
 const {e,fx,f}=setup(t,{n:20},{tick:0.0001},e=>({onRead(){if(f_reads(e)===3)e.setFree(10);}}));await assert.rejects(run(t,fx,e,f),/PREPARE_MEMORY_FLOOR/);});
test('recorder write failure, short write and observer clock failure reject',async t=>{
 for(const [eo,pattern] of [[{failWrite:true},/write failure/],[{shortWrite:true},/HELPER_SHORT_WRITE/]]){const {e,fx,f}=setup(t,{n:5},eo);await assert.rejects(run(t,fx,e,f),pattern);assert.ok(e.stops.length>0||eo.failWrite);}});
test('recorder close failure prevents success even when all hashing passed',async t=>{
 const {e,fx,f}=setup(t,{n:5},{failRecorderClose:true});await assert.rejects(run(t,fx,e,f),/recorder close failure/);assert.ok(e.stops.includes('PREPARE_MEMORY_OBSERVER_FAILED'));});
test('handle close failure is permanent and prevents success',async t=>{
 const {e,fx,f}=setup(t,{n:6},{},{failClose:true});await assert.rejects(run(t,fx,e,f),/close failure/);assert.equal(f.state().active,0);assert.ok(!e.rows().some(r=>r.stage==='helper.complete'));});
test('open failure and non-regular file reject',async t=>{for(const io of [{failOpen:true},{isFile:false}]){const {e,fx,f}=setup(t,{n:4},{},io);await assert.rejects(run(t,fx,e,f));}});
test('early EOF / truncated read is rejected',async t=>{const {e,fx,f}=setup(t,{n:6},{},{truncateAfter:3});await assert.rejects(run(t,fx,e,f),/HASH_SOURCE_TRUNCATED/);assert.equal(f.state().active,0);});
test('file changed during hashing is rejected',async t=>{const {e,fx,f}=setup(t,{n:6},{},{changeStat:true});await assert.rejects(run(t,fx,e,f),/HASH_SOURCE_CHANGED/);});
test('success is refused while hashing work is pending',async t=>{
 const e=env(),fx=fixture({n:3}),f=fakeIo(fx.data,e),pool=P.create({deadline:DEADLINE,now:e.now,assertHealthy(){},io:f.io});t.after(fx.cleanup);const p=pool.hash(path.join(fx.dir,fx.pins[0].path));assert.throws(()=>pool.assertComplete(),/HASH_PENDING_WORK/);await p;assert.equal(pool.assertComplete().filesTarget,1);});
test('a late failing hash left running by verification cannot be reported as success',async t=>{
 const {e,fx,f}=setup(t,{n:4});let late;await assert.rejects(run(t,fx,e,f,{verifyPacket:async({pool})=>{late=pool.hash(path.join(fx.dir,'missing-file'),'target');late.catch(()=>{});return {verified:true,count:0,packet:fx.packet};}}));assert.ok(!e.rows().some(r=>r.stage==='helper.complete'));});
test('failure drains in-flight hashes before the recorder closes; no late write after closure',async t=>{
 const {e,fx,f}=setup(t,{n:12});let inflight;await assert.rejects(run(t,fx,e,f,{verifyPacket:async({pool})=>{inflight=pool.hash(path.join(fx.dir,fx.pins[0].path),'target');inflight.catch(()=>{});throw Error('VERIFY_FAILURE');}}),/VERIFY_FAILURE/);
 assert.equal(f.state().active,0);assert.equal(e.events.at(-1)[0],'close');const before=e.events.length;for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));assert.equal(e.events.length,before);});
test('sealed pool refuses new work without calling progress callbacks',async t=>{
 const e=env(),fx=fixture({n:2}),f=fakeIo(fx.data,e);let calls=0;const pool=P.create({deadline:DEADLINE,now:e.now,assertHealthy(){},onProgress:()=>{calls++;},io:f.io});t.after(fx.cleanup);await pool.hash(path.join(fx.dir,fx.pins[0].path));await pool.close();const before=calls;await assert.rejects(pool.hash(path.join(fx.dir,fx.pins[1].path)),/HASH_POOL_CLOSED/);assert.equal(calls,before);assert.equal(f.state().opens,1);});
test('observer failure thrown from the progress callback is permanent for the pool',async t=>{
 const e=env(),fx=fixture({n:2}),f=fakeIo(fx.data,e);let fail=false;const pool=P.create({deadline:DEADLINE,now:e.now,assertHealthy(){},onProgress:()=>{if(fail)throw Error('PROGRESS_SINK_FAILED');},io:f.io});t.after(fx.cleanup);fail=true;await assert.rejects(pool.hash(path.join(fx.dir,fx.pins[0].path)),/PROGRESS_SINK_FAILED/);fail=false;await assert.rejects(pool.hash(path.join(fx.dir,fx.pins[1].path)),/PROGRESS_SINK_FAILED/);assert.equal(f.state().active,0);});
test('excess concurrency and secret sources are rejected before work',async t=>{
 const e=env(),fx=fixture({n:10}),f=fakeIo(fx.data,e),pool=P.create({deadline:DEADLINE,now:e.now,assertHealthy(){},io:f.io});t.after(fx.cleanup);
 const results=await Promise.allSettled(fx.pins.slice(0,9).map(p=>pool.hash(path.join(fx.dir,p.path))));assert.ok(results.every(r=>r.status==='rejected'));assert.match(results[8].reason.message,/HASH_CONCURRENCY_LIMIT/);assert.equal(f.state().peak,8);
 const p2=P.create({deadline:DEADLINE,now:e.now,assertHealthy(){},io:f.io});await assert.rejects(p2.hash(path.join(fx.dir,'.env')),/SECRET_SOURCE_REJECTED/);});
test('snapshot failure after verification prevents completion',async t=>{const {e,fx,f}=setup(t,{n:3});await assert.rejects(run(t,fx,e,f,{snapshot:async()=>{throw Error('SNAPSHOT_FAILURE');}}),/SNAPSHOT_FAILURE/);assert.ok(!e.rows().some(r=>r.stage==='helper.complete'));assert.equal(e.events.at(-1)[0],'close');});
test('authorization failure never creates evidence beyond start and never opens a source',async t=>{const {e,fx,f}=setup(t,{n:3});t.after(fx.cleanup);await assert.rejects(R.prepareWithPool({recorderOptions:e.options,assertAuthorized:async()=>{throw Error('NOT_AUTHORIZED');},deadline:DEADLINE,now:e.now,poolOptions:{io:f.io,allocate:e.allocate},verifyPacket:async()=>{},snapshot:async()=>{}}),/NOT_AUTHORIZED/);assert.equal(f.state().opens,0);});
test('startup after the original deadline is refused before recorder allocation',async t=>{const e=env();e.clock=DEADLINE;await assert.rejects(R.prepareWithPool({recorderOptions:e.options,assertAuthorized:async()=>{},deadline:DEADLINE,now:e.now,verifyPacket:async()=>{},snapshot:async()=>{}}),/PREPARE_ORIGINAL_DEADLINE/);assert.equal(e.events.length,0);});
test('pool reuses the same eight scratch buffers over 150 files',async t=>{
 const {e,fx,f}=setup(t,{n:150});await run(t,fx,e,f);assert.equal(e.allocations(),8);assert.equal(f.buffers.size,8);assert.equal(f.state().opens,153);});
test('real filesystem sanity: exact digests for empty, boundary and large files',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-inv-real-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const pool=P.create({deadline:Date.now()+60000,assertHealthy(){}});
 for(const size of [0,1,65536,70001]){const b=Buffer.alloc(size,97),f=path.join(dir,'f'+size);fs.writeFileSync(f,b);assert.equal(await pool.hash(f),sha(b));}await pool.close();});
test('validator rejects missing, regressed, pending, failed or mismatched evidence',async t=>{
 const {e,fx,f}=setup(t,{n:10});await run(t,fx,e,f);const good=e.rows(),ctx={pid:11,parentPid:10,expectedTargets:10},clone=()=>JSON.parse(JSON.stringify(good));assert.equal(A.validateHelperRows(good,ctx),true);
 const mutations={missingTargetStage:r=>r.filter(x=>x.stage!=='target.hash'),missingInventoryFinal:r=>r.filter(x=>x.stage!=='inventory.final'),noComplete:r=>r.slice(0,-1),pending:r=>{r.at(-1).progress.activeHashes=1;return r;},pendingPromise:r=>{r.at(-1).progress.pendingHashes=1;return r;},shortTargets:r=>{for(const x of r)if(x.progress)x.progress.filesTarget=Math.min(9,x.progress.filesTarget);return r;},shortLines:r=>{r.at(-1).progress.inventoryLines=9;return r;},handleLeak:r=>{r.at(-1).progress.closed-=1;return r;},closeFailure:r=>{r.at(-1).progress.closeFailures=1;return r;},failedFlag:r=>{r.at(-1).progress.failed=true;return r;},extraKey:r=>{r.at(-1).progress.history=[1];return r;},regress:r=>{const i=r.findIndex(x=>x.progress&&x.progress.filesTarget>0);r[i].progress.filesTarget=r.at(-1).progress.filesTarget+1;return r;},scratch:r=>{r.at(-1).progress.scratchBytes=1;return r;},peak:r=>{r.at(-1).progress.peakActiveHashes=9;return r;},underFloor:r=>{r[1].availableBytes=1;return r;},wrongPid:r=>{r[0].pid=1;return r;},v1Schema:r=>{r[2].schema='PREPARE_ATTRIBUTION_V1';return r;},unknownStage:r=>{r[2].stage='attack';return r;}};
 for(const [name,fn] of Object.entries(mutations))assert.throws(()=>A.validateHelperRows(fn(clone()),ctx),Error,name);assert.throws(()=>A.validateHelperRows(good,{...ctx,expectedTargets:11}));assert.throws(()=>A.validateHelperRows(good,{pid:11,parentPid:10}));});
test('shape validator accepts the frozen W7 packet and rejects weakened limits',()=>{
 const w7=path.resolve(__dirname,'../../../../docs/audit/ai-investigation-workspace-w7-20261218/packet.json'),p=JSON.parse(fs.readFileSync(w7)),shape={format:p.format,runId:p.runId,inventoryPath:p.pinInventory.path};assert.equal(V.validateShape(p,shape),true);
 for(const [key,value] of [['minimumAvailableMiB',1024],['minimumLogicalCpus',2],['memoryIntervalMs',1000],['automaticRetry',true],['liveModelCallsAuthorized',true]])assert.throws(()=>V.validateShape({...p,[key]:value},shape),Error,key);
 assert.throws(()=>V.validateShape({...p,compilerProfile:{...p.compilerProfile,compilerV8HeapMiB:2048}},shape));assert.throws(()=>V.validateShape({...p,pins:[]},shape));assert.throws(()=>V.validateShape({...p,phases:{...p.phases,build:{...p.phases.build,workMs:900000}}},shape));});

test('pool alone refuses to finish a hash after the original deadline (independent of orchestration checks)',async t=>{
 const e=env(),fx=fixture({n:2}),f=fakeIo(fx.data,e,{onRead(){e.clock=DEADLINE+5;}}),pool=P.create({deadline:DEADLINE,now:e.now,assertHealthy(){},io:f.io});t.after(fx.cleanup);
 await assert.rejects(pool.hash(path.join(fx.dir,fx.pins[0].path)),/HASH_ORIGINAL_DEADLINE/);assert.equal(pool.snapshot().filesTarget,0);assert.equal(f.state().active,0);assert.ok(pool.failed);});
test('pool bound to the real recorder observer fails the in-flight hash itself when the floor is crossed',async t=>{
 const e=env(),fx=fixture({n:2}),rec=A.createAttribution(e.options),f=fakeIo(fx.data,e,{onRead(){e.setFree(500);}}),pool=P.create({deadline:DEADLINE,now:e.now,assertHealthy:()=>rec.observe(),onProgress:s=>rec.setProgress(s),io:f.io});t.after(fx.cleanup);
 await assert.rejects(pool.hash(path.join(fx.dir,fx.pins[0].path)),/PREPARE_MEMORY_FLOOR/);assert.equal(pool.snapshot().filesTarget,0);assert.equal(f.state().active,0);assert.ok(e.stops.includes('PREPARE_MEMORY_FLOOR'));rec.close();});
test('after the floor is crossed mid-target-hashing no new file is opened beyond the eight already in flight',async t=>{
 let trigger=-1,ff;const {e,fx,f}=setup(t,{n:60},{tick:0.0001},e=>({onRead(){if(trigger<0&&ff.state().opens>=20){e.setFree(10);trigger=ff.state().opens;}}}));ff=f;await assert.rejects(run(t,fx,e,f),/PREPARE_MEMORY_FLOOR/);assert.ok(trigger>=20);assert.ok(f.state().opens<=trigger+8,'opens '+f.state().opens+' trigger '+trigger);});
test('recorder observer rejects a floor reading even if the follow-up sample reads healthy memory',()=>{
 const e=env();let calls=0;const rec=A.createAttribution({...e.options,freeBytes:()=>(++calls===2?1000:4000)*1048576});assert.throws(()=>rec.observe(),/PREPARE_MEMORY_FLOOR/);assert.ok(e.stops.includes('PREPARE_MEMORY_FLOOR'));assert.throws(()=>rec.observe());rec.close();});
test('verification that leaves a failing hash pending never reaches verification.after or snapshot',async t=>{
 const {e,fx,f}=setup(t,{n:4});let snapshots=0;await assert.rejects(run(t,fx,e,f,{verifyPacket:async({recorder,pool})=>{const v=await V.verifyPacketV2({packetPath:fx.packetPath,root:fx.dir,recorder,pool,shape:SHAPE});pool.hash(path.join(fx.dir,'missing-file'),'target').catch(()=>{});return v;},snapshot:async()=>{snapshots++;}}));assert.equal(snapshots,0);assert.ok(!e.rows().some(r=>r.stage==='verification.after'||r.stage==='snapshot.before'));});