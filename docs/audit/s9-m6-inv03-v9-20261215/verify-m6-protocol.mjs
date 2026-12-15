/** OFF-03 V9 qualified inactive executable proposal / INV-03 owner authority. Import and verify are inert. */
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';
const dir=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(dir,'../../..'),api=path.join(root,'nest-boilerplate/nest-boilerplate'),require=createRequire(path.join(api,'package.json'));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function hashFile(file){if(/\.env(?:\.|$)/i.test(path.basename(file)))throw Error('ENV_FILE_FORBIDDEN');const h=crypto.createHash('sha256'),fd=fs.openSync(file,'r'),buf=Buffer.allocUnsafe(65536);try{for(;;){const n=fs.readSync(fd,buf,0,buf.length,null);if(n===0)break;h.update(buf.subarray(0,n));}}finally{fs.closeSync(fd);}return h.digest('hex');}
const baselinePins=[['calibration/region-lab/protocol.v6.proposed.json','1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0'],['docs/audit/s9-m4-workload-v20-20261213/runtime-qualification.proposed.json','50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb'],['docs/audit/s9-m4-controlled-acceptance-v23-20261213/acceptance-campaign.proposed.json','e024c10304ae257406913a2d326264072b6fc57b296702a1d41373b9425e3837'],['docs/audit/s9-m5-perf-a11y-prep-20261213/m5-perf-protocol.proposed.json','21e8b1c65efe579a8e2e70ccbb62c96cd39a33b732fe8d3036761f5359f86267']].map(([path,sha256])=>({path,sha256}));
const nativeArtifacts=['calibration/region-lab/native/inv03-owned-host-tree-v5.dll','docs/audit/s9-m6-inv03-v5-native-qual-20261213/build-transcript.log','docs/audit/s9-m6-inv03-v5-native-qual-20261213/build-manifest.json','docs/audit/s9-m6-inv03-v5-native-qual-20261213/qualify-native-v5.ps1','docs/audit/s9-m6-inv03-v5-native-qual-20261213/native-qualification.json'];
const explicit=['deploy/compose.yml','nest-boilerplate/nest-boilerplate/Dockerfile','nest-boilerplate/nest-boilerplate/package.json','nest-boilerplate/nest-boilerplate/pnpm-lock.yaml','nest-boilerplate/nest-boilerplate/tsconfig.json','nest-boilerplate/nest-boilerplate/tsconfig.test.json','nest-boilerplate/nest-boilerplate/tsconfig.build.json','docs/region-lab/examples.json',...nativeArtifacts,...['jest-region-lab-m6.json','jest-off03-unit.json','setup-off03.cjs','setup-env.ts','region-lab-m6.fixture.ts','region-lab-s9-m6.e2e-spec.ts','verify-m6-os-containment.mjs','fixtures/region-worker-m6-fault.cjs','fixtures/region-worker-parent-exit.cjs'].map(x=>'nest-boilerplate/nest-boilerplate/test/'+x),...['compile-isolated-dist.mjs','Run-M6BackendAndContainment.ps1','verify-m6-protocol.mjs','faults-off03.mjs','readiness.test.mjs','regressions.test.cjs','argv-json-probe.cjs','HostTrees.ps1','OwnedHostTree.cs','lifecycle-regressions.ps1'].map(x=>'docs/audit/s9-m6-inv03-v9-20261215/'+x)];
function sourcePaths(){const files=[...explicit];function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory())walk(f);else if(/\.(?:ts|cjs|json)$/.test(e.name))files.push(path.relative(root,f).replaceAll('\\','/'));}}walk(path.join(api,'src'));return [...new Set(files)].sort();}
const images={postgres:'postgres:16-alpine@sha256:721873c34ceb9f8d8fc265984940dc982404c105f19ad51be9fdc5970a6080ea',redis:'redis:7-alpine@sha256:858f009f9709ce576febc734aa78b8f6d624b82571f9ddb6bda4377c833b3499',node:'node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'};
const rules={availableMiB:2048,cpus:4,ac:'Online',memoryMaxBytes:268435456,swapMaxBytes:0,pidsMax:32,wallMs:45000,invocationBudgetSeconds:900,cleanupBudgetSeconds:120,automaticRetry:false,realRedisRevocation:true,realOwnedDatabaseRestart:true,requiresEmptyCgroupBeforeCapacityReuse:true,parentExitProofRequired:true,forbiddenPorts:[3000,5001],ports:[5562,6396],phaseACases:3,phaseBCases:7};
const FROZEN_NATIVE={
  binaryPath:'calibration/region-lab/native/inv03-owned-host-tree-v5.dll',
  binarySha256:'5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20',
  sourcePath:'docs/audit/s9-m6-inv03-v9-20261215/OwnedHostTree.cs',
  sourceSha256:'29b08ff11192e8261e2943d29b202775a7b51e67d69be693e210faad97acea43',
  compilerPath:'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  compilerSha256:'eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3',
  buildTranscriptPath:'docs/audit/s9-m6-inv03-v5-native-qual-20261213/build-transcript.log',
  buildTranscriptSha256:'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  buildManifestPath:'docs/audit/s9-m6-inv03-v5-native-qual-20261213/build-manifest.json',
  buildManifestSha256:'e401320d0efe7c8b343c2d7fcd1d61baa9f81142a5182f5e261e323ad721534f',
  qualificationPath:'docs/audit/s9-m6-inv03-v5-native-qual-20261213/native-qualification.json',
  qualificationSha256:'b099d7bb6298ef8533e248af6d39061fdc72d0163fc3b6951880d60b198636de',
  qualificationCasesPassed:8,
  qualificationCasesTotal:8
};
export function verifyProtocolObject(p){
  assert.equal(p.format,'S9_M6_BACKEND_CONTAINMENT_PROTOCOL_V9');
  assert.equal(p.status,'INACTIVE_REVIEW_ONLY');
  assert.equal(p.invocationId,'INV-03');
  assert.equal(p.runId,'s9-m6-backend-containment-run1');
  assert.equal(p.executionAuthorized,false);
  assert.equal(p.executedOnTargetHardware,false);
  assert.equal(p.productionCalibrated,false);
  const srcSha=hashFile(path.join(dir,'OwnedHostTree.cs'));
  assert.equal(srcSha,FROZEN_NATIVE.sourceSha256);
  const expectedNative={frozen:true,qualified:true,...FROZEN_NATIVE};
  assert.deepEqual(p.nativeHostTree,expectedNative);
  assert.equal(hashFile(path.join(root,p.nativeHostTree.binaryPath)),p.nativeHostTree.binarySha256,'binarySha256');
  assert.equal(hashFile(p.nativeHostTree.compilerPath),p.nativeHostTree.compilerSha256,'compilerSha256');
  assert.equal(hashFile(path.join(root,p.nativeHostTree.buildTranscriptPath)),p.nativeHostTree.buildTranscriptSha256,'buildTranscriptSha256');
  assert.equal(hashFile(path.join(root,p.nativeHostTree.buildManifestPath)),p.nativeHostTree.buildManifestSha256,'buildManifestSha256');
  assert.equal(hashFile(path.join(root,p.nativeHostTree.qualificationPath)),p.nativeHostTree.qualificationSha256,'qualificationSha256');
  const bm=JSON.parse(fs.readFileSync(path.join(root,p.nativeHostTree.buildManifestPath),'utf8'));
  assert.equal(bm.sourceSha256,srcSha);
  assert.equal(bm.binarySha256,p.nativeHostTree.binarySha256);
  assert.equal(bm.compilerSha256,p.nativeHostTree.compilerSha256);
  assert.equal(bm.transcriptSha256,p.nativeHostTree.buildTranscriptSha256);
  assert.equal(bm.buildExitCode,0);
  const nq=JSON.parse(fs.readFileSync(path.join(root,p.nativeHostTree.qualificationPath),'utf8'));
  assert.equal(nq.allPassed,true);
  assert.equal(nq.casesPassed,8);
  assert.equal(nq.casesTotal,8);
  assert.equal(nq.binarySha256,p.nativeHostTree.binarySha256);
  assert.equal(nq.sourceSha256,srcSha);
  assert.equal(nq.compilerSha256,p.nativeHostTree.compilerSha256);
  assert.equal(p.ownerDecisionOD02,'LINUX_RELEASE_TARGET_OS_CONTAINMENT');
  assert.deepEqual(p.rules,rules);
  assert.deepEqual(p.images,images);
  assert.deepEqual(p.baselines,baselinePins);
  assert.equal(p.receiptPath,path.join(dir,'approval.active.json'));
  assert.equal(p.attemptPath,path.join(dir,'invocation-consumed.json'));
  assert.deepEqual(p.pins.map(x=>x.path),sourcePaths());
  assert.equal(p.scope,'QUALIFIED_INACTIVE_EXECUTABLE_PROPOSAL_AWAITING_EXECUTION_AUTHORIZATION');
  assert.equal(p.power.path,'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe');
  assert.equal(p.power.sha256,hashFile(path.join(root,p.power.path)));
  assert.equal(p.hostNode.path,process.execPath);
  assert.equal(p.hostNode.sha256,hashFile(process.execPath));
  for(const pin of [...p.pins,...p.baselines])assert.equal(hashFile(path.join(root,pin.path)),pin.sha256,pin.path);
  assert.deepEqual(p.toolPins.map(x=>x.path),expectedTools());
  for(const pin of p.toolPins)assert.equal(hashFile(pin.path),pin.sha256,pin.path);
  return{verified:true,pins:p.pins.length,baselines:baselinePins.length,nativeFrozen:true,nativeQualified:true,executionAuthorized:false};
}
function expectedTools(){const cli=createRequire(require.resolve('@nestjs/cli/package.json'));return [process.execPath,fs.realpathSync(require.resolve('typescript')),fs.realpathSync(require.resolve('jest/package.json')),fs.realpathSync(cli.resolve('webpack')),fs.realpathSync(require.resolve('@nestjs/throttler/dist/throttler.service.js')),fs.realpathSync(require.resolve('@nestjs/throttler/dist/throttler.guard.js'))];}
function readProtocol(file){const bytes=fs.readFileSync(file),p=JSON.parse(bytes);verifyProtocolObject(p);return{p,sha:hash(bytes)};}
export function verifyRun(run){const p=JSON.parse(fs.readFileSync(path.join(dir,'m6-containment-protocol.proposed.json')));verifyProtocolObject(p);assert.equal(path.resolve(run),path.join(dir,p.runId));const read=n=>JSON.parse(fs.readFileSync(path.join(run,n),'utf8').replace(/^\uFEFF/,'')),attempt=JSON.parse(fs.readFileSync(p.attemptPath));assert.equal(attempt.protocolSha256,hash(fs.readFileSync(path.join(dir,'m6-containment-protocol.proposed.json'))));assert.equal(attempt.attempt,1);const required=[['phasea',3,['M4-G2.1','M4-G2.2','M4-G2.3']],['phaseb',7,['M6-G1.1','M6-G1.2','M6-G1.3','M6-G1.4','M6-G2.1','M6-G2.2','M6-G2.3']]];for(const [phase,count,ids]of required){const r=read(phase+'-jest.json');assert.equal(r.success,true);assert.equal(r.numFailedTests,0);assert.equal(r.numPassedTests,count);const passes=r.testResults.flatMap(x=>x.assertionResults).filter(x=>x.status==='passed');for(const id of ids)assert.equal(passes.filter(x=>x.title.startsWith(id+':')).length,1,id);}for(const n of ['m4-workflow-e2e.json','security-e2e.json','durability-e2e.json'])assert.equal(read(n).passed,true);assert.equal(read('db-outage-observed.json').claimFailedClosed,true);assert.equal(read('db-restarted.json').ready,true);const c=read('phase-c-out/os-containment.json');assert.equal(c.passed,true);assert.equal(c.results.nativeBufferOom.kernelOomIncremented,true);assert.ok(c.results.forkBombContainment.pidsAfter>c.results.forkBombContainment.pidsBefore);assert.ok(c.results.spinHangAndParentResponsiveness.parentTimerSamples>=3);const state=read('containment-container-state.json');assert.equal(state.running,false);assert.equal(state.pid,0);assert.equal(state.exitCode,0);assert.equal(state.memory,268435456);assert.equal(state.pids,32);const parent=read('parent-exit-proof.json');assert.equal(parent.exitCode,23);assert.equal(parent.running,false);assert.equal(parent.pid,0);assert.ok(parent.start.members.includes(parent.start.leafPid));const end=read('teardown.json');assert.deepEqual(end.cleanupErrors,[]);assert.equal(end.remainingOwnedContainers,0);assert.equal(end.ownershipReconciled,true);assert.equal(end.hostDescendantsVerifiedEmpty,true);const host=read('host-tree-proof.json');assert.equal(host.hostDescendantsVerifiedEmpty,true);assert.ok(host.records.length>0);for(const tree of host.records){assert.equal(tree.verified,true);assert.equal(tree.rootExited,true);assert.equal(tree.activeProcesses,0);}assert.deepEqual(end.unresolvedCreateIntents,[]);assert.equal(end.ports.port5562Free,true);assert.equal(end.ports.port6396Free,true);const files=[];function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory())walk(f);else files.push({path:path.relative(run,f).replaceAll('\\','/'),sha256:hashFile(f)});}}walk(run);const result={scope:'INV03_SAVED_EVIDENCE',verified:true,runId:p.runId,backendAndContainmentChecksPassed:true,remainingHttpsBrowserAndReleaseGates:true,productionCalibrated:false,stage9Complete:false,files};fs.writeFileSync(path.join(run,'saved-verification.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});return{...result,files:files.length};}
if(process.argv[1]===fileURLToPath(import.meta.url)){const [mode,file,receipt]=process.argv.slice(2);if(mode==='--prepare'){const paths=sourcePaths(),cliRequire=createRequire(require.resolve('@nestjs/cli/package.json')),tools=[process.execPath,fs.realpathSync(require.resolve('typescript')),fs.realpathSync(require.resolve('jest/package.json')),fs.realpathSync(cliRequire.resolve('webpack')),fs.realpathSync(require.resolve('@nestjs/throttler/dist/throttler.service.js')),fs.realpathSync(require.resolve('@nestjs/throttler/dist/throttler.guard.js'))];const p={format:'S9_M6_BACKEND_CONTAINMENT_PROTOCOL_V9',status:'INACTIVE_REVIEW_ONLY',invocationId:'INV-03',runId:'s9-m6-backend-containment-run1',scope:'QUALIFIED_INACTIVE_EXECUTABLE_PROPOSAL_AWAITING_EXECUTION_AUTHORIZATION',ownerDecisionOD02:'LINUX_RELEASE_TARGET_OS_CONTAINMENT',nativeHostTree:{frozen:true,qualified:true,...FROZEN_NATIVE},executionAuthorized:false,executedOnTargetHardware:false,productionCalibrated:false,receiptPath:path.join(dir,'approval.active.json'),attemptPath:path.join(dir,'invocation-consumed.json'),rules,images,power:{path:'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe',sha256:hashFile(path.join(root,'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe'))},hostNode:{path:process.execPath,sha256:hashFile(process.execPath)},toolPins:tools.map(path=>({path,sha256:hashFile(path)})),baselines:baselinePins,pins:paths.map(p=>({path:p,sha256:hashFile(path.join(root,p))}))};verifyProtocolObject(p);const bytes=JSON.stringify(p,null,2)+'\n',sha=hash(bytes);fs.writeFileSync(path.join(dir,'m6-containment-protocol.proposed.json'),bytes,{flag:'wx'});fs.writeFileSync(path.join(dir,'approval.inactive.json'),JSON.stringify({status:'INACTIVE',invocationId:'INV-03',runId:p.runId,protocolSha256:sha,attemptsAuthorized:0,plannedPhysicalInvocations:1,ownerAuthorization:null},null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({protocolSha256:sha,...verifyProtocolObject(p)}));}else if(mode==='--verify-only'){const x=readProtocol(file);console.log(JSON.stringify({protocolSha256:x.sha,...verifyProtocolObject(x.p)}));}else if(mode==='--consume'||mode==='--check-approval'){const {p,sha}=readProtocol(file);assert.equal(receipt,p.receiptPath);assert.ok(p.nativeHostTree.frozen&&p.nativeHostTree.qualified,'NATIVE_BUILD_FREEZE_AND_QUALIFICATION_PENDING');const r=JSON.parse(fs.readFileSync(receipt));assert.equal(r.status,'ACTIVE');assert.equal(r.protocolSha256,sha);assert.equal(r.invocationId,'INV-03');assert.equal(r.runId,p.runId);assert.equal(r.attemptsAuthorized,1);assert.ok(typeof r.ownerAuthorization==='string'&&r.ownerAuthorization.length>40);assert.equal(fs.existsSync(path.join(dir,p.runId)),false);assert.equal(fs.existsSync(p.attemptPath),false);if(mode==='--check-approval'){console.log(JSON.stringify({activeReceiptVerified:true,attemptConsumed:false}));}else{fs.writeFileSync(p.attemptPath,JSON.stringify({protocolSha256:sha,receiptSha256:hash(fs.readFileSync(receipt)),runId:p.runId,attempt:1,consumed:true})+'\n',{flag:'wx'});console.log(JSON.stringify({attemptConsumed:true}));}}else if(mode==='--verify-run')console.log(JSON.stringify(verifyRun(file)));else throw Error('Use --prepare, --verify-only, --consume or --verify-run');}
