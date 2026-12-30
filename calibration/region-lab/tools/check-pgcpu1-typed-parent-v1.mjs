/** Source-only fault checks. Subprocesses execute Node unit tests, never native adapters. */
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../../../',import.meta.url)),sourcePath=path.join(root,'calibration/region-lab/lib/pgcpu1-typed-parent-entry-v1.mjs'),testPath=path.join(root,'calibration/region-lab/test/pgcpu1-typed-parent-v1/parent.test.mjs');
const source=fs.readFileSync(sourcePath,'utf8'),hash=b=>createHash('sha256').update(b).digest('hex');
const cases=[
 ['command-pin','sha(Buffer.from(p.commandLine))===p.commandSha256','true'],
 ['environment-pin',"sha(Buffer.from(p.environmentBlock,'utf16le'))===p.environmentSha256",'true'],
 ['startup-pending','startup.complete===false&&startup.nativePending===true','true'],
 ['same-broker','!same(descriptor.broker,p.broker)','false'],
 ['single-host-count','descriptor.parentOwnedBrokerCount!==1','false'],
 ['held-identity',"check(same(identity,entry.identity),'HELD_IDENTITY')","check(true,'HELD_IDENTITY')"],
 ['baseline-before-resume',"await bounded('baseline:'+launchKey,()=>runtime.registerNative(image,{deadlineParentMs}),deadlineParentMs);",'/* omitted baseline */'],
 ['resume-once',"check(resumed?.previousSuspendCount===1,'RESUME_COUNT')","check(true,'RESUME_COUNT')"],
 ['postgres-descendant','observed.heldDescendantVerified===true','true'],
 ['online-output','/^Online(?:\\r?\\n)?$/.test(result.stdout)','true'],
 ['native-output-budget','maxBytes:1024','maxBytes:1048576'],
 ['helper-job','proof.verified===true','true'],
 ['no-legacy-launch',"check(options.ownershipProtocol==='typed-acquisition-v1','COORDINATOR_TYPED_OWNERSHIP_REQUIRED')","check(true,'COORDINATOR_TYPED_OWNERSHIP_REQUIRED')"],
 ['distinct-threads','![...workers].some(([other,w])=>other!==role&&w.identity.threadId===identity.threadId)','true'],
 ['held-scope-evidence','scope?.heldWorkloadEvidenceConsistent===true','true'],
 ['listener-absent','stopped.listenerAbsent===true','true'],
 ['cutoff-reset',"if(cleaning){check(cutoff===cutoffParentMs,'CUTOFF_RESET');return cleaning;}",'if(cleaning){return cleaning;}'],
 ['configuration-snapshot','...structuredClone(configuration),binding:configuration.binding','...configuration,binding:configuration.binding'],
 ['observation-clock','sample.observedMs<=now()','true'],
 ['power-failure-fence',"}catch(e){faults.push(e.message);throw e;}\n }\n function lock",'}catch(e){throw e;}\n }\n function lock']
];
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pgcpu1-parent-mutants-')),results=[];
try{
 for(const [name,before,after]of cases){
  if(source.split(before).length!==2)throw Error('Nonunique fault anchor: '+name);
  const absolute=source.replace(before,after).replace(/from '(\.\/[^']+)'/g,(_,spec)=>"from '"+new URL(spec,pathToFileURL(sourcePath)).href+"'");const file=path.join(tmp,name+'.mjs');fs.writeFileSync(file,absolute);
  const syntax=spawnSync(process.execPath,['--check',file],{encoding:'utf8',windowsHide:true,timeout:10000});
  const run=syntax.status===0?spawnSync(process.execPath,['--max-old-space-size=256','--test','--test-reporter=tap','--test-concurrency=1','--test-timeout=15000',testPath],{cwd:root,env:{...process.env,TYPED_PARENT_SOURCE_URL:pathToFileURL(file).href},encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024}):null;
  const output=(run?.stdout??'')+(run?.stderr??''),assertions=(output.match(/code: 'ERR_ASSERTION'/g)??[]).length,detected=syntax.status===0&&run?.status===1&&assertions>0&&!/ERR_MODULE_NOT_FOUND|SyntaxError|testTimeoutFailure|cancelledByParent|unhandledRejection/.test(output)&&/# cancelled 0/.test(output);
  results.push({name,syntaxValid:syntax.status===0,testExit:run?.status??null,assertionFailures:assertions,detected,mutantSha256:hash(absolute),outputSha256:hash(output),failedTests:[...output.matchAll(/^not ok \d+ - (.*)$/gm)].map(x=>x[1])});
 }
}finally{const resolved=path.resolve(tmp);if(!resolved.startsWith(path.resolve(os.tmpdir())+path.sep)||!path.basename(resolved).startsWith('pgcpu1-parent-mutants-'))throw Error('Unsafe temporary cleanup');fs.rmSync(resolved,{recursive:true,force:true});}
const result={format:'pgcpu1-typed-parent-source-faults-v1',sourceSha256:hash(source),total:results.length,detected:results.filter(r=>r.detected).length,results,nativeExecuted:false,complete:false,physicalQualified:false};
const output=process.argv[2];if(output)fs.writeFileSync(path.resolve(output),JSON.stringify(result,null,2)+'\n');process.stdout.write(JSON.stringify({total:result.total,detected:result.detected,failures:results.filter(r=>!r.detected).map(r=>r.name),nativeExecuted:false})+'\n');if(result.detected!==result.total)process.exitCode=1;
