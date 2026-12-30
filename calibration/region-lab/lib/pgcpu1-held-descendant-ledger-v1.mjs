/** Private data-consistency join for held process/image leases; no execution grant.
 * Job notices alone never establish coverage: final totals AND sealed TDH epochs must agree. */
import {encodeAcquisitionDto as enc,acquisitionHash as sha,validateIdentity,sameContext,inspectAcquisitionPlan,qpc,pathKey} from './pgcpu1-acquisition-plan-v1.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';
const ledgers=new WeakMap(),check=(v,c)=>{if(!v)throw Error('PGCPU1_HELD_DESCENDANT_'+c);},key=i=>i.pid+':'+i.creationFileTime;
const same=(a,b)=>enc(a).equals(enc(b));

export async function collectHeldDescendantLedgerV1({pipe,plan,policy,leases,clock,cutoffParentMs}){
 const p=inspectAcquisitionPlan(plan),coverage=inspectCoveragePolicyV2(policy),rows=[],jobs=[];
 check(coverage.basePlan===plan&&Array.isArray(leases)&&leases.length<=1024&&clock.now()<cutoffParentMs,'CONFIG');
 for(const lease of leases){
  validateIdentity(lease.identity);let offset=0,initial=null;
  do{
   check(clock.now()<cutoffParentMs,'ORIGINAL_CUTOFF');
   const page=await pipe.invoke('descendant-page',{launchKey:lease.launchKey,offset,max:8,deadlineQpc:pipe.toQpc(cutoffParentMs)},{deadlineMs:cutoffParentMs});
   check(clock.now()<cutoffParentMs&&page.format==='pgcpu1-held-descendant-page-v1'&&sameContext(page.context,p.context)&&page.planSha256===p.planSha256&&page.policySha256===coverage.policySha256&&page.launchKey===lease.launchKey&&same(page.rootIdentity,lease.identity)&&page.containerId===lease.identity.containerId,'PAGE_SCOPE');
   check(page.sealed===true&&page.complete===false&&page.physicalQualified===false&&page.activeProcesses===0&&Number.isSafeInteger(page.totalProcesses)&&page.totalProcesses>=1&&page.totalProcesses<1024&&Number.isSafeInteger(page.capturedDescendants)&&page.capturedDescendants===page.totalProcesses-1,'TOTALS');
   check(page.armedBeforeCreation===['initdb','pgctl-start'].includes(lease.profile)&&(!page.capturedDescendants||page.armedBeforeCreation),'PREARM');
   check(page.offset===offset&&Array.isArray(page.records)&&page.records.length<=8&&page.next===offset+page.records.length&&page.next<=page.capturedDescendants&&page.done===(page.next===page.capturedDescendants)&&(page.done||page.next>offset),'PAGING');
   const identityFields={containerId:page.containerId,totalProcesses:page.totalProcesses,capturedDescendants:page.capturedDescendants,armedBeforeCreation:page.armedBeforeCreation};
   if(initial)check(same(initial,identityFields),'PAGE_MUTATION');else initial=identityFields;
   for(const row of page.records){
    validateIdentity(row.identity);
    check(row.identity.containerId===lease.identity.containerId&&row.identity.pid!==lease.identity.pid&&Number.isSafeInteger(row.parentPid)&&row.parentPid>0&&row.heldProcess===true&&row.heldImage===true&&row.jobMember===true&&row.openedAlive===true&&row.exited===true&&Number.isSafeInteger(row.exitCode)&&row.exitCode>=0&&row.exitCode<=4294967295&&Number.isSafeInteger(row.imageBytes)&&row.imageBytes>0&&row.imageBytes<=134217728&&typeof row.imagePath==='string'&&row.imagePath.length<=2048,'HELD_PROOF');
    check(qpc(row.openedQpc)<=qpc(row.checkedQpc)&&qpc(row.checkedQpc)<qpc(pipe.toQpc(cutoffParentMs)),'HELD_TIME');
    check(!rows.some(x=>key(x.identity)===key(row.identity)||x.identity.nonce===row.identity.nonce||x.identity.handleLeaseId===row.identity.handleLeaseId),'DUPLICATE_EPOCH');
    rows.push({...structuredClone(row),launchKey:lease.launchKey});check(rows.length<=1023,'CAP');
   }
   offset=page.next;if(page.done)break;
  }while(true);
  jobs.push({...initial,launchKey:lease.launchKey});
 }
 const token=Object.freeze({format:'pgcpu1-private-held-descendant-ledger-v1',complete:false,physicalQualified:false});
 ledgers.set(token,{plan,policy,rows,jobs,context:structuredClone(p.context),cutoffParentMs});return token;
}

