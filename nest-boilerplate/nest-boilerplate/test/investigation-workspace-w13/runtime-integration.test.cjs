'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{EventEmitter}=require('node:events'),{createRequire}=require('node:module'),R=require('./compiler-runtime.cjs'),V=require('./verify-w13.cjs');const req=createRequire(path.resolve('web/package.json')),tokenize=req('next/dist/server/lib/utils').tokenizeArgs;
function fixture(){const files=new Map,handles=new Map;let fd=0,time=0,free=2600*1048576;const dir=path.join(require('./binding.cjs').run,'build-memory'),preload=path.join(__dirname,'compiler-bootstrap.cjs');const fs={realpathSync:p=>p,openSync:(p,flag)=>{assert.equal(flag,'wx');if(files.has(p))throw Error('EEXIST');files.set(p,'');handles.set(++fd,p);return fd;},writeSync:(n,text)=>{const p=handles.get(n);assert.ok(p);files.set(p,files.get(p)+text);return Buffer.byteLength(text);},closeSync:n=>{assert.ok(handles.has(n));handles.delete(n);},existsSync:p=>files.has(p),writeFileSync:(p,text,options)=>{if(options?.flag==='wx')assert.equal(files.has(p),false);files.set(p,text);},readFileSync:p=>{assert.ok(files.has(p),'MISSING_FILE:'+p);return files.get(p);},statSync:p=>({size:Buffer.byteLength(files.get(p)||'')}),lstatSync:p=>({isSymbolicLink:()=>false})};const procs=[],children=[];function install(pid,parentPid,root){const proc=new EventEmitter;Object.assign(proc,{pid,ppid:parentPid,execPath:process.execPath,execArgv:['--max-old-space-size=768'],env:{NODE_OPTIONS:'--require '+JSON.stringify(preload)},memoryUsage:()=>({rss:1,heapUsed:1,heapTotal:1,external:1,arrayBuffers:1})});const child=new EventEmitter;child.pid=pid+10;child.kill=()=>true;children.push(child);child.stdout=new EventEmitter;child.stderr=new EventEmitter;const cp={fork:()=>child,spawn:(command,args,options)=>{child.launch={command,args,options};return child;},exec(){throw Error('unreachable');},spawnSync(){throw Error('unreachable');}};const runtimeOptions={directory:dir,expectedDirectory:dir,runId:require('./binding.cjs').RUN,assertOwned(){},deadline:10000,preloadPath:preload,tokenize,proc,fsImpl:fs,osImpl:{freemem:()=>free},childProcess:cp,spawnPolicy:{nodeExecutable:proc.execPath,tscPath:path.join(dir,'tsc.cjs'),tsconfigPath:path.join(dir,'tsconfig.json'),cwd:dir,cacheDir:path.join(dir,'.next/cache'),environment:()=>({...proc.env}),preloadPath:preload,tokenize,verifyBinding(){}},now:()=>time,interval:(_fn,ms)=>{assert.equal(ms,500);return {unref(){}};},clear(){},root};const runtime=require('./compiler-bootstrap.cjs').start({proc,state:{},cache:{},authority:()=>({}),readContext:()=>({directory:dir,deadlineEpochMs:10000}),validateContext:()=>({root}),loadTokenizer:()=>tokenize,loadSpawnPolicy:()=>runtimeOptions.spawnPolicy,loadRuntime:()=>({install:o=>R.install({...runtimeOptions,...o})}),childProcess:()=>cp,workerThreads:()=>undefined,sync(){},now:()=>time});procs.push(proc);return {runtime,proc,cp,child};}const read=(prefix,pid,ext)=>fs.readFileSync(path.join(dir,prefix+pid+ext));const verify=()=>V.verify({rootPid:10,rootParentPid:5,runId:require('./binding.cjs').RUN,readCompletion:pid=>read('worker-complete-',pid,'.json'),readHello:pid=>read('worker-hello-',pid,'.json'),readMemory:pid=>read('memory-compiler-',pid,'.jsonl'),readEvents:pid=>read('workers-',pid,'.jsonl')});return {dir,files,fs,install,verify,free:v=>{free=v;},time:v=>{time=v;}};}
function completeTree(){const f=fixture(),parent=f.install(10,5,true);parent.cp.fork('/fixture/worker.cjs');const child=f.install(20,10,false);child.runtime.close();parent.child.emit('exit',0,null);parent.child.emit('close',0,null);parent.runtime.close();return {...f,parent,child};}
test('runtime installs explicit owned recorder and fast worker exits reconcile before next poll',()=>{const f=completeTree();assert.equal(f.parent.runtime.status().stopped,null);assert.equal(f.child.runtime.status().stopped,null);const r=f.verify();assert.equal(r.processes,2);const completed=JSON.parse(f.files.get(path.join(f.dir,'worker-complete-20.json')));assert.equal(completed.parentPid,10);assert.equal(completed.ledgerOwnerPid,20);});
test('missing child recorder handshake stops on exit before close',()=>{const f=fixture(),p=f.install(10,5,true);p.cp.fork('/fixture/worker.cjs');p.child.emit('exit',0,null);assert.ok(p.runtime.status().stopped);p.runtime.close();assert.equal(p.proc.exitCode,2);assert.equal(f.files.has(path.join(f.dir,'worker-complete-10.json')),false);});
test('missing child close or child completion prevents successful root completion',()=>{for(const mode of ['close','complete']){const f=fixture(),p=f.install(10,5,true);p.cp.fork('/fixture/worker.cjs');const c=f.install(20,10,false);c.runtime.close();p.child.emit('exit',0,null);if(mode==='complete'){p.child.emit('close',0,null);f.files.delete(path.join(f.dir,'worker-complete-20.json'));}p.runtime.close();assert.equal(p.proc.exitCode,2);assert.equal(f.files.has(path.join(f.dir,'worker-complete-10.json')),false);}});
test('1023 MiB recorder sample produces stop sentinel and cannot complete',()=>{const f=fixture(),p=f.install(10,5,false);f.free(1023*1048576);p.runtime.sample();assert.ok(p.runtime.status().stopped);p.runtime.close();assert.equal(p.proc.exitCode,2);assert.equal(f.files.has(path.join(f.dir,'worker-complete-10.json')),false);});
test('slow missing handshake expires at original bounded handshake time',()=>{const f=fixture(),p=f.install(10,5,true);p.cp.fork('/fixture/worker.cjs');f.time(5000);p.runtime.poll();assert.ok(p.runtime.status().stopped);p.runtime.close();assert.equal(p.proc.exitCode,2);});
test('memory evidence write failure cannot become verified completion',()=>{const f=fixture(),p=f.install(10,5,false);f.fs.writeSync=()=>{throw Error('disk');};p.runtime.sample();assert.ok(p.runtime.status().stopped);p.runtime.close();assert.equal(p.proc.exitCode,2);});
test('saved tree rejects absent evidence, wrong parent or run, false memory counts and missing journal events',()=>{for(const mutate of [f=>f.files.delete(path.join(f.dir,'worker-hello-20.json')),f=>{const p=path.join(f.dir,'worker-complete-20.json'),v=JSON.parse(f.files.get(p));v.parentPid=99;f.files.set(p,JSON.stringify(v));},f=>{const p=path.join(f.dir,'worker-complete-10.json'),v=JSON.parse(f.files.get(p));v.runId='other';f.files.set(p,JSON.stringify(v));},f=>{const p=path.join(f.dir,'worker-complete-10.json'),v=JSON.parse(f.files.get(p));v.samples=999;f.files.set(p,JSON.stringify(v));},f=>{const p=path.join(f.dir,'workers-10.jsonl'),v=f.files.get(p).trim().split('\n').map(JSON.parse).filter(r=>r.type!=='close');v.forEach((r,i)=>r.sequence=i+1);f.files.set(p,v.map(r=>JSON.stringify(r)+'\n').join(''));}]){const f=completeTree();mutate(f);assert.throws(()=>f.verify());}});
test('empty compiler worker tree cannot be saved as a qualified root',()=>{const f=fixture(),p=f.install(10,5,true);p.runtime.close();assert.equal(p.proc.exitCode,2);assert.equal(f.files.has(path.join(f.dir,'worker-complete-10.json')),false);});

