/** Versioned normal-stop launch contract v1: declares and pins pgctl-stop against
 * an existing private V1 acquisition plan without modifying frozen V1 files.
 * Enforces the full 6-state ordered handshake and cleanup-window proof. */
import {
 inspectAcquisitionPlan,encodeAcquisitionDto as enc,acquisitionHash as sha,
 fields,demand,validateContext,validateIdentity,sameContext,qpc,isId,isTime,isPath,pathKey
} from './pgcpu1-acquisition-plan-v1.mjs';
import {assertAcquisitionJournalPlan} from './pgcpu1-acquisition-journal-v1.mjs';

const contracts=new WeakMap();
const HANDSHAKE_ORDER=Object.freeze([
 'PLAN_ARMED','CREATED_SUSPENDED_CONTAINED','IDENTITY_BOUND',
 'OWNERSHIP_READY','RESUME_COMMITTED','EXIT_OBSERVED'
]);
const HELD_EXEC_BASELINE='held-executable-plus-prearmed-lifetime-trace';
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
const same=(a,b)=>enc(a).equals(enc(b));

export function buildNormalStopProfileV1({pgctlStartProfile,dataDir,timeoutSeconds=2}){
 demand(pgctlStartProfile&&pgctlStartProfile.id==='pgctl-start','NORMAL_STOP_SOURCE');
 demand(isPath(dataDir)&&!dataDir.includes('"')&&!/[\0\r\n]/.test(dataDir),'NORMAL_STOP_DATADIR');
 demand(Number.isSafeInteger(timeoutSeconds)&&timeoutSeconds>=1&&timeoutSeconds<=3,'NORMAL_STOP_TIMEOUT');
 const commandLine=`"${pgctlStartProfile.image}" -D "${dataDir}" -m fast -t ${timeoutSeconds} stop`;
 return Object.freeze({
  id:'pgctl-stop',
  image:pgctlStartProfile.image,
  commandLine,
  commandSha256:sha(Buffer.from(commandLine,'utf8')),
  environmentBlock:pgctlStartProfile.environmentBlock,
  environmentSha256:pgctlStartProfile.environmentSha256,
  directory:pgctlStartProfile.directory,
  imageSha256:pgctlStartProfile.imageSha256,
  imageFileId:pgctlStartProfile.imageFileId,
  imageBytes:pgctlStartProfile.imageBytes,
  dependenciesSha256:pgctlStartProfile.dependenciesSha256,
  timeoutSeconds
 });
}

export function compileNormalStopContractV1({plan,normalStop}){
 const p=inspectAcquisitionPlan(plan);
 const pgctlStart=p.profiles.find(x=>x.id==='pgctl-start');
 demand(!!pgctlStart,'NORMAL_STOP_START_PROFILE');
 fields(normalStop,[
  'id','image','commandLine','commandSha256','environmentBlock','environmentSha256',
  'directory','imageSha256','imageFileId','imageBytes','dependenciesSha256','timeoutSeconds'
 ]);
 demand(normalStop.id==='pgctl-stop','NORMAL_STOP_ID');
 demand(Number.isSafeInteger(normalStop.timeoutSeconds)&&normalStop.timeoutSeconds>=1&&normalStop.timeoutSeconds<=3,'NORMAL_STOP_TIMEOUT');
 demand(isPath(normalStop.image)&&pathKey(normalStop.image)===pathKey(pgctlStart.path),'NORMAL_STOP_IMAGE_PATH');
 demand(normalStop.imageSha256===pgctlStart.sha256&&normalStop.imageFileId===pgctlStart.imageFileId&&normalStop.imageBytes===String(pgctlStart.bytes)&&normalStop.dependenciesSha256===pgctlStart.dependenciesSha256,'NORMAL_STOP_IMAGE_PIN');
 demand(isPath(normalStop.directory),'NORMAL_STOP_DIRECTORY');
 const expectedCmd=`"${normalStop.image}" -D "${p.cluster.dataDir}" -m fast -t ${normalStop.timeoutSeconds} stop`;
 demand(normalStop.commandLine===expectedCmd&&!normalStop.commandLine.includes('\0')&&sha(Buffer.from(normalStop.commandLine,'utf8'))===normalStop.commandSha256,'NORMAL_STOP_COMMAND_PIN');
 demand(typeof normalStop.environmentBlock==='string'&&normalStop.environmentBlock.endsWith('\0\0')&&sha(Buffer.from(normalStop.environmentBlock,'utf16le'))===normalStop.environmentSha256,'NORMAL_STOP_ENV_PIN');

 const profile={
  id:'pgctl-stop',
  role:'native-control',
  path:normalStop.image,
  sha256:normalStop.imageSha256,
  bytes:pgctlStart.bytes,
  imageFileId:normalStop.imageFileId,
  argumentsSha256:normalStop.commandSha256,
  dependenciesSha256:normalStop.dependenciesSha256,
  maxInstances:1,
  timeoutSeconds:normalStop.timeoutSeconds
 };
 const dto={format:'pgcpu1-normal-stop-contract-v1',planSha256:p.planSha256,profile};
 const normalStopSha256=sha(enc(dto));
 const state=freeze({plan,planSha256:p.planSha256,normalStopSha256,profile,rawProfile:structuredClone(normalStop)});
 const token=Object.freeze({
  format:'pgcpu1-private-normal-stop-contract-v1',
  planSha256:p.planSha256,
  normalStopSha256,
  executionAuthorized:false,
  physicalOriginVerified:false
 });
 contracts.set(token,state);
 return token;
}

export function inspectNormalStopContractV1(token,plan){
 const s=contracts.get(token);
 demand(s&&s.plan===plan,'PRIVATE_NORMAL_STOP_CONTRACT');
 return s;
}

