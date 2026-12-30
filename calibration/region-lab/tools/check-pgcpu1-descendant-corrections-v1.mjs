/** D1-D5 private-copy fault checks. Native variants are TEXT-only; never compiled or run. */
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=resolve(fileURLToPath(new URL('../../..',import.meta.url))),lib=join(root,'calibration/region-lab/lib'),native=join(root,'calibration/region-lab/native');
if(!process.argv[2])throw Error('New audit directory required');const out=resolve(process.argv[2]);mkdirSync(out,{recursive:true});
const names=['pgcpu1-native-descendant-closure-v1.mjs','pgcpu1-evidence-dag-v2.mjs','pgcpu1-acquisition-private-pipe-v9.mjs','pgcpu1-acquisition-host-provider-v9.mjs','pgcpu1-coverage-provider-lifecycle-v9.mjs','pgcpu1-observer-provider-bridge-v6.mjs','pgcpu1-typed-campaign-session-v7.mjs','pgcpu1-typed-parent-entry-v6.mjs','pgcpu1-typed-campaign-result-v6.mjs','pgcpu1-typed-campaign-cell-v7.mjs','pgcpu1-observed-campaign-v8.mjs'];
const cases=[
 {id:'D1-stale-source-path',pattern:'D1 exact',file:'pgcpu1-native-descendant-closure-v1.mjs',find:"p.path.replaceAll('\\\\','/').endsWith('/'+PGCPU1_NATIVE_DESCENDANT_SOURCES_V1[role])",replace:'true'},
 {id:'D3-unique-budget',pattern:'D3a',file:'pgcpu1-evidence-dag-v2.mjs',find:"const wire=Buffer.from(JSON.stringify(row));uniqueBytes+=wire.length;check(uniqueBytes<=STORED,'UNIQUE_BUDGET');",replace:'const wire=Buffer.from(JSON.stringify(row));uniqueBytes+=wire.length;'},
 {id:'D3-decode-depth',pattern:'D3b',file:'pgcpu1-evidence-dag-v2.mjs',transform:t=>{const i=t.indexOf('export function decodeEvidenceDagV2');return t.slice(0,i)+t.slice(i).replaceAll("check(depth<=DEPTH,'DEPTH');",'').replace('size<=EXPANDED&&depth<=DEPTH','size<=EXPANDED');}},
 {id:'D4-accessor-guard',pattern:'D4a',file:'pgcpu1-evidence-dag-v2.mjs',find:"Object.hasOwn(d[k],'value')",replace:'true'},
 {id:'D4-orphan-guard',pattern:'D4b',file:'pgcpu1-evidence-dag-v2.mjs',find:"check(reachable.size===table.size,'ORPHAN_NODES');",replace:''},
 {id:'D4-extra-field-guard',pattern:'D4b',file:'pgcpu1-evidence-dag-v2.mjs',find:'Object.keys(v).length===keys.length',replace:'true'},
 {id:'D5-cleanup-reserve',pattern:'D5 finite',file:'pgcpu1-native-descendant-closure-v1.mjs',find:'PGCPU1_RPC_CLEANUP_V1.includes(op)||serial<PGCPU1_RPC_NORMAL_V1',replace:'true'},
 {id:'D5-total-cap',pattern:'D5 finite',file:'pgcpu1-native-descendant-closure-v1.mjs',find:'serial<PGCPU1_RPC_TOTAL_V1',replace:'true'},
 {id:'D2-native-wake',pattern:'D2 native',file:'pgcpu1-held-descendant-capture-v2.cs',find:'PostQueuedCompletionStatus(port,WakeMessage,new UIntPtr(1),IntPtr.Zero)',replace:'false'},
 {id:'D2-native-shared-cutoff',pattern:'D2 native',file:'pgcpu1-acquisition-private-host-v8.cs',find:'x.DisposeUntil(finalCutoff)',replace:'x.Dispose()'},
 {id:'D2-native-missing-notice-wait',pattern:'D2 native',file:'pgcpu1-held-descendant-capture-v2.cs',find:'Need(StopAndJoin(originalCutoffQpc,50)',replace:'while(Stopwatch.GetTimestamp()<originalCutoffQpc)Thread.Sleep(1);Need(StopAndJoin(originalCutoffQpc,50)'},
 {id:'D5-native-counter',pattern:'D5 finite',file:'pgcpu1-acquisition-private-host-v8.cs',find:'RpcTotalLimit = 16384, RpcNormalLimit = 8192',replace:'RpcTotalLimit = 1024, RpcNormalLimit = 8192'}
];
const results=[];
for(const fault of cases){
 const temp=mkdtempSync(join(tmpdir(),'sf-dd-source-fault-')),textOnly=fault.file.endsWith('.cs'),env={...process.env};
 for(const name of names){let t=readFileSync(join(lib,name),'utf8');if(name===fault.file){if(fault.transform){const u=fault.transform(t);if(u===t)throw Error('TRANSFORM '+fault.id);t=u;}else{if(!t.includes(fault.find))throw Error('ANCHOR '+fault.id+' '+fault.find);t=t.replace(fault.find,fault.replace);}}
  t=t.replace(/(['"])(\.\.?\/[^'"\r\n]+)\1/g,(_,q,p)=>{const target=p.startsWith('./')&&names.includes(p.slice(2))?pathToFileURL(join(temp,p.slice(2))):new URL(p,pathToFileURL(join(lib,name)));return q+target.href+q;});
  writeFileSync(join(temp,name),t);const s=spawnSync(process.execPath,['--check',join(temp,name)],{encoding:'utf8',timeout:10000,windowsHide:true});if(s.status!==0)throw Error('SYNTAX '+fault.id+' '+name);
 }
 if(textOnly){let t=readFileSync(join(native,fault.file),'utf8');if(!t.includes(fault.find))throw Error('NATIVE ANCHOR');writeFileSync(join(temp,fault.file),t.replace(fault.find,fault.replace));env[fault.file.includes('capture')?'PGCPU1_DD_CAPTURE_PATH':fault.file.includes('kernel')?'PGCPU1_DD_KERNEL_PATH':'PGCPU1_DD_HOST_PATH']=join(temp,fault.file);}
 for(const [key,name] of [['SESSION','pgcpu1-typed-campaign-session-v7.mjs'],['ENTRY','pgcpu1-typed-parent-entry-v6.mjs'],['PIPE','pgcpu1-acquisition-private-pipe-v9.mjs'],['CELL','pgcpu1-typed-campaign-cell-v7.mjs'],['RESULT','pgcpu1-typed-campaign-result-v6.mjs'],['DAG','pgcpu1-evidence-dag-v2.mjs'],['CLOSURE','pgcpu1-native-descendant-closure-v1.mjs']])env['PGCPU1_DD_'+key+'_URL']=pathToFileURL(join(temp,name)).href;
 env.PGCPU1_DD_PIPE_PATH=join(temp,'pgcpu1-acquisition-private-pipe-v9.mjs');
 const r=spawnSync(process.execPath,['--test','--test-reporter=tap','--test-name-pattern='+fault.pattern,join(root,'calibration/region-lab/test/pgcpu1-descendants-corrections-v1/descendant-corrections.test.mjs')],{env,encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,windowsHide:true});
 const log=(r.stdout??'')+(r.stderr??'');writeFileSync(join(out,fault.id+'.tap'),log);
 const detected=r.status===1&&/failureType: 'testCodeFailure'/.test(log)&&/name: 'AssertionError'/.test(log)&&!/(SyntaxError|ERR_MODULE_NOT_FOUND|cancelledByParent|unhandledRejection)/.test(log);
 const item={id:fault.id,kind:textOnly?'native-TEXT-only':'JS-behavioral',detected,status:r.status,signal:r.signal,error:r.error?.message??null,syntaxChecks:names.length,privateCopies:temp};results.push(item);console.log(JSON.stringify(item));
}
const summary={total:results.length,detected:results.filter(x=>x.detected).length,jsBehavioral:results.filter(x=>x.kind==='JS-behavioral'&&x.detected).length,nativeTextOnly:results.filter(x=>x.kind==='native-TEXT-only'&&x.detected).length,results};writeFileSync(join(out,'source-faults.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'});process.exitCode=summary.detected===summary.total?0:1;
