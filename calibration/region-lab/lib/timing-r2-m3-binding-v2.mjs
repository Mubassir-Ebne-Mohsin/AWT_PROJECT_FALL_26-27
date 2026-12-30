// V2 (additive) derived from frozen lib/timing-r2-m3-binding.mjs; see docs/REGION-LAB-M3-CLEANUP-PROOF-V2-2026-12-03.md. Only the listed identity/import lines differ.
/** M3 measurement binding. Engineering is permitted; physical registration remains pending. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';
import {Win32JobBrokerClientV5} from './timing-r2-win32-broker-client-v5.mjs';
import {computeLocalImportClosureR2} from './timing-r2-harness.mjs';
import {TIMING_R2_SHA,hashR2,ensureR2 as ensure,makePlansR2,packetR2,authorizationR2} from './timing-r2-core.mjs';
export const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
export const M3_NAMESPACE=Object.freeze({packet:'calibration/region-lab/timing-r2-m3-measurement.v2.proposed.json',receipt:'calibration/region-lab/approval.timing-r2-m3-v2.json',registration:'calibration/region-lab/timing-r2-m3-registration.v2.pending.json',output:'calibration/region-lab/timing-feasibility-runs',ledger:'timing-feasibility-r2-attempt-consumed.json'});
export const V8_PACKET='calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json';
export const V8_PACKET_SHA='035a4fae09ca9ec0c46b9fd296c5d9a1400c6f0334b80cde2a2d02c47aaf360f';
export const FROZEN_M3_BINARIES=Object.freeze({'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe':'78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91','calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe':'4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83'});
export const M3_PROVENANCE=Object.freeze({'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-run-20261203/helper-v2-build-provenance.json':'5d67521179c1ac94c81a3b032f68225b90ad259b29f97a823d7f244018bed1a7','docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-run-20261203/broker-v5-build-provenance.json':'6c897341da2936ed6ee0667d91093bb20ff060fc045160d667ad25fd4f132621','docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-review-20261203/independent-m2-evidence-decision.json':'2fd638b834fba38487a73b4d229d0d6a676e3c2b205fd72f529c01e491383082'});
export const M3_ENTRIES=Object.freeze(['core','binding-v2','session-v2','proxy','workers','collector','cleanup-proof-v2','runtime-v2','campaign-v2','resource-worker','echo-worker','verifier-v2'].map(n=>'calibration/region-lab/lib/timing-r2-m3-'+n+'.mjs').concat(['calibration/region-lab/timing-feasibility-r2-m3-v2.mjs','calibration/region-lab/test/timing-r2-m3-cleanup-v2.test.mjs']));
const contexts=new WeakMap();const fileHash=p=>hashR2(fs.readFileSync(p));
export function safeM3Path(root,rel,{missing=false}={}){ensure(typeof rel==='string'&&!path.isAbsolute(rel)&&!rel.includes('\\')&&!rel.includes(':')&&rel.split('/').every(p=>p&&p!=='.'&&p!=='..'),'M3_PATH');const realRoot=path.resolve(root),full=path.resolve(root,rel);ensure(full.startsWith(realRoot+path.sep),'M3_ESCAPE');let current=realRoot;ensure(!fs.lstatSync(current).isSymbolicLink(),'M3_ROOT_SYMLINK');for(const p of rel.split('/')){current=path.join(current,p);if(!fs.existsSync(current)){ensure(missing,'M3_MISSING:'+rel);continue;}ensure(!fs.lstatSync(current).isSymbolicLink(),'M3_SYMLINK');}return full;}
const readJSON=(r,p)=>{const f=safeM3Path(r,p);ensure(fs.statSync(f).size<=2097152,'M3_JSON_CAP');return JSON.parse(fs.readFileSync(f));};
export function m3ExpectedInventory(root=ROOT){
 ensure(fileHash(safeM3Path(root,V8_PACKET))===V8_PACKET_SHA,'M3_V8_PACKET_CHANGED');const base=readJSON(root,V8_PACKET).pinnedStageBExecutableHarness.stageBSourceClosurePins;
 const closure=computeLocalImportClosureR2(M3_ENTRIES,root),keys=[...new Set([...Object.keys(base),...Object.keys(FROZEN_M3_BINARIES),...Object.keys(M3_PROVENANCE),...M3_ENTRIES,...closure])].sort();
 const pins=Object.fromEntries(keys.map(p=>[p,fileHash(safeM3Path(root,p))]));for(const[p,h]of Object.entries({...base,...FROZEN_M3_BINARIES,...M3_PROVENANCE}))ensure(pins[p]===h,'M3_BASELINE_DRIFT:'+p);return pins;
}
export function verifyM3Engineering(manifest,{root=ROOT}={}){
 ensure(manifest?.format==='stressforge-r2-m3-engineering-v2'&&manifest.nativeExecutionAuthorized===false&&manifest.attemptsAuthorized===0,'M3_ENGINEERING_MANIFEST');
 const pins=m3ExpectedInventory(root);ensure(hashR2(Object.keys(manifest.sourcePins??{}).sort())===hashR2(Object.keys(pins)),'M3_ENGINEERING_CLOSURE');for(const[p,h]of Object.entries(pins))ensure(manifest.sourcePins[p]===h,'M3_ENGINEERING_PIN:'+p);ensure(manifest.sourceInventorySha256===hashR2(manifest.sourcePins),'M3_ENGINEERING_INVENTORY');return {verified:true,sourceCount:Object.keys(pins).length,nativeExecuted:false};
}
export function validateM3Proposal(pkg,{root=ROOT}={}){
 ensure(pkg?.format==='stressforge-timing-r2-m3-measurement-v2'&&pkg.executable===false&&pkg.nativeExecutionAuthorized===false&&pkg.attemptsAuthorized===0,'M3_PROPOSAL_ONLY');
 ensure(pkg.proposalSha256===TIMING_R2_SHA&&hashR2(pkg.limits)===hashR2(packetR2().limits)&&hashR2(pkg.plans)===hashR2(makePlansR2())&&hashR2(pkg.namespace)===hashR2(M3_NAMESPACE),'M3_METHOD_CHANGED');
 ensure(hashR2(pkg.frozenBinaries)===hashR2(FROZEN_M3_BINARIES),'M3_FROZEN_BINARY_IDENTITY');ensure(hashR2(pkg.frozenProvenance)===hashR2(M3_PROVENANCE),'M3_FROZEN_PROVENANCE');
 ensure(pkg.sourcePins&&Object.keys(pkg.sourcePins).length>=40&&pkg.inventorySha256===hashR2(pkg.sourcePins),'M3_SOURCE_INVENTORY');
 ensure(fileHash(safeM3Path(root,V8_PACKET))===V8_PACKET_SHA,'M3_V8_PACKET_CHANGED');
 const base=readJSON(root,V8_PACKET).pinnedStageBExecutableHarness.stageBSourceClosurePins;
 const closure=computeLocalImportClosureR2(M3_ENTRIES,root),required=[...new Set([...Object.keys(base),...Object.keys(FROZEN_M3_BINARIES),...Object.keys(M3_PROVENANCE),...M3_ENTRIES,...closure])].sort();
 ensure(hashR2(Object.keys(pkg.sourcePins).sort())===hashR2(required),'M3_COMPLETE_EXECUTION_CLOSURE');
 for(const[p,h]of Object.entries({...base,...FROZEN_M3_BINARIES,...M3_PROVENANCE})){ensure(pkg.sourcePins[p]===h,'M3_BASELINE_UNPINNED:'+p);}
 for(const[p,h]of Object.entries(pkg.sourcePins))ensure(/^[a-f0-9]{64}$/.test(h)&&fileHash(safeM3Path(root,p))===h,'M3_PIN:'+p);
 ensure(/^timing-r2-[a-z0-9-]{1,50}$/.test(pkg.runId),'M3_RUN_ID');
 return {verified:true,sourceCount:Object.keys(pkg.sourcePins).length,stageCAuthorized:false};
}
export function getM3Context(binding){const c=contexts.get(binding);ensure(c,'M3_PRIVATE_BINDING_REQUIRED');return c;}
export function createM3TestBinding({createBroker,assertStart=()=>{},helperSha=Object.values(FROZEN_M3_BINARIES)[0]}={}){ensure(typeof createBroker==='function','M3_TEST_BROKER_REQUIRED');const b=Object.freeze({}),sessions=new Set();contexts.set(b,Object.freeze({testOnly:true,sessions,abortFence:()=>{},registerSession:s=>sessions.add(s),unregisterSession:s=>sessions.delete(s),helperSha,receipt:{proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true,stageBCompilationAndNativeAuthorized:false,stageCPhysicalMeasurementAuthorized:false},createBroker,assertStart}));return b;}
export function prepareM3PhysicalBinding({root=ROOT}={}){
 const reg=readJSON(root,M3_NAMESPACE.registration);ensure(reg.state==='independently-reviewed','M3_PHYSICAL_REGISTRATION_PENDING');
 const pkg=readJSON(root,M3_NAMESPACE.packet);validateM3Proposal(pkg,{root});const receipt=readJSON(root,M3_NAMESPACE.receipt);authorizationR2(receipt,{stage:'stageC'});
 const packageSha=fileHash(safeM3Path(root,M3_NAMESPACE.packet)),receiptSha=fileHash(safeM3Path(root,M3_NAMESPACE.receipt)),registrationSha=fileHash(safeM3Path(root,M3_NAMESPACE.registration));ensure(receipt.powerHelperV2Sha256===Object.values(FROZEN_M3_BINARIES)[0]&&receipt.brokerV5Sha256===Object.values(FROZEN_M3_BINARIES)[1],'M3_RECEIPT_BINARIES');
 ensure(receipt.m3Integration===true&&receipt.m3CleanupProofV2===true&&receipt.packageSha256===packageSha&&reg.packageSha256===packageSha&&receipt.approvedRunId===pkg.runId&&receipt.finalSourceInventorySha256===pkg.inventorySha256,'M3_EXACT_OWNER_RECEIPT');
 ensure(pkg.runtime?.platform===process.platform&&pkg.runtime.arch===process.arch&&pkg.runtime.node===process.version&&pkg.runtime.nodeExecutableSha256===fileHash(process.execPath)&&pkg.runtime.osRelease===os.release(),'M3_RUNTIME_DRIFT');
 const b=Object.freeze({});let starts=0,aborted=false;const sessions=new Set();const output=safeM3Path(root,M3_NAMESPACE.output,{missing:true});
 contexts.set(b,Object.freeze({testOnly:false,receipt,helperSha:Object.values(FROZEN_M3_BINARIES)[0],packageSha,receiptSha,registrationSha,pkg,root,output,sessions,abortFence:()=>{aborted=true;},registerSession:s=>sessions.add(s),unregisterSession:s=>sessions.delete(s),assertStart:()=>{ensure(!aborted,'M3_CAMPAIGN_FENCED');ensure(fileHash(safeM3Path(root,M3_NAMESPACE.receipt))===receiptSha&&fileHash(safeM3Path(root,M3_NAMESPACE.registration))===registrationSha,'M3_APPROVAL_DRIFT');validateM3Proposal(pkg,{root});ensure(fileHash(safeM3Path(root,M3_NAMESPACE.packet))===packageSha,'M3_PACKAGE_DRIFT');const ledger=JSON.parse(fs.readFileSync(path.join(output,M3_NAMESPACE.ledger)));ensure(ledger.runId===pkg.runId&&ledger.packageSha256===packageSha,'M3_LEDGER_REQUIRED');ensure(++starts<=10,'M3_BROKER_SESSION_LIMIT');},assertPins:()=>{ensure(!aborted&&fileHash(safeM3Path(root,M3_NAMESPACE.receipt))===receiptSha&&fileHash(safeM3Path(root,M3_NAMESPACE.registration))===registrationSha,'M3_APPROVAL_DRIFT');validateM3Proposal(pkg,{root});ensure(fileHash(safeM3Path(root,M3_NAMESPACE.packet))===packageSha,'M3_PACKAGE_DRIFT');},createBroker:opts=>new Win32JobBrokerClientV5({...opts,receipt,mode:'power-status-v2',expectedHelperBinarySha256:Object.values(FROZEN_M3_BINARIES)[0],expectedBrokerBinarySha256:Object.values(FROZEN_M3_BINARIES)[1]})}));return b;
}
