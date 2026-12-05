import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,'../..');
const packetRel='calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json';
const packetSha='e0818ca60e7b415c9e7b75f38178bb26c4280d7b5e0216fbed4136627ce2661b';
const inventorySha='65c1d1f32c837788f102d6c67513a11e2af61c18134cb1640a241e5fc4e47509';
const deferredSha='9debada6a56be5e2da523d8c4c5785a6efb5a0440426358344513d49c9a24a37';
const control=path.join(root,'docs/audit/stage8-antigravity-takeover/codex-stage-b-v7-standalone-20261202');
const receiptPath=path.join(here,'approval.timing-feasibility-r2.json');
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const save=(f,obj)=>fs.writeFileSync(f,JSON.stringify(obj,null,2)+'\n',{flag:'wx'});
const args=process.argv.slice(2);
let activated=false,observation=null;
try {
  const verifyOnly=args.length===1&&args[0]==='--verify-only';
  check(verifyOnly||(args.length===2&&args[0]==='--run'),'Unsupported arguments');
  check(sha(path.join(root,packetRel))===packetSha,'V7_PACKET_HASH_MISMATCH');
  const packet=JSON.parse(fs.readFileSync(path.join(root,packetRel),'utf8'));
  const pins=packet.pinnedStageBExecutableHarness.stageBSourceClosurePins;
  check(Object.keys(pins).length===33,'SOURCE_COUNT_MISMATCH');
  for(const[rel,h]of Object.entries(pins))check(sha(path.resolve(root,rel))===h,'SOURCE_DRIFT:'+rel);
  const {hashR2}=await import(pathToFileURL(path.join(here,'lib/timing-r2-core.mjs')));
  check(hashR2(pins)===inventorySha,'INVENTORY_HASH_MISMATCH');
  const {verifyStageBPackageAndSourcesR2}=await import(pathToFileURL(path.join(here,'timing-feasibility-r2-stage-b.mjs')));
  check(sha(receiptPath)===deferredSha,'RECEIPT_NOT_DEFERRED_OR_RUN_ALREADY_ACTIVATED');
  const deferred=JSON.parse(fs.readFileSync(receiptPath,'utf8'));
  const authorized={...deferred,date:'2026-12-02',stage:'StageB_V7_SingleBuildFreezeAndIsolatedNativeValidation',stageBCompilationAndNativeAuthorized:true,stageBPacketFile:packetRel,stageBPacketSha256:packetSha,stageBSourceInventorySha256:inventorySha,stageBAuthorizedExecutions:1,stageCPhysicalMeasurementAuthorized:false,measurementExecution:'deferred_not_authorized',attemptsAuthorized:0,attemptConsumed:false,note:'Owner explicitly authorized Codex to perform the exact V7 one-build/freeze and isolated Phases1-3 sequence. No Stage C, retries, source changes, ledger reset, commit or push. Standalone continuation after closing apps.'};
  verifyStageBPackageAndSourcesR2({receipt:authorized,packetPath:packetRel,root});
  check(sha(packet.buildAndFreezeSpec.compiler.executable)===packet.buildAndFreezeSpec.compiler.sha256,'COMPILER_PIN_MISMATCH');
  for(const ref of Object.values(packet.parentsAndAcceptedStageAProvenance.preservedPriorFrozenBinaries))check(sha(path.resolve(root,ref.file))===ref.sha256,'FROZEN_BINARY_DRIFT');
  for(const target of packet.buildAndFreezeSpec.orderedBuildTargets){check(!fs.existsSync(path.resolve(root,target.outputBinaryFile)),'TARGET_ALREADY_EXISTS');check(!fs.existsSync(path.resolve(root,target.exclusiveProvenanceFile)),'PROVENANCE_ALREADY_EXISTS')}
  check(!fs.existsSync(path.resolve(root,packet.hostGatesAndResourceBudgets.exclusiveOutputDirectory)),'RUN_DIRECTORY_ALREADY_EXISTS');
  check(!fs.existsSync(path.join(control,'authorized-execution-started.json')),'SINGLE_EXECUTION_ALREADY_STARTED');
  if(verifyOnly){console.log(JSON.stringify({verificationOnly:true,packetSha256:packetSha,inventorySha256:inventorySha,pins:33,receiptActivated:false,compilationRuns:0}));process.exit(0)}
  const gate=JSON.parse(fs.readFileSync(args[1],'utf8').replace(/^\uFEFF/,''));
  observation={observedAtUtc:new Date().toISOString(),availableMiB:os.freemem()/1048576,logicalCpus:os.cpus().length,acPower:gate.acPower,powerObservedAtUtc:gate.observedAtUtc,compilerSignature:gate.compilerSignature,packetSha256:packetSha,inventorySha256:inventorySha};
  fs.mkdirSync(control,{recursive:true});
  const obsFile=path.join(control,'prerequisite-'+Date.now()+'.json');save(obsFile,observation);
  check(Date.now()-Date.parse(gate.observedAtUtc)>=0&&Date.now()-Date.parse(gate.observedAtUtc)<30000,'POWER_OBSERVATION_STALE');
  check(gate.compilerSignature==='Valid','COMPILER_SIGNATURE_NOT_VALID');
  check(observation.availableMiB>=2048,'HOST_MEMORY_BELOW_2048_MIB');
  check(observation.logicalCpus>=4,'HOST_CPU_GATE');
  check(observation.acPower==='Online','AC_POWER_NOT_ONLINE');
  // Recheck fresh memory immediately before the one-shot activation marker, never retry.
  const immediateMiB=os.freemem()/1048576;check(immediateMiB>=2048,'HOST_MEMORY_BELOW_2048_MIB_BEFORE_ACTIVATION');
  save(path.join(control,'authorized-execution-started.json'),{startedAt:new Date().toISOString(),packetSha256:packetSha,inventorySha256:inventorySha,availableMiB:immediateMiB,stageC:false});
  fs.copyFileSync(receiptPath,path.join(control,'archived-deferred-receipt.json'),fs.constants.COPYFILE_EXCL);
  check(sha(receiptPath)===deferredSha,'RECEIPT_CHANGED_BEFORE_ACTIVATION');
  fs.writeFileSync(receiptPath,JSON.stringify(authorized,null,2)+'\n');activated=true;
  save(path.join(control,'activated-receipt-copy.json'),authorized);
  console.log('Starting ONE authorized V7 build-and-freeze + isolated Phases1-3. Keep AC connected and laptop otherwise idle.');
  const{scrubEnv}=await import(pathToFileURL(path.join(here,'lib/timing-r1-native-v3.mjs')));
  const r=spawnSync(process.execPath,['--max-old-space-size=192',path.join(here,'timing-feasibility-r2-stage-b.mjs'),'--build-and-validate',packetRel],{cwd:root,env:scrubEnv(process.env),encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
  fs.writeFileSync(path.join(control,'cli-stdout.txt'),r.stdout??'',{flag:'wx'});fs.writeFileSync(path.join(control,'cli-stderr.txt'),r.stderr??'',{flag:'wx'});
  const summaryFile=path.resolve(root,packet.hostGatesAndResourceBudgets.exclusiveSummaryFile);
  const summary=fs.existsSync(summaryFile)?JSON.parse(fs.readFileSync(summaryFile,'utf8')):null;
  const result={finishedAt:new Date().toISOString(),exitCode:r.status,spawnError:r.error?.message??null,signal:r.signal,decision:summary?.decision??null,summaryFile,stage8Complete:false,stageCAuthorized:false,frozenBinaries:packet.buildAndFreezeSpec.orderedBuildTargets.map(t=>({file:t.outputBinaryFile,sha256:fs.existsSync(path.resolve(root,t.outputBinaryFile))?sha(path.resolve(root,t.outputBinaryFile)):null})),r2LedgerAbsent:!fs.existsSync(path.join(here,'timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json'))};
  save(path.join(control,'execution-result.json'),result);
  console.log(r.stdout??'');if(r.stderr)console.error(r.stderr);console.log(JSON.stringify(result,null,2));
  process.exitCode=r.status===0&&summary?.decision?.passed===true&&result.r2LedgerAbsent?0:2;
} catch(e){
  const fail={stoppedAt:new Date().toISOString(),reason:e.message,receiptActivated:activated,host:observation,noAutomaticRetry:true,stage8Complete:false};
  if(fs.existsSync(control)){try{save(path.join(control,'stop-'+Date.now()+'.json'),fail)}catch{}}
  console.error(JSON.stringify(fail,null,2));process.exitCode=2;
}