function typedTree(mode='query') {const f=fixture(),root=f.install(10,5,true);root.cp.fork('/fixture/worker.cjs');const worker=f.install(20,10,false);const args=[path.join(f.dir,'tsc.cjs'),...(mode==='query'?['--showConfig','--project',path.join(f.dir,'tsconfig.json'),'--pretty','false']:['--project',path.join(f.dir,'tsconfig.json'),'--noEmit','--declarationMap','false','--emitDeclarationOnly','false','--tsBuildInfoFile',path.join(f.dir,'.next/cache/.tsbuildinfo')])];worker.cp.spawn(process.execPath,args,{cwd:f.dir,detached:false,shell:false,stdio:['ignore','pipe','pipe'],env:{...worker.proc.env}});const tsc=f.install(30,20,false);tsc.runtime.close();worker.child.emit('exit',0,null);worker.child.emit('close',0,null);worker.runtime.close();root.child.emit('exit',0,null);root.child.emit('close',0,null);root.runtime.close();return {...f,root,worker,tsc};}
for(const mode of ['query','typecheck'])test('integrated '+mode+' gets nested recorder and raw recursive proof',()=>{let f;assert.doesNotThrow(()=>{f=typedTree(mode);});assert.equal(f.root.runtime.status().stopped,null);assert.equal(f.worker.runtime.status().stopped,null);assert.equal(f.verify().processes,3);assert.equal(f.worker.child.launch.args[0],'--max-old-space-size=768');const journal=f.files.get(path.join(f.dir,'workers-20.jsonl'));assert.equal(JSON.parse(journal.split('\n')[0]).kind,'spawn');});
test('integrated spawn completion cannot hide missing native-child memory',()=>{const f=typedTree();f.files.delete(path.join(f.dir,'memory-compiler-30.jsonl'));assert.throws(()=>f.verify());});
test('integrated unknown spawn and other process APIs stay blocked',()=>{for(const method of ['spawn','exec','spawnSync']){const f=fixture(),r=f.install(10,5,false);assert.throws(()=>r.cp[method]('cmd.exe',[],{}));r.runtime.close();assert.equal(r.proc.exitCode,2);}});
test('integrated shell or altered child environment cannot launch',()=>{for(const change of [o=>o.shell=true,o=>o.env.EXTRA='injected',o=>o.env.NODE_OPTIONS='']){const f=fixture(),r=f.install(10,5,false);let launched=false;const o={cwd:f.dir,detached:false,shell:false,stdio:['ignore','pipe','pipe'],env:{...r.proc.env}};change(o);assert.throws(()=>r.cp.spawn(process.execPath,[path.join(f.dir,'tsc.cjs'),'--showConfig','--project',path.join(f.dir,'tsconfig.json'),'--pretty','false'],o));r.runtime.close();assert.equal(r.proc.exitCode,2);}});

