/** JS behavioral faults + explicitly TEXT-only native faults. Never compiles/loads native code. */
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=resolve(fileURLToPath(new URL('../../..',import.meta.url))),lib=join(root,'calibration/region-lab/lib'),native=join(root,'calibration/region-lab/native');
if(!process.argv[2])throw Error('New audit directory required');const out=resolve(process.argv[2]);mkdirSync(out,{recursive:true});
const names=['pgcpu1-held-descendant-ledger-v1.mjs','pgcpu1-evidence-dag-v1.mjs','pgcpu1-acquisition-private-pipe-v8.mjs','pgcpu1-acquisition-host-provider-v8.mjs','pgcpu1-coverage-provider-lifecycle-v8.mjs','pgcpu1-observer-provider-bridge-v5.mjs','pgcpu1-required-acquisition-seal-v2.mjs','pgcpu1-typed-runtime-collector-v3.mjs','pgcpu1-typed-campaign-session-v6.mjs','pgcpu1-typed-parent-entry-v5.mjs','pgcpu1-typed-campaign-result-v5.mjs','pgcpu1-typed-campaign-cell-v6.mjs','pgcpu1-observed-campaign-v7.mjs'];
const cases=[
 ['opened-alive','refuses unheld','pgcpu1-held-descendant-ledger-v1.mjs',"row.openedAlive===true",'true'],
 ['job-membership','refuses membership','pgcpu1-held-descendant-ledger-v1.mjs',"row.jobMember===true",'true'],
 ['checked-cutoff','refuses late-check','pgcpu1-held-descendant-ledger-v1.mjs',"check(qpc(row.openedQpc)<=qpc(row.checkedQpc)&&qpc(row.checkedQpc)<qpc(pipe.toQpc(cutoffParentMs)),'HELD_TIME');",'/* fault: no original cutoff join */'],
 ['parent-identity','refuses parent','pgcpu1-held-descendant-ledger-v1.mjs',"check(start.parentPid===row.parentPid",'row.parentPid=start.parentPid;check(start.parentPid===row.parentPid'],
 ['recipe-hash','deduplicated recipes','pgcpu1-evidence-dag-v1.mjs',"b.length===recipe.bytes&&hash(b)===recipe.sha256",'b.length===recipe.bytes'],
 ['gzip-hash','deduplicated recipes','pgcpu1-evidence-dag-v1.mjs',"plain.length===p.plainBytes&&hash(plain)===p.plainSha256",'plain.length===p.plainBytes'],
 ['cleanup-required','private combined result','pgcpu1-typed-campaign-result-v5.mjs',"check(cleanup.complete===true,'CLEANUP_REQUIRED')","check(true,'CLEANUP_REQUIRED')"],
 ['context-required','private combined result','pgcpu1-typed-campaign-result-v5.mjs',"p.context.cellId===permit.cellId",'true'],
 ['native-held-alive','new native capture','pgcpu1-held-descendant-capture-v1.cs','Need(r.OpenedAlive,"EXITED_BEFORE_HOLD");','Need(true,"EXITED_BEFORE_HOLD");'],
 ['native-prearm','new native capture','pgcpu1-acquisition-kernel-v7.cs','new HeldDescendantCaptureV1(owned.job, container, cutoffQpc)','null']
];
const results=[];
for(const [id,pattern,file,find,replacement] of cases){
 const temp=mkdtempSync(join(tmpdir(),'sf-desc-source-fault-')),textOnly=file.endsWith('.cs'),env={...process.env};
 for(const name of names){let t=readFileSync(join(lib,name),'utf8');if(name===file){if(!t.includes(find))throw Error('ANCHOR '+id);t=t.replace(find,replacement);}
  t=t.replace(/(['"])(\.\.?\/[^'"\r\n]+)\1/g,(_,q,p)=>{const target=p.startsWith('./')&&names.includes(p.slice(2))?pathToFileURL(join(temp,p.slice(2))):new URL(p,pathToFileURL(join(lib,name)));return q+target.href+q;});
  writeFileSync(join(temp,name),t);const syntax=spawnSync(process.execPath,['--check',join(temp,name)],{encoding:'utf8',windowsHide:true,timeout:10000});if(syntax.status!==0)throw Error('SYNTAX '+id+' '+name);
 }
 if(textOnly){let t=readFileSync(join(native,file),'utf8');if(!t.includes(find))throw Error('NATIVE ANCHOR');writeFileSync(join(temp,file),t.replace(find,replacement));env['PGCPU1_DESC_NATIVE_'+file]=join(temp,file);}
 for(const [key,name] of [['SESSION','pgcpu1-typed-campaign-session-v6.mjs'],['ENTRY','pgcpu1-typed-parent-entry-v5.mjs'],['PIPE','pgcpu1-acquisition-private-pipe-v8.mjs'],['CELL','pgcpu1-typed-campaign-cell-v6.mjs'],['RESULT','pgcpu1-typed-campaign-result-v5.mjs'],['DAG','pgcpu1-evidence-dag-v1.mjs']])env['PGCPU1_DESC_'+key+'_URL']=pathToFileURL(join(temp,name)).href;
 const run=spawnSync(process.execPath,['--test','--test-reporter=tap','--test-name-pattern='+pattern,join(root,'calibration/region-lab/test/pgcpu1-descendants-live-v1/descendant-integration.test.mjs')],{env,encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,windowsHide:true});
 const log=(run.stdout??'')+(run.stderr??'');writeFileSync(join(out,id+'.tap'),log);
 const detected=run.status===1&&/failureType: 'testCodeFailure'/.test(log)&&/name: 'AssertionError'/.test(log)&&!/(SyntaxError|ERR_MODULE_NOT_FOUND|cancelledByParent|unhandledRejection)/.test(log);
 const item={id,kind:textOnly?'native-TEXT-only':'JS-behavioral',detected,status:run.status,signal:run.signal,error:run.error?.message??null,syntaxChecks:names.length,privateCopies:temp};results.push(item);console.log(JSON.stringify(item));
}
const summary={total:results.length,detected:results.filter(x=>x.detected).length,jsBehavioral:results.filter(x=>x.kind==='JS-behavioral'&&x.detected).length,nativeTextOnly:results.filter(x=>x.kind==='native-TEXT-only'&&x.detected).length,results};writeFileSync(join(out,'source-faults.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'});process.exitCode=summary.detected===summary.total?0:1;
