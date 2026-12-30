/** Offline root-handshake contract. Assertions are not OS-origin evidence. */
import {inspectAcquisitionPlan,decodeAcquisitionDto,fields,demand,validateIdentity,qpc,sameContext,validateContext,isId,isTime} from './pgcpu1-acquisition-plan-v1.mjs';
const journals=new WeakMap();
const order=['PLAN_ARMED','CREATED_SUSPENDED_CONTAINED','IDENTITY_BOUND','OWNERSHIP_READY','RESUME_COMMITTED','EXIT_OBSERVED'];
const clone=x=>JSON.parse(JSON.stringify(x));
export function createAcquisitionJournal(plan){
 const p=inspectAcquisitionPlan(plan),s={roots:new Map(),sequence:0,bytes:0,lastQpc:0n,lastObservedMs:0,invalid:false,reason:null,sealed:false,cutoff:null,cleanupLockedMs:null,frames:[],rejectedFrame:null};
 const api=Object.freeze({append(bytes){
  demand(!s.invalid&&!s.sealed,'JOURNAL_CLOSED');
  try{
   demand(s.frames.length<8192&&s.bytes+bytes.length<=8388608,'JOURNAL_CAP');
   const f=decodeAcquisitionDto(bytes);fields(f,['context','planSha256','sequence','qpc','observedMs','launchKey','profile','state','payload']);
   validateContext(f.context);
   demand(sameContext(f.context,p.context)&&f.planSha256===p.planSha256,'FRAME_SCOPE');
   demand(f.sequence===s.sequence+1&&isTime(f.observedMs)&&f.observedMs>=s.lastObservedMs&&isId(f.launchKey),'FRAME_ORDER');
   const tick=qpc(f.qpc);demand(tick>=s.lastQpc,'QPC_ORDER');
   demand(s.cutoff===null||f.observedMs<s.cutoff,'DEADLINE');
   demand(s.cutoff===null||f.state==='EXIT_OBSERVED','CLEANUP_FENCED');
   const profile=p.profiles.find(x=>x.id===f.profile);demand(profile,'ROOT_PROFILE');
   let r=s.roots.get(f.launchKey);
   if(!r){
    demand(f.state===order[0]&&s.cutoff===null,'ROOT_START');
    demand(s.roots.size<1024,'IMAGE_CAP');
    demand([...s.roots.values()].filter(x=>x.profile===f.profile).length<profile.maxInstances,'ROOT_COUNT');
    fields(f.payload,['acquisitionArmed','complete','nativePending']);
    demand(f.payload.acquisitionArmed===true&&f.payload.complete===false&&f.payload.nativePending===true,'ARM_PENDING');
    r={profile:f.profile,index:0,identity:null,exitCode:null,firstQpc:f.qpc,lastObservedMs:f.observedMs};
   }else{
    demand(r.profile===f.profile&&f.state===order[r.index+1],'ROOT_TRANSITION');
    demand(f.observedMs>=r.lastObservedMs,'OBSERVATION_ORDER');
    if(f.state==='CREATED_SUSPENDED_CONTAINED'){
     fields(f.payload,['identity','parent','creationTimeJobList','suspended','restrictedInheritance','breakaway']);
     validateIdentity(f.payload.identity);validateIdentity(f.payload.parent);
     demand(JSON.stringify(f.payload.parent)===JSON.stringify(p.broker),'ROOT_PARENT');
     demand(f.payload.creationTimeJobList===true&&f.payload.suspended===true&&f.payload.restrictedInheritance===true&&f.payload.breakaway===false,'CONTAINMENT');
     demand(f.payload.identity.imageSha256===profile.sha256&&f.payload.identity.imageFileId===profile.imageFileId&&f.payload.identity.containerId!==p.broker.containerId,'ROOT_IMAGE');
     demand(![...s.roots.values()].some(x=>x.identity&&(x.identity.pid===f.payload.identity.pid&&x.index<5||x.identity.nonce===f.payload.identity.nonce||x.identity.handleLeaseId===f.payload.identity.handleLeaseId||x.identity.containerId===f.payload.identity.containerId)),'ROOT_IDENTITY_REUSE');
     r.identity=clone(f.payload.identity);r.createdQpc=f.qpc;
    }else if(f.state==='IDENTITY_BOUND'){
     fields(f.payload,['identity','heldHandles']);validateIdentity(f.payload.identity);
     demand(JSON.stringify(f.payload.identity)===JSON.stringify(r.identity)&&f.payload.heldHandles===true,'HELD_IDENTITY');
    }else if(f.state==='OWNERSHIP_READY'){
     fields(f.payload,['complete','nativePending','baselineKind']);
     demand(f.payload.complete===false&&f.payload.nativePending===true&&f.payload.baselineKind==='held-executable-plus-prearmed-lifetime-trace','READY_PENDING');
    }else if(f.state==='RESUME_COMMITTED'){
     fields(f.payload,['handleLeaseId','resumeCount']);
     demand(f.payload.handleLeaseId===r.identity.handleLeaseId&&f.payload.resumeCount===1,'RESUME_ONCE');r.resumeQpc=f.qpc;
    }else if(f.state==='EXIT_OBSERVED'){
     fields(f.payload,['handleLeaseId','heldHandleSignaled','exitCode','exitQpc']);
     demand(f.payload.handleLeaseId===r.identity.handleLeaseId&&f.payload.heldHandleSignaled===true&&Number.isInteger(f.payload.exitCode)&&f.payload.exitCode>=0&&f.payload.exitCode<=4294967295&&qpc(f.payload.exitQpc)>=qpc(r.resumeQpc)&&qpc(f.payload.exitQpc)<=tick,'HELD_EXIT');r.exitCode=f.payload.exitCode;r.exitQpc=f.payload.exitQpc;
    }
    r.index++;
   }
   r.lastObservedMs=f.observedMs;s.roots.set(f.launchKey,r);s.sequence=f.sequence;s.lastQpc=tick;s.lastObservedMs=f.observedMs;s.bytes+=bytes.length;s.frames.push(Buffer.from(bytes));
   return Object.freeze({recorded:true,complete:false,nativePending:true,executionAuthorized:false});
  }catch(e){s.invalid=true;s.reason=String(e.message);s.rejectedFrame=Buffer.isBuffer(bytes)&&bytes.length<=16384&&s.bytes+bytes.length<=8388608?bytes.toString('base64'):null;throw e;}
 },lockCleanup({nowMs,cutoffMs}){
  try{demand(!s.invalid&&!s.sealed&&s.cutoff===null&&isTime(nowMs)&&nowMs>=s.lastObservedMs&&isTime(cutoffMs)&&cutoffMs>nowMs&&cutoffMs<=nowMs+5000,'CLEANUP_LOCK');s.cutoff=cutoffMs;s.cleanupLockedMs=nowMs;return cutoffMs;}
  catch(e){s.invalid=true;s.reason=String(e.message);throw e;}
 },snapshot(){return clone({invalid:s.invalid,reason:s.reason,rejectedFrameBase64:s.rejectedFrame,sequence:s.sequence,bytes:s.bytes,cutoff:s.cutoff,cleanupLockedMs:s.cleanupLockedMs,roots:[...s.roots].map(([launchKey,r])=>({launchKey,...r})),complete:false,nativePending:true,physicalQualified:false});}});
 journals.set(api,{p,s});return api;
}
export function inspectAcquisitionJournal(journal){const x=journals.get(journal);demand(x,'PRIVATE_JOURNAL');return journal.snapshot();}

/** Genuine journal/plan association for additive sealed-evidence consumers. */
export function assertAcquisitionJournalPlan(journal,plan){const x=journals.get(journal);demand(x&&x.p===inspectAcquisitionPlan(plan),'JOURNAL_PLAN_BINDING');return journal.snapshot();}