export function inspectHeldDescendantLedgerV1(token,{plan,policy,cutoffParentMs}){
 const s=ledgers.get(token);check(s&&s.plan===plan&&s.policy===policy&&s.cutoffParentMs===cutoffParentMs,'PRIVATE_LEDGER');return structuredClone({rows:s.rows,jobs:s.jobs,context:s.context,cutoffParentMs:s.cutoffParentMs});
}

export function joinHeldDescendantGraphV1({ledger,plan,policy,cutoffParentMs,roots,adoptedPostgres,records,rawJobs}){
 const p=inspectAcquisitionPlan(plan),s=inspectHeldDescendantLedgerV1(ledger,{plan,policy,cutoffParentMs}),known=new Map();
 for(const root of roots){validateIdentity(root.identity);check(!known.has(key(root.identity)),'ROOT_ALIAS');known.set(key(root.identity),root.identity);}
 validateIdentity(adoptedPostgres.identity);
 const pgRow=s.rows.find(x=>key(x.identity)===key(adoptedPostgres.identity));
 check(pgRow&&pgRow.identity.imageSha256===adoptedPostgres.identity.imageSha256&&pgRow.identity.imageFileId===adoptedPostgres.identity.imageFileId&&pgRow.identity.containerId===adoptedPostgres.identity.containerId,'POSTMASTER_HELD_ALIAS');
 for(const row of s.rows)known.set(key(row.identity),key(row.identity)===key(adoptedPostgres.identity)?adoptedPostgres.identity:row.identity);
 for(const job of s.jobs){const raw=rawJobs.filter(x=>x.containerId===job.containerId);check(raw.length===1&&raw[0].accounting.totalProcesses===job.totalProcesses&&raw[0].accounting.activeProcesses===0,'JOB_JOIN');}
 const lifetime=identity=>{
  const starts=records.filter(d=>key(d)===key(identity)&&d.kind==='start'),ends=records.filter(d=>key(d)===key(identity)&&d.kind==='exit');check(starts.length===1&&ends.length===1,'LIFETIME');return {start:starts[0],end:ends[0]};
 };
 const events=[];
 for(const row of s.rows){
  const identity=known.get(key(row.identity)),{start,end}=lifetime(identity);
  check(start.parentPid===row.parentPid&&pathKey(start.imagePath)===pathKey(row.imagePath)&&qpc(start.qpc)+qpc(start.uncertaintyQpc)<=qpc(row.openedQpc)&&qpc(row.openedQpc)<qpc(end.qpc)-qpc(end.uncertaintyQpc)&&qpc(end.qpc)+qpc(end.uncertaintyQpc)<=qpc(row.checkedQpc),'TRACE_HELD_JOIN');
  const parents=[...known.values()].filter(x=>x.pid===row.parentPid).filter(x=>{const t=lifetime(x);return qpc(t.start.qpc)+qpc(t.start.uncertaintyQpc)<=qpc(start.qpc)-qpc(start.uncertaintyQpc)&&qpc(t.end.qpc)-qpc(t.end.uncertaintyQpc)>qpc(start.qpc)+qpc(start.uncertaintyQpc);});
  check(parents.length===1&&(!Object.hasOwn(start,'parentCreationFileTime')||start.parentCreationFileTime===parents[0].creationFileTime)&&parents[0].containerId===identity.containerId,'PARENT_EPOCH');
  if(key(identity)===key(adoptedPostgres.identity))check(same(parents[0],adoptedPostgres.ancestor),'POSTMASTER_PARENT');
  events.push({kind:'start',identity,parent:parents[0],qpc:start.qpc,uncertaintyQpc:start.uncertaintyQpc,imagePath:start.imagePath,commandLine:start.commandLine},{kind:'exit',identity,qpc:end.qpc,uncertaintyQpc:end.uncertaintyQpc});
 }
 for(const record of records)check(known.has(key(record)),'UNHELD_TRACE_EPOCH');
 return {events,rows:s.rows,jobs:s.jobs,known:[...known.values()],ledgerSha256:sha(enc(s)),complete:false,physicalQualified:false};
}