export function validateNormalStopJournalV1({plan,normalStop,journal,frames,cleanupLockedMs,cutoffMs}){
 const p=inspectAcquisitionPlan(plan);
 const ns=inspectNormalStopContractV1(normalStop,plan);
 const j=assertAcquisitionJournalPlan(journal,plan);
 demand(!j.invalid&&j.cutoff!==null&&j.cutoff===cutoffMs&&j.cleanupLockedMs===cleanupLockedMs&&isTime(cleanupLockedMs)&&isTime(cutoffMs)&&cleanupLockedMs<cutoffMs&&cutoffMs<=cleanupLockedMs+5000,'NORMAL_STOP_WINDOW');
 demand(Array.isArray(frames)&&frames.length===6,'NORMAL_STOP_FRAMES');

 let launchKey=null,identity=null,createdQpc=null,resumeQpc=null,exitQpc=null,exitCode=null,lastQpc=0n,lastObservedMs=cleanupLockedMs;
 for(let i=0;i<6;i++){
  const f=frames[i];
  fields(f,['context','planSha256','sequence','qpc','observedMs','launchKey','profile','state','payload']);
  validateContext(f.context);
  demand(sameContext(f.context,p.context)&&f.planSha256===p.planSha256&&f.sequence===i+1,'NORMAL_STOP_SCOPE');
  demand(f.profile==='pgctl-stop'&&f.state===HANDSHAKE_ORDER[i],'NORMAL_STOP_ORDER');
  demand(isId(f.launchKey)&&isTime(f.observedMs)&&f.observedMs>=lastObservedMs&&f.observedMs<cutoffMs,'NORMAL_STOP_TIME');
  const tick=qpc(f.qpc);
  demand(tick>=lastQpc,'NORMAL_STOP_QPC');
  if(i===0){
   launchKey=f.launchKey;
   demand(!j.roots.some(r=>r.launchKey===launchKey),'NORMAL_STOP_KEY_REUSE');
   fields(f.payload,['acquisitionArmed','complete','nativePending']);
   demand(f.payload.acquisitionArmed===true&&f.payload.complete===false&&f.payload.nativePending===true,'NORMAL_STOP_ARM');
  }else{
   demand(f.launchKey===launchKey,'NORMAL_STOP_KEY_MISMATCH');
   if(f.state==='CREATED_SUSPENDED_CONTAINED'){
    fields(f.payload,['identity','parent','creationTimeJobList','suspended','restrictedInheritance','breakaway']);
    validateIdentity(f.payload.identity);validateIdentity(f.payload.parent);
    demand(same(f.payload.parent,p.broker),'NORMAL_STOP_PARENT');
    demand(f.payload.creationTimeJobList===true&&f.payload.suspended===true&&f.payload.restrictedInheritance===true&&f.payload.breakaway===false,'NORMAL_STOP_CONTAINMENT');
    demand(f.payload.identity.imageSha256===ns.profile.sha256&&f.payload.identity.imageFileId===ns.profile.imageFileId&&f.payload.identity.containerId!==p.broker.containerId,'NORMAL_STOP_IMAGE');
    demand(!j.roots.some(r=>r.identity&&(r.identity.nonce===f.payload.identity.nonce||r.identity.handleLeaseId===f.payload.identity.handleLeaseId||r.identity.containerId===f.payload.identity.containerId)),'NORMAL_STOP_IDENTITY_REUSE');
    identity=structuredClone(f.payload.identity);createdQpc=f.qpc;
   }else if(f.state==='IDENTITY_BOUND'){
    fields(f.payload,['identity','heldHandles']);validateIdentity(f.payload.identity);
    demand(same(f.payload.identity,identity)&&f.payload.heldHandles===true,'NORMAL_STOP_HELD_IDENTITY');
   }else if(f.state==='OWNERSHIP_READY'){
    fields(f.payload,['complete','nativePending','baselineKind']);
    demand(f.payload.complete===false&&f.payload.nativePending===true&&f.payload.baselineKind===HELD_EXEC_BASELINE,'NORMAL_STOP_READY');
   }else if(f.state==='RESUME_COMMITTED'){
    fields(f.payload,['handleLeaseId','resumeCount']);
    demand(f.payload.handleLeaseId===identity.handleLeaseId&&f.payload.resumeCount===1,'NORMAL_STOP_RESUME');
    resumeQpc=f.qpc;
   }else if(f.state==='EXIT_OBSERVED'){
    fields(f.payload,['handleLeaseId','heldHandleSignaled','exitCode','exitQpc']);
    demand(f.payload.handleLeaseId===identity.handleLeaseId&&f.payload.heldHandleSignaled===true&&Number.isInteger(f.payload.exitCode)&&f.payload.exitCode>=0&&f.payload.exitCode<=4294967295&&qpc(f.payload.exitQpc)>=qpc(resumeQpc)&&qpc(f.payload.exitQpc)<=tick,'NORMAL_STOP_EXIT');
    exitCode=f.payload.exitCode;exitQpc=f.payload.exitQpc;
   }
  }
  lastQpc=tick;lastObservedMs=f.observedMs;
 }
 demand(exitCode===0,'NORMAL_STOP_EXIT_CODE');
 return freeze({
  format:'pgcpu1-normal-stop-proof-v1',
  metadataConsistent:true,
  launchKey,
  profile:'pgctl-stop',
  normalStopSha256:ns.normalStopSha256,
  identity,
  createdQpc,
  resumeQpc,
  exitQpc,
  exitCode,
  lastObservedMs,
  framesSha256:sha(enc(frames)),
  complete:false,
  nativePending:true,
  physicalQualified:false
 });
}
