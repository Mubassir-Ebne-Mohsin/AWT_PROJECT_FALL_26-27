const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('node:events');
const old=fs.readFileSync(path.join(__dirname,'run-r3.cjs'),'utf8'),fresh=fs.readFileSync(path.join(__dirname,'run-r4.cjs'),'utf8');
async function exercise(source){
 const fn=source.slice(source.indexOf('async function startHost()'),source.indexOf('async function mode('));let launched,receipt,host;
 const context={__dirname,path,assert,fs:{openSync:()=>1,closeSync:()=>{}},c:{output:__dirname},process:{execPath:'node.exe',pid:111,argv:['node','run',path.join(__dirname,'fixture.json')],env:{}},hostNumber:0,lastHostPhase:null,hostPids:[],events:[],dispatches:0,memory:{phase:()=>{}},S:{write:(_c,_n,value)=>{receipt=value[0];}},spawn:(_exe,args)=>{launched=args[1];host=new EventEmitter();host.pid=222;return host;},wait:async predicate=>{host.emit('message',{event:'ready'});assert.ok(predicate());}};
 vm.createContext(context);await vm.runInContext(fn+';startHost()',context);
 assert.equal(receipt.script,launched,'receipt must identify the actual launched host');assert.equal(receipt.parentPid,111);assert.equal(launched,path.join(__dirname,'host-r3.cjs'));assert.equal(receipt.config,path.join(__dirname,'fixture.json'));
}
test('R4 records the exact launched host and parent identity',()=>exercise(fresh));
test('regression detects the preserved R3 stale host reference',async()=>{await assert.rejects(()=>exercise(old),/receipt must identify/);});
test('all twelve integration case bodies remain unchanged',()=>{const start="  await check('fresh schema",end='  await stopHost();';assert.ok(old.includes(start));const bodies=s=>s.slice(s.indexOf(start),s.lastIndexOf(end));assert.equal(bodies(fresh),bodies(old));assert.equal((bodies(old).match(/await check\(/g)||[]).length,12);});
test('launcher uses corrected runner and typed cleanup inputs',()=>{const root=path.resolve(__dirname,'../../../..'),s=fs.readFileSync(path.join(root,'docs/audit/ai-investigation-cleanup-r4-20261217/Run-InvestigationIntegration.ps1'),'utf8');assert.ok(s.includes("'run-r4.cjs'"));assert.ok(s.includes('-RunnerId $taskRunnerId'));assert.ok(!s.includes('$taskRunner.Id'));assert.ok(s.includes("'host-r3.cjs'"));assert.ok(s.includes('2048'));assert.ok(s.includes("(Join-Path $taskTools 'check-r4.cjs'),'--verify'"));});
