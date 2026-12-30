/** Private bootstrap screen authority. No activation on import/load; one durable attempt before host checks. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {clockLimitsV8} from './windows-clock-binding-v8.mjs';
import {buildPrivateProfileV8} from './windows-private-profile-v8.mjs';
export const hashV10=b=>createHash('sha256').update(b).digest('hex');
const loaded=new WeakMap(),consumed=new WeakMap();
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
export const bootstrapCasesV10=Object.freeze(['empty-job','fragmented-empty-job','duplicate-json','parent-eof','emergency']);
export const coverageLimitsV10=Object.freeze({resourceMaximumGapMs:1000,powerMaximumGapMs:2000,powerFreshnessMs:2000});
export const bootstrapLimitsV10=Object.freeze({availableMiB:2048,cpus:4,caseMs:5000,readyMs:1500,cleanupMs:500,powerMs:1000,screenMs:40000,stdoutBytes:131072,stderrBytes:4096});
export function readPinnedV10(pin){
  if(!pin||!path.isAbsolute(pin.path)||!/^[a-f0-9]{64}$/.test(pin.sha256)||/\.env(?:\.|$)/i.test(path.basename(pin.path)))throw Error('PIN_SHAPE');
  for(let p=pin.path;;p=path.dirname(p)){if(fs.lstatSync(p).isSymbolicLink())throw Error('PIN_REPARSE');if(path.dirname(p)===p)break;}
  const b=fs.readFileSync(pin.path);if(hashV10(b)!==pin.sha256)throw Error('PIN_CHANGED:'+pin.path);return b;
}
export function verifyBootstrapPacketV10(packet){
  if(packet?.format!=='S9_M4_BOOTSTRAP_V10_PROPOSAL'||packet.status!=='INACTIVE_REVIEW_ONLY'||packet.attemptsAuthorized!==1||packet.automaticRetry!==false||packet.rebuild!==false||packet.workloadLaunch!==false||packet.productionCalibrated!==false)throw Error('PACKET_SCOPE');
  if(!/^[a-z][a-z0-9-]{0,70}$/.test(packet.runId)||JSON.stringify(packet.cases)!==JSON.stringify(bootstrapCasesV10)||JSON.stringify(packet.limits)!==JSON.stringify(bootstrapLimitsV10))throw Error('PACKET_POLICY');
  if(JSON.stringify(packet.coverageLimits)!==JSON.stringify(coverageLimitsV10))throw Error('PACKET_COVERAGE_LIMITS');
  if(JSON.stringify(packet.clockLimits)!==JSON.stringify(clockLimitsV8))throw Error('PACKET_CLOCK_LIMITS');
  if(!Array.isArray(packet.pins)||packet.pins.length<10||new Set(packet.pins.map(p=>path.resolve(p.path).toLowerCase())).size!==packet.pins.length)throw Error('PACKET_INVENTORY');
  if(packet.shim?.sha256!=='e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f')throw Error('BUILD2_BINARY_REQUIRED');
  packet.pins.forEach(readPinnedV10);
  const pinned=p=>packet.pins.some(x=>x.path===p.path&&x.sha256===p.sha256);
  if(!pinned(packet.shim)||!pinned(packet.node)||!pinned(packet.power)||!Array.isArray(packet.profiles)||packet.profiles.length!==bootstrapCasesV10.length)throw Error('PACKET_BINDING');
  for(const [i,s] of packet.profiles.entries()){
    const p=buildPrivateProfileV8(s);
    if(!p.exactBinding||p.runId!==packet.runId+'-'+i||p.shim.path!==packet.shim.path||p.shim.sha256!==packet.shim.sha256||p.node.path!==packet.node.path||p.node.sha256!==packet.node.sha256||![p.shim,p.node,p.entry,...p.dependencies].every(pinned))throw Error('PACKET_PROFILE');
    for(const h of Object.values(p.nativeSources))if(!packet.pins.some(x=>x.sha256===h))throw Error('PACKET_NATIVE_SOURCE');
    if(!packet.pins.some(x=>x.sha256===p.protocol.frameSha256))throw Error('PACKET_FRAME_SOURCE');
  }
  // Verify the actual transitive static-import closure of the executable CLI, not merely a count.
  const visited=new Set(),walk=file=>{
    file=path.resolve(file);if(visited.has(file))return;visited.add(file);
    const pin=packet.pins.find(p=>path.resolve(p.path)===file);if(!pin)throw Error('MISSING_RUNTIME_IMPORT_PIN:'+file);
    const source=readPinnedV10(pin).toString('utf8');
    const imports=[...source.matchAll(/(?:import|export)\s+(?:[^;'"\n]*?\s+from\s*)?['"]([^'"]+)['"]/g)].map(m=>m[1]);
    for(const spec of imports){if(spec.startsWith('node:'))continue;if(!spec.startsWith('.'))throw Error('UNPINNED_PACKAGE_IMPORT');walk(path.resolve(path.dirname(file),spec));}
  };walk(fileURLToPath(new URL('./bootstrap-cli-v10.mjs',import.meta.url)));
  return {verified:true,pins:packet.pins.length,runtimeClosure:visited.size,nativeExecuted:false,receiptActivated:false};
}
export function loadBootstrapPermitV10({packetPath,packetSha256,receiptPath,outputRoot,mode='PHYSICAL'}){
  if(!['PHYSICAL','OFFLINE_BINDING_TEST'].includes(mode))throw Error('PERMIT_MODE');
  const bytes=readPinnedV10({path:packetPath,sha256:packetSha256}),packet=JSON.parse(bytes);verifyBootstrapPacketV10(packet);
  if(!path.isAbsolute(receiptPath)||path.extname(receiptPath)!=='.json'||fs.lstatSync(receiptPath).isSymbolicLink())throw Error('RECEIPT_PATH');
  const receiptBytes=fs.readFileSync(receiptPath),r=JSON.parse(receiptBytes);
  if(r.format!=='S9_M4_BOOTSTRAP_V10_OWNER_RECEIPT'||r.status!=='ACTIVE'||r.mode!==mode||r.packetSha256!==packetSha256||r.runId!==packet.runId||r.attemptsAuthorized!==1||r.automaticRetry!==false||r.rebuild!==false||r.workloadLaunch!==false||typeof r.ownerAuthorization!=='string'||r.ownerAuthorization.trim().length<20)throw Error('OWNER_RECEIPT_REQUIRED');
  if(!path.isAbsolute(outputRoot)||!fs.statSync(outputRoot).isDirectory())throw Error('OUTPUT_ROOT');
  const result=Object.freeze({scope:'LOADED_PRIVATE_BOOTSTRAP_V10',runId:packet.runId});
  loaded.set(result,{packet:freeze(packet),packetPath,packetSha256,receiptPath,receiptSha256:hashV10(receiptBytes),outputRoot,mode,receiptBytes:receiptBytes.toString('base64')});return result;
}
export function consumeBootstrapPermitV10(permit){
  const s=loaded.get(permit);if(!s||consumed.has(permit))throw Error('PRIVATE_PERMIT_REQUIRED_OR_USED');
  readPinnedV10({path:s.packetPath,sha256:s.packetSha256});readPinnedV10({path:s.receiptPath,sha256:s.receiptSha256});verifyBootstrapPacketV10(s.packet);
  // mkdir is exclusive: even an incomplete/failed ledger write consumes this run directory; never auto-remove/retry.
  const directory=path.join(s.outputRoot,s.packet.runId);fs.mkdirSync(directory);
  fs.writeFileSync(path.join(directory,'attempt.json'),JSON.stringify({format:'S9_M4_BOOTSTRAP_V10_ATTEMPT',packetSha256:s.packetSha256,receiptSha256:s.receiptSha256,runId:s.packet.runId,mode:s.mode,attemptConsumed:true,attempt:1,startedUtc:new Date().toISOString()},null,2)+'\n',{flag:'wx'});
  const token=Object.freeze({scope:'CONSUMED_PRIVATE_BOOTSTRAP_V10',runId:s.packet.runId});consumed.set(token,{...s,directory,claims:new Set()});return token;
}
export function assertConsumedBootstrapV10(token,mode){const s=consumed.get(token);if(!s||mode&&s.mode!==mode)throw Error('CONSUMED_PRIVATE_PERMIT_REQUIRED');return Object.freeze({packet:s.packet,packetSha256:s.packetSha256,mode:s.mode,directory:s.directory,receiptBytes:s.receiptBytes,receiptSha256:s.receiptSha256});}
export function claimBootstrapCaseV10(token,index){
  assertConsumedBootstrapV10(token);const s=consumed.get(token);if(!Number.isSafeInteger(index)||index<0||index>=bootstrapCasesV10.length||index!==s.claims.size||s.claims.has(index))throw Error('CASE_NOT_AUTHORIZED_OR_USED');
  s.packet.pins.forEach(readPinnedV10);s.claims.add(index);return buildPrivateProfileV8(s.packet.profiles[index]);
}
