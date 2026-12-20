'use strict';
const S=require('./common.cjs'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),os=require('node:os'),{spawnSync}=require('node:child_process');
const packetPath=path.join(S.audit,'packet.json'),runDir=()=>path.join(S.audit,'runs',S.RUN),PHASES=['rehearsal'];
function phaseName(phase){assert.ok(PHASES.includes(phase),'EXACT_PHASE_REQUIRED');return phase;}
const relative=file=>path.relative(S.root,file).split(path.sep).join('/');
async function freeze(){
 assert.equal(fs.existsSync(packetPath),false,'PACKET_ALREADY_FROZEN');
 const oldPath=path.join(S.W13R7_AUDIT,'packet.json'),old=S.read(oldPath);
 assert.equal(await S.hash(oldPath),S.W13R7_PACKET_SHA256,'W13R7_PACKET_HASH_MISMATCH');
 await require('./inventory.cjs').verifyInventory({file:path.join(S.root,old.pinInventory.path),sha256:old.pinInventory.sha256,count:old.pinInventory.count,root:S.root,hashFile:S.hash});
 const oldRun=path.join(S.W13R7_AUDIT,'runs',old.runId),oldSaved=S.read(path.join(oldRun,'saved-run-hashes.json'));
 await S.verify(oldSaved.files);
 assert.equal(S.read(path.join(S.W13R7_AUDIT,'attempt.rehearsal.json')).attemptConsumed,true);
 const pins=new Map();
 for await(const line of require('./inventory.cjs').lines(path.join(S.root,old.pinInventory.path))){const row=JSON.parse(line);pins.set(row.path,row);}
 for(const row of oldSaved.files)pins.set(row.path,row);
 const binding=await verifyBuild();
 const add=async file=>{const key=relative(file);const row={path:key,sha256:await S.hash(file)};pins.set(key,row);return row;};
 for(const file of [oldPath,path.join(S.root,old.pinInventory.path),path.join(oldRun,'saved-run-hashes.json'),path.join(S.W13R7_AUDIT,'attempt.rehearsal.json'),path.join(S.audit,'r7-consumed-review.json')])await add(file);
 for(const file of S.walk(__dirname))await add(file);
 for(const name of ['Run-WorkspaceRehearsal.ps1','Run-BrowserRehearsal.ps1','Test-LauncherOffline.ps1','packaging-review/baseline.tap','powershell-tests.json','packaging-review/fault-results-final.json','syntax-verification.json'])await add(path.join(S.audit,name));
 const p={
  format:'INVESTIGATION_WORKSPACE_W13R8_REHEARSAL_PACKET',
  runId:S.RUN,
  scope:'ISOLATED_REHEARSAL_REUSING_VERIFIED_W13_BUILD',
  ports:S.PORTS,
  minimumAvailableMiB:S.REHEARSAL_MINIMUM_MIB,
  rehearsalMinimumAvailableMiB:S.REHEARSAL_MINIMUM_MIB,
  minimumLogicalCpus:4,
  memoryIntervalMs:500,
  automaticRetry:false,
  liveModelCallsAuthorized:false,
  redisImage:S.REDIS,
  docker:old.docker,
  power:old.power,
  nativeHostTree:old.nativeHostTree,
  backendRuntime:old.backendRuntime,
  browserCases:old.browserCases,
  phases:{rehearsal:old.phases.rehearsal},
  activeWallBudgetMs:old.activeWallBudgetMs,
  reusedBuild:{
   packetSha256:S.W13_PACKET_SHA256,
   runId:S.W13_RUN,
   buildManifestSha256:binding.buildManifestSha256,
   buildEvidenceSha256:binding.buildEvidenceSha256
  },
  supersedes:{
   packetSha256:S.W13R7_PACKET_SHA256,
   runId:old.runId,
   attemptConsumed:true
  },
  limitations:[
   'Rehearsal-only packet reusing sealed W13 production Build read-only; zero rebuild performed.',
   'Sets the fixture runtime environment after consumed-phase verification, because lazy W13 common-module imports sanitize it; retains the R6 host-PG PS5 exit-code handling.',
   'Scopes parent TEMP/TMP around awaited Playwright launch; restores exact prior presence/values and retains the owned profile realpath guard.',
   'Rehearsal-phase RAM floor remains owner-requested 768 MiB.',
   'HTTP loopback rehearsal with development backend cookie policy, not HTTPS production deployment.',
   'Existing frozen Win32 Job containment is reused; this invocation does not build or qualify native binaries.',
   'PostgreSQL is fresh native Windows; Redis requires the existing Docker Linux engine and exact local immutable image; no pull.',
   'No API process restart, live model calls, or full accessibility certification is claimed.'
  ],
  controlPath:relative(path.join(S.audit,'control.json'))
 };
 S.write(path.join(S.audit,'control.json'),projectControl(p));
 await add(path.join(S.audit,'control.json'));
 const index=path.join(S.audit,'pin-inventory.ndjson'),fd=fs.openSync(index,'wx');
 try{for(const row of [...pins.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0))fs.writeSync(fd,JSON.stringify(row)+'\n');}finally{fs.closeSync(fd);}
 p.pinInventory={path:relative(index),sha256:await S.hash(index),count:pins.size};
 S.write(packetPath,p);
 assert.ok(fs.statSync(packetPath).size<=1048576,'PACKET_METADATA_LIMIT');
 const sha=await S.hash(packetPath);
 S.write(path.join(S.audit,'approval.rehearsal.json'),{authorized:false,phase:'rehearsal',packetSha256:sha,runId:S.RUN,attemptsAuthorized:1,liveModelCallsAuthorized:false,buildManifestSha256:null,buildEvidenceSha256:null});
 return {frozen:true,packetSha256:sha,pins:pins.size,packetBytes:fs.statSync(packetPath).size,reusedBuild:p.reusedBuild,supersedes:p.supersedes,receiptActive:false};
}
function projectControl(p){return {format:'WORKSPACE_W13R8_LEAN_CONTROL',runId:p.runId,minimumAvailableMiB:p.minimumAvailableMiB,rehearsalMinimumAvailableMiB:p.rehearsalMinimumAvailableMiB,reusedBuild:p.reusedBuild,ports:p.ports,power:p.power,nativeHostTree:p.nativeHostTree,docker:p.docker,phases:p.phases,activeWallBudgetMs:p.activeWallBudgetMs};}
async function verifyLauncher(){const pool=require('../investigation-inventory-memory-v2/pooled-hash.cjs').create({deadline:Date.now()+300000,assertHealthy(){}}),recorder={checkpoint(){},assertHealthy(){}};try{const p=await verify({recorder,pool});await pool.close();return p;}catch(e){try{await pool.close();}catch{}throw e;}}
async function verify({recorder,pool}={}){
 assert.ok(fs.statSync(packetPath).size<=1048576,'PACKET_METADATA_LIMIT');
 const p=recorder?require('../investigation-preparation-memory-w4/prepare.cjs').readPacket(packetPath,recorder):S.read(packetPath);
 assert.equal(p.format,'INVESTIGATION_WORKSPACE_W13R8_REHEARSAL_PACKET');
 assert.equal(p.runId,S.RUN);
 assert.equal(p.scope,'ISOLATED_REHEARSAL_REUSING_VERIFIED_W13_BUILD');
 assert.deepEqual(p.reusedBuild,{packetSha256:S.W13_PACKET_SHA256,runId:S.W13_RUN,buildManifestSha256:S.W13_BUILD_MANIFEST_SHA256,buildEvidenceSha256:S.W13_BUILD_EVIDENCE_SHA256},'REUSED_BUILD_BINDING_CHANGED');
 assert.deepEqual(p.ports,S.PORTS);
 assert.equal(p.minimumAvailableMiB,S.REHEARSAL_MINIMUM_MIB);
 assert.equal(p.rehearsalMinimumAvailableMiB,S.REHEARSAL_MINIMUM_MIB);
 assert.equal(p.minimumLogicalCpus,4);
 assert.equal(p.memoryIntervalMs,500);
 assert.equal(p.liveModelCallsAuthorized,false);
 assert.equal(p.automaticRetry,false);
 assert.equal(p.redisImage,S.REDIS);
 assert.equal(p.phases.rehearsal.dockerRequired,true);
 assert.equal(p.phases.rehearsal.workMs,360000);
 assert.equal(p.phases.rehearsal.cleanupMs,90000);
 assert.ok(p.phases.rehearsal.workMs+p.phases.rehearsal.cleanupMs<=p.activeWallBudgetMs);
 assert.equal(Object.hasOwn(p,'pins'),false,'NO_RETAINED_PIN_ARRAY');
 assert.equal(p.pinInventory.path,relative(path.join(S.audit,'pin-inventory.ndjson')));
 if(pool){assert.equal((await require('../investigation-inventory-memory-v2/verify.cjs').verifyInventoryV2({file:path.join(S.root,p.pinInventory.path),sha256:p.pinInventory.sha256,count:p.pinInventory.count,root:S.root,pool,recorder,lines:require('./inventory.cjs').lines})).count,p.pinInventory.count,'V2_INVENTORY_COUNT');}
 else await require('./inventory.cjs').verifyInventory({file:path.join(S.root,p.pinInventory.path),sha256:p.pinInventory.sha256,count:p.pinInventory.count,root:S.root,hashFile:S.hash,checkpoint:()=>recorder?.assertHealthy()});
 assert.equal(p.controlPath,relative(path.join(S.audit,'control.json')));
 assert.deepEqual(S.read(path.join(S.audit,'control.json')),projectControl(p));
 assert.ok(fs.statSync(path.join(S.audit,'control.json')).size<=16384,'CONTROL_TOO_LARGE');
 return p;
}
function validatePhaseReceipt(receipt,sha,phase,binding){phaseName(phase);S.validateApproval(receipt,sha);assert.equal(receipt.phase,phase,'WRONG_PHASE_RECEIPT');assert.ok(binding,'VERIFIED_BUILD_REQUIRED');for(const key of ['buildManifestSha256','buildEvidenceSha256']){assert.match(receipt[key]||'',/^[a-f0-9]{64}$/,'EXACT_BUILD_BINDING_REQUIRED');assert.equal(receipt[key],binding[key],'BUILD_BINDING_MISMATCH');}return receipt;}
function validateHost(host,phase){phaseName(phase);assert.equal(host.phase,phase);assert.equal(host.failure,null,'PHASE_FAILED');assert.equal(host.proof.hostDescendantsVerifiedEmpty,true);assert.ok(host.proof.records.length>=2);assert.ok(host.proof.records.every(r=>r.verified&&r.rootExited&&r.activeProcesses===0&&r.exitCode===0));assert.equal(host.temporaryDataRemoved,true);}
function validateMemory(rows,role,name,minMiB=S.REHEARSAL_MINIMUM_MIB){assert.ok(rows.length>0);rows.forEach((r,i)=>{assert.equal(r.sequence,i+1);assert.ok(r.availableMiB>=minMiB,'MEMORY_FLOOR');assert.equal(r.requiredAvailableMiB,minMiB);assert.equal(r.underFloor,false);assert.equal(r.role,role);assert.equal(name,'memory-'+role+'-'+r.pid+'.jsonl');});}
function memory(dir,phase){phaseName(phase);const folder=path.join(dir,phase+'-memory'),names=fs.readdirSync(folder).filter(n=>/^memory-(parent|host)-\d+\.jsonl$/.test(n));assert.equal(names.length,2);for(const role of ['parent','host']){const matches=names.filter(n=>n.startsWith('memory-'+role+'-'));assert.equal(matches.length,1);const name=matches[0],file=path.join(folder,name);assert.ok(fs.statSync(file).size<=1048576);validateMemory(fs.readFileSync(file,'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s)),role,name,S.REHEARSAL_MINIMUM_MIB);}}
function ledger(phase){const l=S.read(path.join(S.audit,'attempt.'+phaseName(phase)+'.json'));assert.equal(l.phase,phase);assert.equal(l.runId,S.RUN);assert.equal(l.attemptConsumed,true);return l;}
async function verifyBuild(){const binding=await require('../investigation-workspace-w13/check.cjs').verifyBuild(S.W13_BUILD_RUN);assert.equal(binding.buildManifestSha256,S.W13_BUILD_MANIFEST_SHA256,'W13_BUILD_MANIFEST_MISMATCH');assert.equal(binding.buildEvidenceSha256,S.W13_BUILD_EVIDENCE_SHA256,'W13_BUILD_EVIDENCE_MISMATCH');return binding;}
async function approval(p,sha,phase){const a=S.read(path.join(S.audit,'approval.'+phaseName(phase)+'.json'));S.validateApproval(a,sha);assert.equal(a.phase,phase,'WRONG_PHASE_RECEIPT');const binding=await verifyBuild();return validatePhaseReceipt(a,sha,phase,binding);}
function hostEligibility({availableMiB,logicalCpus},phase){phaseName(phase);const requiredMiB=S.REHEARSAL_MINIMUM_MIB;if(!Number.isFinite(availableMiB)||availableMiB<requiredMiB)throw Error('LOW_AVAILABLE_RAM: '+Math.floor(availableMiB)+' MiB available; required '+requiredMiB+' MiB; '+phase+' attempt unused');if(!Number.isFinite(logicalCpus)||logicalCpus<4)throw Error('INSUFFICIENT_CPUS: '+logicalCpus+' available; required 4; '+phase+' attempt unused');return {phase,availableMiB,logicalCpus,minimumAvailableMiB:requiredMiB,minimumLogicalCpus:4,eligible:true,attemptConsumed:false};}
function preflight(p,phase,deps={}){phaseName(phase);const observation={availableMiB:(deps.freeMiB||(()=>os.freemem()/1048576))(),logicalCpus:(deps.cpus||(()=>os.availableParallelism()))()};const result=hostEligibility(observation,phase);const call=args=>{const r=(deps.spawnSync||spawnSync)(p.docker.path,args,{encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:1048576,env:S.safeEnvironment({DOCKER_HOST:'npipe:////./pipe/dockerDesktopLinuxEngine'})});if(r.error)throw Error('DOCKER_QUERY_FAILED: '+r.error.code+'; rehearsal attempt unused');return r;};const image=call(['image','inspect',S.REDIS]);if(image.status!==0)throw Error('DOCKER_ENGINE_OR_EXACT_IMAGE_UNAVAILABLE: '+String(image.stderr||'').trim().slice(0,240)+'; rehearsal attempt unused; no pull');const container=call(['inspect','--type','container',S.redisName()]);if(container.status!==1||!/No such (object|container)/i.test(container.stderr))throw Error('REDIS_ABSENCE_UNVERIFIED: rehearsal attempt unused');return {...result,dockerChecked:true};}
async function consume(p,sha,phase){await approval(p,sha,phase);const dir=runDir();assert.equal(fs.existsSync(dir),false,'REHEARSAL_RUN_EXISTS_NO_RETRY');const l={phase,runId:S.RUN,packetSha256:sha,startedAt:new Date().toISOString(),attemptConsumed:true};S.write(path.join(S.audit,'attempt.'+phase+'.json'),l);fs.mkdirSync(dir,{recursive:true});S.write(path.join(dir,'ownership.json'),{runId:S.RUN,scope:S.SCOPE});return l;}
function validateCleanupAuthority(receipt,l,sha){S.validateApproval(receipt,sha);assert.equal(receipt.phase,'rehearsal');assert.equal(l.phase,'rehearsal');assert.equal(l.runId,S.RUN);assert.equal(l.packetSha256,sha);assert.equal(l.attemptConsumed,true);return true;}
async function assertCleanupAuthority(){const sha=await S.hash(packetPath);return validateCleanupAuthority(S.read(path.join(S.audit,'approval.rehearsal.json')),ledger('rehearsal'),sha);}
async function assertPhaseControl(phase){phaseName(phase);const sha=await S.hash(packetPath),a=S.read(path.join(S.audit,'approval.'+phase+'.json'));S.validateApproval(a,sha);assert.equal(a.phase,phase);assert.equal(ledger(phase).packetSha256,sha);}
async function assertConsumedPhase(phase){const sha=await S.hash(packetPath);await approval({runId:S.RUN},sha,phase);assert.equal(ledger(phase).packetSha256,sha);}
async function seal(dir,phase){S.ownedRun(dir);phaseName(phase);const files=[];for(const name of fs.readdirSync(dir)){const file=path.join(dir,name);if(fs.statSync(file).isFile()&&name!=='saved-run-hashes.json')files.push(file);}const folder=path.join(dir,'rehearsal-memory');if(fs.existsSync(folder))files.push(...S.walk(folder));const pins=[];for(const file of files)pins.push({path:relative(file),sha256:await S.hash(file)});S.write(path.join(dir,'saved-run-hashes.json'),{scope:'SAVED_BYTES_NOT_ACCEPTANCE',phase,files:pins});return {sealed:true,phase,files:pins.length};}
async function verifyRehearsal(dir=runDir()){const binding=await verifyBuild(),sha=await S.hash(packetPath);await S.verify(S.read(path.join(dir,'saved-run-hashes.json')).files);validatePhaseReceipt(S.read(path.join(S.audit,'approval.rehearsal.json')),sha,'rehearsal',binding);assert.equal(ledger('rehearsal').packetSha256,sha);validateHost(S.read(path.join(dir,'rehearsal-host-result.json')),'rehearsal');const p=S.read(packetPath),r=S.read(path.join(dir,'runtime-result.json'));assert.equal(r.status,'PASSED');assert.equal(r.resourceFailure,false);assert.equal(r.liveModelCalls,0);assert.equal(r.memory.failed,false);assert.equal(r.memory.triggered,false);assert.deepEqual(r.checks.map(c=>c.name),p.browserCases);assert.ok(r.checks.every(c=>c.status==='PASS'));memory(dir,'rehearsal');for(const [key,v]of Object.entries(S.read(path.join(dir,'runtime-cleanup.json'))))assert.equal(v,true);const pgStop=S.read(path.join(dir,'pg-stop-host.json'));assert.equal(pgStop.pgStopped,true,'PG_STOP_UNVERIFIED');assert.equal(pgStop.postmasterPidAbsent,true,'PG_POSTMASTER_PRESENT');assert.equal(S.read(path.join(dir,'api-ready.json')).liveModelEnabled,false);assert.equal(S.read(path.join(dir,'api-ready.json')).realRedis,true);assert.equal(S.read(path.join(dir,'model-disabled-proof.json')).requests,0);assert.equal(S.read(path.join(dir,'external-cleanup.json')).redisAbsent,true);assert.equal(S.read(path.join(dir,'browser-cleanup.json')).closed,true);return {verified:true,phase:'rehearsal',checks:6,liveModelCalls:0,featureComplete:false,productionDeploymentQualified:false};}
async function main(){const mode=process.argv[2],phase=process.argv[3];if(mode==='--freeze')return freeze();const p=await verifyLauncher(),sha=await S.hash(packetPath);if(mode==='--verify')return {verified:true,packetSha256:sha,pins:p.pinInventory.count,runId:S.RUN,phases:PHASES,reusedBuild:p.reusedBuild,rehearsalMinimumAvailableMiB:S.REHEARSAL_MINIMUM_MIB,rehearsalAttemptConsumed:fs.existsSync(path.join(S.audit,'attempt.rehearsal.json')),liveModelCallsAuthorized:false};phaseName(phase);if(mode==='--approval'){await approval(p,sha,phase);return {activeReceiptVerified:true,phase};}if(mode==='--preflight')return preflight(p,phase);if(mode==='--consume')return consume(p,sha,phase);if(mode==='--seal')return seal(runDir(),phase);if(mode==='--verify-phase')return verifyRehearsal();throw Error('MODE_REJECTED');}
if(require.main===module)main().then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.message?.split('\n')[0]||'VERIFICATION_FAILED');process.exitCode=2;});
module.exports={verifyLauncher,freeze,verify,projectControl,validatePhaseReceipt,validateHost,validateMemory,memory,approval,hostEligibility,preflight,consume,assertPhaseControl,assertConsumedPhase,assertCleanupAuthority,validateCleanupAuthority,verifyBuild,verifyRehearsal,seal,phaseName};
