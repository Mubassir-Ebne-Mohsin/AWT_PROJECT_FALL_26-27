import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {spawn} from 'node:child_process';import {performance} from 'node:perf_hooks';
import {loadChildAuthorityV16,assertChildAuthorityV16} from './workload-authority-v16.mjs';
import {collectHttpV16,createRealHttpDriverV16,collectPowerV16,queryRealPowerV16} from './real-workload-collector-v16.mjs';
import {retainsWorkAfterStopV16} from './workload-lifecycle-v16.mjs';
export async function runRealWorkloadEntryV16(authority){
  assertChildAuthorityV16(authority);const {args,cell}=authority,identity={v:16,runId:args['run-id'],nonce:args.nonce,pid:process.pid},seq={control:0,data:0};let total=0,queue=Promise.resolve(),stopping=false,heartbeat=null,localDeadline=null;const digest=createHash('sha256');
  const emit=(stream,kind,data={})=>{const b=Buffer.from(JSON.stringify({...identity,stream,seq:seq[stream]++,kind,...data})+'\n');total+=b.length;if(total>1048576||b.length>8192)throw Error('WORKLOAD_OUTPUT_BUDGET');if(stream==='data')digest.update(b);queue=queue.then(()=>new Promise((resolve,reject)=>process.stdout.write(b,e=>e?reject(e):resolve())));queue.catch(()=>{});return queue;};
  const control=(kind,data)=>emit('control',kind,data),data=(kind,row)=>emit('data',kind,{row});
  const stop=async(code=0)=>{if(retainsWorkAfterStopV16({mode:cell.mode,role:args.role,code}))return;if(stopping)return;stopping=true;clearInterval(heartbeat);clearTimeout(localDeadline);try{await queue;}catch{code=2;}process.stdout.write('',()=>process.exit(code));};
  localDeadline=setTimeout(()=>{void stop(3);},55000);
  if(args.role==='leaf'){await new Promise(r=>setTimeout(r,50000));await stop();return;}
  if(args.role==='intermediate'){const childArgs=authority.profile.arguments.map(s=>s.startsWith('--role=')?'--role=leaf':s);const child=spawn(process.execPath,[fileURLToPath(import.meta.url),...childArgs],{shell:false,windowsHide:true,detached:false,stdio:'ignore',env:{...authority.profile.environment}});await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});process.stdout.write(JSON.stringify({v:16,kind:'leaf-started',nonce:args.nonce,pid:child.pid})+'\n',()=>process.exit(0));return;}
  let input='';process.stdin.on('data',b=>{input+=b.toString('utf8');if(input.length>4096){void stop(2);return;}let n;while((n=input.indexOf('\n'))>=0){const line=input.slice(0,n);input=input.slice(n+1);try{const m=JSON.parse(line);if(Object.keys(m).sort().join('|')!=='kind|nonce|runId|v'||m.v!==1||m.kind!=='stop'||m.runId!==args['run-id']||m.nonce!==args.nonce)throw Error('STOP_BINDING');void stop();}catch{void stop(2);}}});process.stdin.on('end',()=>void stop(2));
  if(cell.mode==='no-hello')return;
  await control('hello');heartbeat=setInterval(()=>{void control('heartbeat');},250);await control('acquiring');
  const spawnDescendant=async role=>{const childArgs=authority.profile.arguments.map(s=>s.startsWith('--role=')?'--role='+role:s);const child=spawn(process.execPath,[fileURLToPath(import.meta.url),...childArgs],{shell:false,windowsHide:true,detached:false,stdio:role==='intermediate'?['ignore','pipe','pipe']:'ignore',env:{...authority.profile.environment}});await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});return child;};
  let driver=null;
  try{
    if(cell.mode==='http'){driver=createRealHttpDriverV16(authority,cell.variant);await driver.prepare();}
    await control('acquired');await control('capturing');
    if(cell.mode==='http'){const result=await collectHttpV16({clock:{now:()=>performance.now(),at(t,fn){const h=setTimeout(fn,Math.max(0,t-performance.now()));return()=>clearTimeout(h);}},driver,emit:data});data('summary',{requests:result.requests,lateResponses:result.lateResponses,resources:result.resources});}
    else if(cell.mode==='power'){const result=await collectPowerV16({clock:{now:()=>performance.now()},query:()=>queryRealPowerV16(authority),emit:data});data('summary',{powerSamples:result.samples.length});}
    else if(cell.mode==='healthy')await new Promise(r=>setTimeout(r,500));
    else if(cell.mode==='orphan-after-intermediate-exit'){
      const middle=await spawnDescendant('intermediate');let stdout='',stderr='';middle.stdout.on('data',b=>{stdout+=b.toString('utf8');if(stdout.length>1024)middle.kill('SIGKILL');});middle.stderr.on('data',b=>{stderr+=b.toString('utf8');if(stderr.length>1024)middle.kill('SIGKILL');});
      await new Promise((resolve,reject)=>{middle.once('error',reject);middle.once('close',code=>code===0?resolve():reject(Error('INTERMEDIATE_EXIT')));});const m=JSON.parse(stdout);if(m.v!==16||m.kind!=='leaf-started'||m.nonce!==args.nonce||!Number.isInteger(m.pid)||stderr)throw Error('ORPHAN_BINDING');await control('intermediate-closed',{reportedLeafPid:m.pid});await new Promise(r=>setTimeout(r,1000));
    }else{
      const child=await spawnDescendant('leaf');await control('descendant-started',{reportedPid:child.pid});
      if(cell.mode==='stall'){await new Promise(r=>setTimeout(r,1000));Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50000);return;}
      if(cell.mode==='crash-descendant'){await new Promise(r=>setTimeout(r,800));process.exit(1);}
      if(cell.mode==='leak-after-done')await new Promise(r=>setTimeout(r,500));
    }
    await queue;await control('done',{digest:digest.copy().digest('hex'),claimsCleanup:true});
  }catch(e){if(driver)try{await driver.close();}catch{}try{await control('fatal',{reason:String(e.message).slice(0,96)});}catch{}await stop(2);}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{const authority=loadChildAuthorityV16({argv:process.argv.slice(2),nodePath:process.execPath,entryPath:fileURLToPath(import.meta.url)});await runRealWorkloadEntryV16(authority);}catch(e){console.error('PRIVATE_WORKLOAD_REFUSED:'+e.message);process.exitCode=2;}
}