test('W12 parent-initiated SIGINT with 0 grandchildren reconciles without child close() (fast-pass before poll)',()=>{
  const f=fixture(),root=f.install(10,5,true);
  root.cp.fork('/fixture/worker.cjs');
  f.install(20,10,false); // Child starts and writes hello + memory, NEVER calls child.runtime.close() (Windows TerminateProcess)
  root.child.kill('SIGINT'); // Called before any poll()!
  root.child.emit('exit',null,'SIGINT');
  root.child.emit('close',null,'SIGINT');
  root.runtime.close();
  assert.equal(root.runtime.status().stopped,null);
  assert.equal(root.proc.exitCode,undefined);
  const completed=JSON.parse(f.files.get(path.join(f.dir,'worker-complete-20.json')));
  assert.equal(completed.terminationMode,'PARENT_INITIATED_SIGINT');
  assert.equal(completed.reconciledByParentPid,10);
  assert.equal(completed.workers.length,0);
  assert.equal(f.verify().processes,2);
});

test('W12 parent-initiated SIGINT with completed tsc grandchild matches exact W11 6824->17228->16228 topology',()=>{
  const f=fixture(),root=f.install(10,5,true);
  root.cp.fork('/fixture/worker.cjs');
  const worker=f.install(20,10,false);
  const args=[path.join(f.dir,'tsc.cjs'),'--showConfig','--project',path.join(f.dir,'tsconfig.json'),'--pretty','false'];
  worker.cp.spawn(process.execPath,args,{cwd:f.dir,detached:false,shell:false,stdio:['ignore','pipe','pipe'],env:{...worker.proc.env}});
  const tsc=f.install(30,20,false);
  tsc.runtime.close();
  worker.child.emit('exit',0,null);
  worker.child.emit('close',0,null);
  // Next.js worker.end() sends SIGINT before worker.runtime.close() ever runs!
  root.child.kill('SIGINT');
  root.child.emit('exit',null,'SIGINT');
  root.child.emit('close',null,'SIGINT');
  root.runtime.close();
  assert.equal(root.runtime.status().stopped,null);
  assert.equal(root.proc.exitCode,undefined);
  const completed=JSON.parse(f.files.get(path.join(f.dir,'worker-complete-20.json')));
  assert.equal(completed.terminationMode,'PARENT_INITIATED_SIGINT');
  assert.equal(completed.workers.length,1);
  assert.equal(completed.workers[0].pid,30);
  assert.equal(f.verify().processes,3);
});

