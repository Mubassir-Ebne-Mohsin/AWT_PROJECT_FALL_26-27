/** Offline behavioral mutations of private copies. No native loading, Worker or PostgreSQL. */
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=resolve(fileURLToPath(new URL('../../..',import.meta.url))),lib=join(root,'calibration/region-lab/lib');
const out=resolve(process.argv[2]??'');
if(!process.argv[2])throw Error('Explicit new audit output directory required');
mkdirSync(out,{recursive:true});
const names=['pgcpu1-required-acquisition-seal-v1.mjs','pgcpu1-typed-campaign-session-v5.mjs','pgcpu1-typed-parent-entry-v4.mjs','pgcpu1-typed-campaign-result-v4.mjs','pgcpu1-typed-campaign-cell-v5.mjs','pgcpu1-observed-campaign-v6.mjs','pgcpu1-coverage-capture-v4.mjs','pgcpu1-coverage-provider-lifecycle-v7.mjs','pgcpu1-observer-provider-bridge-v4.mjs'];
const originals=new Map(names.map(n=>[n,readFileSync(join(lib,n),'utf8')]));
const testFile=join(root,'calibration/region-lab/test/pgcpu1-required-seal-v1/required-seal.test.mjs');
const mutations=[
 {id:'count-check',pattern:'R3 count',edits:[['pgcpu1-coverage-capture-v4.mjs','job.totalProcesses===1','job.totalProcesses>=1']]},
 {id:'history-cap-check',pattern:'R3 cap',edits:[['pgcpu1-coverage-capture-v4.mjs','x.activeProcessLimit===job.activeProcessLimit','true']]},
 {id:'optional-seal-regression',pattern:'R3 count',edits:[['pgcpu1-typed-campaign-session-v5.mjs',"await bound(bridge.sealEvidence(built.input),cutoff,'acquisition-seal')","({metadataConsistent:true,complete:false,physicalQualified:false})"],['pgcpu1-required-acquisition-seal-v1.mjs',"seal?.metadataConsistent===true&&bridge.snapshot().lifecycle.sealed===true&&bridge.snapshot().lifecycle.capture.metadataConsistent===true","true"]]},
 {id:'acquisition-hash',pattern:'mandatory acquisition seal',edits:[['pgcpu1-typed-campaign-session-v5.mjs','sourceAcquisitionSha256:acquisition?.evidenceSha256??null',"sourceAcquisitionSha256:'0'.repeat(64)"]]},
 {id:'failed-raw-retention',pattern:'R3 count',edits:[['pgcpu1-required-acquisition-seal-v1.mjs','lifecycle:bridge?.snapshot().lifecycle??null','lifecycle:null']]},
 {id:'cleanup-required',pattern:'complete cleanup is mandatory',edits:[['pgcpu1-typed-campaign-result-v4.mjs',"check(cleanup.complete===true,'CLEANUP_REQUIRED')","check(true,'CLEANUP_REQUIRED')"]]},
 {id:'campaign-verifier-required',pattern:'actual campaign invokes',edits:[['pgcpu1-observed-campaign-v6.mjs','verifyTypedCampaignRuntimeV4({runtime,permit,artifact,cleanup});','/* fault: omitted mandatory result verification */']]},
 {id:'cell-context',pattern:'missing/cross-cell',edits:[['pgcpu1-typed-campaign-result-v4.mjs','p.context.cellId===permit.cellId','true']]}
];
const result=[];
for(const fault of mutations){
 const temp=mkdtempSync(join(tmpdir(),'sf-r3-source-fault-')),sources=new Map(originals);
 for(const [name,find,replacement] of fault.edits){const s=sources.get(name);if(!s.includes(find))throw Error('FAULT_ANCHOR '+fault.id);sources.set(name,s.replace(find,replacement));}
 for(const [name,text] of sources){
  const replaced=text.replace(/(['"])(\.\.?\/[^'"\r\n]+)\1/g,(_,quote,p)=>{
   const original=new URL(p,pathToFileURL(join(lib,name))),base=p.startsWith('./')?p.slice(2):null;
   return quote+(base&&sources.has(base)?pathToFileURL(join(temp,base)).href:original.href)+quote;
  });
  const p=join(temp,name);writeFileSync(p,replaced);
  const check=spawnSync(process.execPath,['--check',p],{encoding:'utf8',timeout:10000,windowsHide:true});
  if(check.status!==0)throw Error('SYNTAX '+fault.id+' '+name);
 }
 const url=n=>pathToFileURL(join(temp,n)).href;
 const env={...process.env,PGCPU1_R3_SESSION_URL:url('pgcpu1-typed-campaign-session-v5.mjs'),PGCPU1_R3_ENTRY_URL:url('pgcpu1-typed-parent-entry-v4.mjs'),PGCPU1_R3_RESULT_URL:url('pgcpu1-typed-campaign-result-v4.mjs'),PGCPU1_R3_CELL_URL:url('pgcpu1-typed-campaign-cell-v5.mjs'),PGCPU1_R3_CAMPAIGN_URL:url('pgcpu1-observed-campaign-v6.mjs')};
 const run=spawnSync(process.execPath,['--test','--test-reporter=tap','--test-name-pattern='+fault.pattern,testFile],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,env,windowsHide:true});
 const log=(run.stdout??'')+(run.stderr??'');writeFileSync(join(out,fault.id+'.tap'),log);
 const detected=run.status===1&&/failureType: 'testCodeFailure'/.test(log)&&/name: 'AssertionError'/.test(log)&&!/(ERR_MODULE_NOT_FOUND|SyntaxError|cancelledByParent|unhandledRejection|TEST_FAULT_ANCHOR)/.test(log);
 result.push({id:fault.id,detected,status:run.status,signal:run.signal,error:run.error?.message??null,syntaxChecked:sources.size,privateCopyDirectory:temp});
 console.log(JSON.stringify(result.at(-1)));
}
writeFileSync(join(out,'source-faults.json'),JSON.stringify({kind:'offline-JS-behavioral-only',mutations:result,passed:result.filter(x=>x.detected).length,total:result.length},null,2)+'\n',{flag:'wx'});
process.exitCode=result.every(x=>x.detected)?0:1;
