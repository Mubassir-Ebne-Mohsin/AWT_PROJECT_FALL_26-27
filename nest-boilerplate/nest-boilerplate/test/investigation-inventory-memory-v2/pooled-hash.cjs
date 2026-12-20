'use strict';
// Versioned (v2) reusable hash-buffer pool. Offline component: no CLI, host check or receipt.
// Adds over v1: tracked in-flight work, drain/close with sealing (no late progress callbacks),
// handle accounting, per-kind counters, bounded scalar counters and explicit completion assertions.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const LIMITS=Object.freeze({slots:8,chunkBytes:65536,scratchBytes:524288});
const KINDS=Object.freeze(['binding','inventory','target','snapshot']);
function create({deadline,now=()=>Date.now(),assertHealthy,onProgress=()=>{},io=fs.promises,allocate=Buffer.allocUnsafeSlow}={}){
 assert.ok(Number.isFinite(deadline),'HASH_DEADLINE_REQUIRED');assert.equal(typeof assertHealthy,'function');assert.equal(typeof onProgress,'function');
 const initialNow=now();assert.ok(Number.isFinite(initialNow)&&initialNow<deadline,'HASH_ORIGINAL_DEADLINE');assertHealthy();
 const free=Array.from({length:8},()=>{const b=allocate(65536);assert.ok(Buffer.isBuffer(b)&&b.length===65536,'HASH_BUFFER_SIZE');return b;});
 assert.equal(new Set(free).size,8,'HASH_BUFFER_ALIAS');assert.equal(new Set(free.map(b=>b.buffer)).size,8,'HASH_BACKING_ALIAS');
 const pending=new Set(),files={binding:0,inventory:0,target:0,snapshot:0};
 let active=0,peak=0,reads=0,bytes=0,opened=0,released=0,closeFailures=0,inventoryLines=0,last=initialNow,failure=null,sealed=false,phase='idle',lastKind='none';
 const snapshot=()=>({phase,lastKind,activeHashes:active,pendingHashes:pending.size,peakActiveHashes:peak,readCalls:reads,bytesRead:bytes,opened,closed:released,closeFailures,filesBinding:files.binding,filesInventory:files.inventory,filesTarget:files.target,filesSnapshot:files.snapshot,inventoryLines,allocatedBuffers:8,scratchBytes:524288,failed:failure!==null});
 function fail(error){failure=failure||error;return failure;}
 function check(next){
  if(failure)throw failure;if(sealed)throw Error('HASH_POOL_CLOSED');
  const t=now();assert.ok(Number.isFinite(t)&&t>=last&&t<deadline,'HASH_ORIGINAL_DEADLINE');last=t;assertHealthy();phase=next;onProgress(snapshot());
 }
 async function run(file,kind){
  let buffer,handle,result,owned=false;
  try{
   assert.ok(KINDS.includes(kind),'HASH_KIND');check('source.before-open');assert.equal(typeof file,'string');
   assert.ok(!/(^|[\\/])\.env(?:\.|$)/i.test(file),'SECRET_SOURCE_REJECTED');
   if(active>=8||free.length===0)throw Error('HASH_CONCURRENCY_LIMIT');
   buffer=free.pop();active++;owned=true;lastKind=kind;peak=Math.max(peak,active);
   handle=await io.open(file,'r');opened++;check('source.after-open');
   const initial=await handle.stat();assert.ok(initial.isFile()&&Number.isSafeInteger(initial.size)&&initial.size>=0,'HASH_REGULAR_FILE_REQUIRED');
   const digest=crypto.createHash('sha256');let size=0;
   for(;;){check('source.before-read');const value=await handle.read(buffer,0,65536,null);reads++;check('source.after-read');const n=value.bytesRead;assert.ok(Number.isSafeInteger(n)&&n>=0&&n<=65536,'HASH_READ_COUNT');if(n===0)break;size+=n;bytes+=n;assert.ok(size<=initial.size,'HASH_SOURCE_CHANGED');digest.update(buffer.subarray(0,n));}
   const final=await handle.stat();assert.equal(size,initial.size,'HASH_SOURCE_TRUNCATED');for(const key of ['size','mtimeMs','ino','dev'])assert.equal(final[key],initial[key],'HASH_SOURCE_CHANGED');
   check('source.before-close');result=digest.digest('hex');
  }catch(error){fail(error);}finally{
   if(handle){try{await handle.close();}catch(error){closeFailures++;fail(error);}released++;}
   if(owned){free.push(buffer);active--;}
  }
  if(failure)throw failure;
  try{check('source.complete');files[kind]++;if(active===0)phase='idle';onProgress(snapshot());return result;}catch(error){throw fail(error);}
 }
 function hash(file,kind='target'){const p=run(file,kind);pending.add(p);const clean=()=>pending.delete(p);p.then(clean,clean);return p;}
 async function drain(){while(pending.size)await Promise.allSettled([...pending]);}
 function setCounter(name,value){assert.equal(name,'inventoryLines','HASH_COUNTER');assert.ok(Number.isSafeInteger(value)&&value>=inventoryLines,'HASH_COUNTER_VALUE');inventoryLines=value;}
 function assertComplete(){if(failure)throw failure;assert.equal(pending.size,0,'HASH_PENDING_WORK');assert.equal(active,0,'HASH_PENDING_WORK');assert.equal(opened,released,'HASH_HANDLE_LEAK');assert.equal(closeFailures,0,'HASH_CLOSE_FAILURE');return snapshot();}
 async function close(){await drain();sealed=true;phase='closed';return assertComplete();}
 return {hash,drain,close,assertComplete,setCounter,snapshot,limits:LIMITS,get failed(){return failure!==null;}};
}
module.exports={create,LIMITS,KINDS};