test('W12 unrequested SIGINT (without parent child.kill SIGINT) still rejects',()=>{
  const f=fixture(),root=f.install(10,5,true);
  root.cp.fork('/fixture/worker.cjs');
  f.install(20,10,false);
  root.child.emit('exit',null,'SIGINT');
  root.child.emit('close',null,'SIGINT');
  assert.equal(root.runtime.status().stopped,'WORKER_ABNORMAL_OR_UNOBSERVED_EXIT');
  root.runtime.close();
  assert.equal(root.proc.exitCode,2);
  assert.equal(f.files.has(path.join(f.dir,'worker-complete-10.json')),false);
});

test('W12 SIGTERM, SIGKILL, and nonzero exit code remain rejected even after kill()',()=>{
  for(const [sig,code] of [['SIGTERM',null],['SIGKILL',null],[null,1]]){
    const f=fixture(),root=f.install(10,5,true);
    root.cp.fork('/fixture/worker.cjs');
    f.install(20,10,false);
    if(sig) root.child.kill(sig);
    assert.equal(root.runtime.ledger.snapshot().workers[0].shutdownSignal,null,'non-SIGINT kill must never record shutdownSignal');
    root.child.emit('exit',code,sig);
    root.child.emit('close',code,sig);
    assert.equal(root.runtime.status().stopped,'WORKER_ABNORMAL_OR_UNOBSERVED_EXIT');
    root.runtime.close();
    assert.equal(root.proc.exitCode,2);
  }
});

test('W12 parent-initiated SIGINT before hello handshake rejects',()=>{
  const f=fixture(),root=f.install(10,5,true);
  root.cp.fork('/fixture/worker.cjs');
  // Do NOT install child (no worker-hello-20.json exists)
  root.child.kill('SIGINT');
  root.child.emit('exit',null,'SIGINT');
  root.child.emit('close',null,'SIGINT');
  assert.ok(root.runtime.status().stopped);
  root.runtime.close();
  assert.equal(root.proc.exitCode,2);
});

test('W12 parent-initiated SIGINT with unclosed grandchild rejects reconciliation',()=>{
  const f=fixture(),root=f.install(10,5,true);
  root.cp.fork('/fixture/worker.cjs');
  const worker=f.install(20,10,false);
  const args=[path.join(f.dir,'tsc.cjs'),'--showConfig','--project',path.join(f.dir,'tsconfig.json'),'--pretty','false'];
  worker.cp.spawn(process.execPath,args,{cwd:f.dir,detached:false,shell:false,stdio:['ignore','pipe','pipe'],env:{...worker.proc.env}});
  f.install(30,20,false); // grandchild never exits/closes!
  root.child.kill('SIGINT');
  root.child.emit('exit',null,'SIGINT');
  root.child.emit('close',null,'SIGINT');
  root.runtime.close();
  assert.equal(root.proc.exitCode,2);
  assert.equal(f.files.has(path.join(f.dir,'worker-complete-10.json')),false);
});

test('W12 verify rejects forged PARENT_INITIATED_SIGINT when parent journal lacks shutdown_signal',()=>{
  const f=fixture(),root=f.install(10,5,true);
  root.cp.fork('/fixture/worker.cjs');
  f.install(20,10,false);
  root.child.kill('SIGINT');
  root.child.emit('exit',null,'SIGINT');
  root.child.emit('close',null,'SIGINT');
  root.runtime.close();
  // Remove shutdown_signal line from parent workers-10.jsonl and renumber sequence
  const p=path.join(f.dir,'workers-10.jsonl');
  const rows=f.files.get(p).trim().split('\n').map(JSON.parse).filter(r=>r.type!=='shutdown_signal');
  rows.forEach((r,i)=>{r.sequence=i+1;});
  f.files.set(p,rows.map(r=>JSON.stringify(r)+'\n').join(''));
  assert.throws(()=>f.verify(),/WORKER_EXIT_UNVERIFIED/);
});
