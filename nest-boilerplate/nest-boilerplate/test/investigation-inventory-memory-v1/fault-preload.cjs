'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');const name=process.env.SF_INVENTORY_MEMORY_FAULT,read=fs.readFileSync;
const faults={
 allocation:['pooled-hash.cjs','buffer=free.pop();','buffer=allocate(65536);free.pop();'],
 partial:['pooled-hash.cjs','digest.update(buffer.subarray(0,n));','digest.update(buffer);'],
 deadline:['pooled-hash.cjs','t<deadline','t<=deadline'],
 observer:['pooled-hash.cjs',"last=t;assertHealthy();phase=next;","last=t;phase=next;"],
 truncated:['pooled-hash.cjs',"assert.equal(size,initial.size,'HASH_SOURCE_TRUNCATED');",''],
 sourceChanged:['pooled-hash.cjs',"assert.equal(final[key],initial[key],'HASH_SOURCE_CHANGED');",'void 0;'],
 close:['pooled-hash.cjs','closed++;}catch(error){fail(error);}','closed++;}catch(error){}'],
 secret:["pooled-hash.cjs","assert.ok(!/(^|[\\\\/])\\.env(?:\\.|$)/i.test(file),'SECRET_SOURCE_REJECTED');",""],
 concurrency:['pooled-hash.cjs',"assert.ok(active<8,'HASH_CONCURRENCY_LIMIT');",''],
 inventoryDigest:['../investigation-workspace-w7/inventory.cjs',"assert.equal(await hashFile(file),sha256,'INVENTORY_DIGEST');",'await hashFile(file);'],
 targetDigest:['../investigation-workspace-w7/inventory.cjs',"assert.equal(await hashFile(target),pin.sha256,'PIN_MISMATCH:'+pin.path);",'await hashFile(target);'],
 count:['../investigation-workspace-w7/inventory.cjs',"assert.equal(observed,count,'INVENTORY_COUNT');",''],
 finalDigest:['../investigation-workspace-w7/inventory.cjs',"assert.equal(digest.digest('hex'),sha256,'INVENTORY_CHANGED_DURING_READ');",'digest.digest("hex");']
};
const row=faults[name];if(!row)throw Error('UNKNOWN_FAULT');const target=path.resolve(__dirname,row[0]);
fs.readFileSync=function(file,...args){const value=read.call(this,file,...args);if(typeof file==='string'&&path.resolve(file)===target){const text=Buffer.isBuffer(value)?value.toString('utf8'):value;const result=text.replace(row[1],row[2]);if(result===text)throw Error('FAULT_NOT_APPLIED:'+name);new vm.Script(result,{filename:target});console.log('FAULT_APPLIED:'+name);return Buffer.isBuffer(value)?Buffer.from(result):result;}return value;};
