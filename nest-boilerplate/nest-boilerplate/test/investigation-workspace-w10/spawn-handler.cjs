'use strict';
const assert=require('node:assert/strict');
const {assertNodeFlags}=require('../investigation-webpack-bridge-v1/workers.cjs');
// Source-only component. A future versioned bootstrap must provide pinned authority,
// inherited Job containment, recorder and original-deadline reconciliation.
function create({nodeExecutable,tscPath,tsconfigPath,cwd,environment,preloadPath,tokenize,verifyBinding,launch,ledger,beforeExit,now,deadline,cacheDir}){
 for(const f of [tokenize,verifyBinding,launch,beforeExit,now])assert.equal(typeof f,'function');
 assert.ok(Number.isFinite(deadline));
 const currentEnvironment=()=>Object.freeze({...((typeof environment==='function')?environment():environment)});let env=currentEnvironment();
 assertNodeFlags(['--max-old-space-size=768',...tokenize(env.NODE_OPTIONS||'')],preloadPath);
 const args=Object.freeze([tscPath,'--showConfig','--project',tsconfigPath,'--pretty','false']);
 const full=Object.freeze([tscPath,'--project',tsconfigPath,'--noEmit','--declarationMap','false','--emitDeclarationOnly','false']);const incremental=Object.freeze([...full,'--tsBuildInfoFile',require('node:path').join(cacheDir,'.tsbuildinfo')]);const shapes=[args,full,incremental];const records=new Map();let count=0,queries=0,typechecks=0,last=-Infinity,failed=false;
 function reject(code){failed=true;return ledger.reject(code);}
 function clock(){const t=now();if(failed)return reject('TSCONFIG_HANDLER_FAILED');if(!Number.isFinite(t)||t<last||t>=deadline)return reject('TSCONFIG_ORIGINAL_DEADLINE');last=t;}
 function binding(){clock();try{verifyBinding();}catch{return reject('TSCONFIG_SOURCE_BINDING');}}
 function spawn(command,argv,options){
  binding();try{env=currentEnvironment();assert.ok(Array.isArray(argv)&&argv.every(value=>typeof value==='string'),'TYPED_ARGV_ARRAY_REQUIRED');
   assert.equal(command,nodeExecutable);assert.ok(shapes.some(shape=>JSON.stringify(argv)===JSON.stringify(shape)),'EXACT_TYPED_CLI_ARGUMENTS');
   assert.deepEqual(Object.keys(options).sort(),['cwd','detached','env','shell','stdio']);
   assert.equal(options.cwd,cwd);assert.equal(options.detached,false);assert.equal(options.shell,false);
   assert.deepEqual(options.stdio,['ignore','pipe','pipe']);assert.deepEqual(options.env,env);
   assertNodeFlags(['--max-old-space-size=768',...tokenize(options.env.NODE_OPTIONS||'')],preloadPath);
  }catch{return reject('TSCONFIG_LAUNCH_REJECTED');}
  const query=JSON.stringify(argv)===JSON.stringify(args);if(count>=4||(query?queries>=3:typechecks>=1))return reject('TSCONFIG_LAUNCH_LIMIT');ledger.admit();count++;if(query)queries++;else typechecks++;
  let child;try{child=launch(command,['--max-old-space-size=768',...argv],{cwd,detached:false,shell:false,stdio:['ignore','pipe','pipe'],env:{...env}});}catch{return reject('TSCONFIG_SPAWN_FAILED');}
  try{assert.ok(child&&child.stdout&&child.stderr);assert.equal(typeof child.once,'function');ledger.start(child.pid,'spawn');assert.ok(!records.has(child.pid));}catch{return reject('TSCONFIG_CHILD_INVALID');}
  const r={bytes:0,exit:false,close:false};records.set(child.pid,r);
  const guarded=fn=>(...values)=>{try{binding();fn(...values);}catch{failed=true;try{ledger.reject('TSCONFIG_EVIDENCE_FAILED');}catch{}}};
  for(const stream of [child.stdout,child.stderr])stream.on('data',guarded(chunk=>{r.bytes+=Buffer.byteLength(chunk);if(r.bytes>1048576)reject('TSCONFIG_OUTPUT_LIMIT');}));
  child.once('error',guarded(()=>ledger.error(child.pid)));
  child.once('exit',guarded((code,signal)=>{beforeExit(child.pid);ledger.exit(child.pid,code,signal);r.exit=true;}));
  child.once('close',guarded((code,signal)=>{ledger.close(child.pid,code,signal);r.close=true;}));
  return child;
 }
 return {spawn,poll(){binding();ledger.poll();},finish(){binding();for(const r of records.values())if(!r.exit||!r.close)return reject('TSCONFIG_PENDING_CLOSURE');return {launches:count,closed:true};}};
}
module.exports={create};
