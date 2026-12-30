'use strict';
// Offline component only: no automatic installation, host check, receipt or CLI.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const LIMITS=Object.freeze({slots:8,chunkBytes:65536,scratchBytes:524288});
function create({deadline,now=()=>Date.now(),assertHealthy,onProgress=()=>{},io=fs.promises,allocate=Buffer.allocUnsafeSlow}={}){
 assert.ok(Number.isFinite(deadline));assert.equal(typeof assertHealthy,'function');assertHealthy();const initialNow=now();assert.ok(Number.isFinite(initialNow)&&initialNow<deadline,'HASH_ORIGINAL_DEADLINE');
 const free=Array.from({length:8},()=>{const b=allocate(65536);assert.ok(Buffer.isBuffer(b)&&b.length===65536,'HASH_BUFFER_SIZE');return b;});
 assert.equal(new Set(free).size,8,'HASH_BUFFER_ALIAS');assert.equal(new Set(free.map(b=>b.buffer)).size,8,'HASH_BACKING_ALIAS');
 let active=0,peak=0,reads=0,files=0,bytes=0,opened=0,closed=0,last=initialNow,failure=null,phase='idle';
 const snapshot=()=>({phase,activeHashes:active,peakActiveHashes:peak,readCalls:reads,filesHashed:files,bytesRead:bytes,opened,closed,allocatedBuffers:8,scratchBytes:524288,failed:failure!==null});
 function check(next){if(failure)throw failure;const t=now();assert.ok(Number.isFinite(t)&&t>=last&&t<deadline,'HASH_ORIGINAL_DEADLINE');last=t;assertHealthy();phase=next;onProgress(snapshot());}
 function fail(error){failure=failure||error;return failure;}
 async function hash(file){let buffer,handle,result;try{
  check('source.before-open');assert.equal(typeof file,'string');assert.ok(!/(^|[\\/])\.env(?:\.|$)/i.test(file),'SECRET_SOURCE_REJECTED');assert.ok(active<8,'HASH_CONCURRENCY_LIMIT');
  buffer=free.pop();assert.ok(buffer);active++;peak=Math.max(peak,active);handle=await io.open(file,'r');opened++;check('source.after-open');
  const initial=await handle.stat();assert.ok(initial.isFile()&&Number.isSafeInteger(initial.size)&&initial.size>=0,'HASH_REGULAR_FILE_REQUIRED');
  const digest=crypto.createHash('sha256');let size=0;
  for(;;){check('source.before-read');const value=await handle.read(buffer,0,65536,null);reads++;check('source.after-read');const n=value.bytesRead;assert.ok(Number.isSafeInteger(n)&&n>=0&&n<=65536,'HASH_READ_COUNT');if(n===0)break;
   size+=n;bytes+=n;assert.ok(size<=initial.size,'HASH_SOURCE_CHANGED');digest.update(buffer.subarray(0,n));
  }
  const final=await handle.stat();assert.equal(size,initial.size,'HASH_SOURCE_TRUNCATED');for(const key of ['size','mtimeMs','ino','dev'])assert.equal(final[key],initial[key],'HASH_SOURCE_CHANGED');check('source.before-close');result=digest.digest('hex');
 }catch(error){fail(error);}finally{
  if(handle){try{await handle.close();closed++;}catch(error){fail(error);}}
  if(buffer){free.push(buffer);active--;}
 }
 if(failure)throw failure;
 try{check('source.complete');files++;if(active===0)phase='idle';return result;}catch(error){throw fail(error);}
 }
 return {hash,snapshot,limits:LIMITS};
}
module.exports={create,LIMITS};
