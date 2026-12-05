/** LP1 native authorization engine. No native operation is performed by verification. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {TIMING_R2_SHA} from './timing-r2-core.mjs';

export const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
export const REGISTRATION='calibration/region-lab/lp1-native-registration.pending.json';
export const BASELINE='calibration/region-lab/lp1-engineering-source.v3.proposed.json';
export const BASELINE_SHA='3f69fa9f5b2b81949a7c2079c5d0a83521f398ff93eb9abc3eb0899e2b4be45c';
export const RUN='lp1-native-observation-1';
export const NAMESPACE=Object.freeze({packet:'calibration/region-lab/lp1-native-observation-1.proposed.json',receipt:'calibration/region-lab/approval.lp1-native-observation-1.json',output:'docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1',marker:'execution-started.json'});
export const NEW_SOURCES=Object.freeze(['calibration/region-lab/lib/timing-r2-lp1-native-binding.mjs','calibration/region-lab/lib/timing-r2-lp1-native-observer.mjs','calibration/region-lab/lib/timing-r2-lp1-native-phase1.mjs','calibration/region-lab/lib/timing-r2-lp1-native-persistence.mjs','calibration/region-lab/lib/timing-r2-lp1-native-persist-worker.mjs','calibration/region-lab/timing-feasibility-r2-lp1-native.mjs','calibration/region-lab/test/timing-r2-lp1-native-integration.test.mjs','calibration/region-lab/test/lp1-native-fixtures.mjs','calibration/region-lab/run-authorized-lp1-native-observation.ps1']);
export const BOUNDS=Object.freeze({sessionsMax:1,maxSamples:30,cadenceIntervalMs:1000,phaseWatchdogMs:60000,sampleDeadlineMs:5000,cleanupCutoffMs:5000,persistenceMs:10000,rawWireBytes:1048576,metadataRecords:4096,serializedObservationBytes:4194304,rawSampleBytes:16777216,artifactTotalBytes:33554432,minPreflightMiB:2048,minDuringMiB:1536,minCpus:4});
const bindings=new WeakMap();
export const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const check=(value,reason)=>{if(!value)throw new Error(reason);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sorted=o=>Object.keys(o??{}).sort();
const deepFreeze=o=>{if(o&&typeof o==='object'){for(const v of Object.values(o))deepFreeze(v);Object.freeze(o);}return o;};
export function safePath(root,relative,{allowMissing=false}={}){
 check(typeof relative==='string'&&relative.length<250&&!relative.includes('\\')&&!relative.includes(':')&&!relative.startsWith('/')&&relative.split('/').every(p=>p&&p!=='.'&&p!=='..'),'LP1_PATH_INVALID');
 const abs=path.resolve(root,relative);check(abs.startsWith(path.resolve(root)+path.sep),'LP1_PATH_ESCAPE');
 let current=path.resolve(root);check(!fs.lstatSync(current).isSymbolicLink(),'LP1_ROOT_SYMLINK');
 for(const piece of relative.split('/')){current=path.join(current,piece);if(!fs.existsSync(current)){check(allowMissing,'LP1_PATH_MISSING:'+relative);continue;}check(!fs.lstatSync(current).isSymbolicLink(),'LP1_SYMLINK:'+relative);}
 return abs;
}
function readJson(root,p,limit=1048576){const file=safePath(root,p);check(fs.statSync(file).isFile()&&fs.statSync(file).size<=limit,'LP1_FILE_BUDGET');return JSON.parse(fs.readFileSync(file,'utf8'));}
function fileSha(root,p){const file=safePath(root,p);check(fs.statSync(file).isFile(),'LP1_NOT_FILE');return sha(fs.readFileSync(file));}
export function checkHost(host){check(Number.isFinite(host?.availableMiB)&&host.availableMiB>=BOUNDS.minPreflightMiB&&Number.isSafeInteger(host.logicalCpus)&&host.logicalCpus>=BOUNDS.minCpus,'LP1_HOST_NOT_READY');return host;}
const actualHost=()=>({availableMiB:os.freemem()/1048576,logicalCpus:os.availableParallelism?.()??os.cpus().length});
const actualRuntime=()=>({platform:process.platform,arch:process.arch,node:process.version,nodeExecutableSha256:sha(fs.readFileSync(process.execPath)),osRelease:os.release()});

function engine({root,readMemory,runtime,transportFactory,now,timeOrigin,setTimer,clearTimer,abortSignal=null,testOnly=false}){
 const verify=({packetFile=NAMESPACE.packet,requireReceipt=true}={})=>{
  check(packetFile===NAMESPACE.packet,'LP1_PACKET_PATH');
  const packet=readJson(root,packetFile),packetHash=fileSha(root,packetFile);
  check(packet.format==='stressforge-lp1-native-packet-v1'&&packet.runId===RUN,'LP1_PACKET_IDENTITY');
  check(packet.executable===false&&packet.nativeExecutionAuthorized===false&&packet.attemptsAuthorized===0,'LP1_PACKET_IS_NOT_RECEIPT');
  check(same(packet.bounds,BOUNDS)&&same(packet.namespace,NAMESPACE),'LP1_PACKET_LIMITS');
  check(packet.extraNativeQueries===false&&packet.phases2And3===false&&packet.rebuild===false&&packet.automaticRetry===false,'LP1_PACKET_SCOPE');
  check(fileSha(root,BASELINE)===BASELINE_SHA,'LP1_BASELINE_CHANGED');
  const base=readJson(root,BASELINE),contract=readJson(root,base.contractFile);
  check(fileSha(root,base.contractFile)===base.contractSha256,'LP1_CONTRACT_CHANGED');
  const required=[...Object.keys(base.sourcePins),...NEW_SOURCES].sort();
  check(same(sorted(packet.sourcePins),required),'LP1_SOURCE_CLOSURE');
  const inventory=sha(Buffer.from(JSON.stringify(Object.entries(packet.sourcePins).sort(([a],[b])=>a.localeCompare(b)))));
  check(packet.sourceInventorySha256===inventory,'LP1_INVENTORY_HASH');
  for(const [p,h]of Object.entries(packet.sourcePins)){check(/^[a-f0-9]{64}$/.test(h)&&fileSha(root,p)===h,'LP1_SOURCE_PIN:'+p);if(base.sourcePins[p])check(h===base.sourcePins[p],'LP1_BASE_SOURCE_CHANGED');}
  for(const [p,h]of Object.entries(contract.baseline.preservedHistoryPins))check(fileSha(root,p)===h,'LP1_HISTORY_PIN:'+p);
  const expectedBinaries={};
  for(const key of ['powerStatusHelperExe','jobBrokerV4Exe']){const b=contract.baseline.reusedFrozenBinaries[key];expectedBinaries[key]=b;for(const[p,h]of [[b.file,b.sha256],[b.sourceFile,b.sourceSha256],[b.buildProvenanceFile,b.buildProvenanceSha256]])check(fileSha(root,p)===h,'LP1_BINARY_OR_PROVENANCE:'+p);}
  check(same(packet.binaries,expectedBinaries),'LP1_BINARY_BINDING');
  check(same(packet.runtime,runtime()),'LP1_RUNTIME_CHANGED');check(packet.runtime.platform==='win32'&&packet.runtime.arch==='x64','LP1_WINDOWS_X64_REQUIRED');
  safePath(root,NAMESPACE.output,{allowMissing:true});
  if(!requireReceipt)return {verified:true,packetHash,inventory,sourceCount:required.length,nativeExecuted:false};
  const reg=readJson(root,REGISTRATION,16384);
  check(reg.format==='stressforge-lp1-native-registration-v1'&&reg.state==='independently-reviewed'&&reg.packetSha256===packetHash&&reg.runId===RUN,'LP1_REGISTRATION_PENDING');
  const receipt=readJson(root,NAMESPACE.receipt,16384);
  check(receipt.format==='stressforge-lp1-native-owner-receipt-v1'&&receipt.runId===RUN&&receipt.packetSha256===packetHash&&receipt.sourceInventorySha256===inventory&&receipt.nativeExecutionAuthorized===true&&receipt.attemptsAuthorized===1&&receipt.automaticRetry===false&&receipt.rebuildAuthorized===false,'LP1_EXACT_OWNER_RECEIPT_REQUIRED');
  check(!fs.existsSync(path.resolve(root,NAMESPACE.output)),'LP1_ATTEMPT_OR_OUTPUT_EXISTS');
  const binding=Object.freeze({});
  bindings.set(binding,{root,packet:deepFreeze(packet),packetHash,inventory,readMemory,runtime,transportFactory,now,timeOrigin,setTimer,clearTimer,abortSignal,testOnly,state:'verified',receiptSha256:fileSha(root,NAMESPACE.receipt),registrationSha256:fileSha(root,REGISTRATION),verify});
  return binding;
 };
 return Object.freeze({verify});
}
/** This explicit test engine has NO default transport and is unreachable from the CLI. */
export function createLP1TestEngine({root,readMemory,runtime,transportFactory,now,timeOrigin,setTimer,clearTimer,abortSignal=null}={}){
 check(typeof transportFactory==='function'&&typeof now==='function'&&typeof readMemory==='function'&&typeof runtime==='function','LP1_TEST_DEPENDENCIES');
 return engine({root,readMemory,runtime,transportFactory,now,timeOrigin,setTimer,clearTimer,abortSignal,testOnly:true});
}
export function createLP1ProductionEngine({abortSignal=null}={}){return engine({root:ROOT,abortSignal,readMemory:actualHost,runtime:actualRuntime,now:()=>performance.now(),timeOrigin:performance.timeOrigin,setTimer:setTimeout,clearTimer:clearTimeout,transportFactory:({binary,args,options})=>spawn(binary,args,options)});}
export function getLP1Context(binding){const c=bindings.get(binding);check(c&&c.state==='verified','LP1_BINDING_REQUIRED_OR_CONSUMED');return {packet:c.packet,packetHash:c.packetHash,readMemory:c.readMemory,now:c.now,timeOrigin:c.timeOrigin,setTimer:c.setTimer,clearTimer:c.clearTimer,abortSignal:c.abortSignal,testOnly:c.testOnly,adapterReceipt:Object.freeze({proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true,stageBCompilationAndNativeAuthorized:true,stageCPhysicalMeasurementAuthorized:false})};}
export function claimLP1BrokerStart(binding){
 const c=bindings.get(binding);check(c&&c.state==='verified','LP1_BINDING_REQUIRED_OR_CONSUMED');
 // Revalidate disk, exact approval bytes and current host immediately at the boundary.
 c.verify();check(fileSha(c.root,NAMESPACE.receipt)===c.receiptSha256&&fileSha(c.root,REGISTRATION)===c.registrationSha256,'LP1_APPROVAL_CHANGED');
 check(c.abortSignal?.aborted!==true,'LP1_ABORTED_BEFORE_START');
 const host=checkHost(c.readMemory());
 c.state='consumed';
 const output=safePath(c.root,NAMESPACE.output,{allowMissing:true});
 fs.mkdirSync(output,{recursive:false});
 const marker={format:'stressforge-lp1-native-start-v1',runId:RUN,packetSha256:c.packetHash,receiptSha256:c.receiptSha256,registrationSha256:c.registrationSha256,sourceInventorySha256:c.inventory,startedAtUtc:new Date().toISOString(),host,runtime:c.runtime(),attemptConsumed:true,nativeSpawnAttempted:true,testOnly:c.testOnly};
 const bytes=Buffer.from(JSON.stringify(marker));check(bytes.length<=65536,'LP1_MARKER_LIMIT');
 fs.writeFileSync(path.join(output,NAMESPACE.marker),bytes,{flag:'wx'});
 let spawned=false;
 return {output,transport:()=>{check(!spawned,'LP1_TRANSPORT_ALREADY_USED');spawned=true;return c.transportFactory({binary:safePath(c.root,c.packet.binaries.jobBrokerV4Exe.file),args:['--mode=power-status-v2','--helper-sha256='+c.packet.binaries.powerStatusHelperExe.sha256],options:{shell:false,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR}}});}};
}
export function getLP1ConsumedContext(binding){const c=bindings.get(binding);check(c&&c.state==='consumed','LP1_ATTEMPT_NOT_STARTED');return {packetHash:c.packetHash,timeOrigin:c.timeOrigin,testOnly:c.testOnly,output:safePath(c.root,NAMESPACE.output)};}
