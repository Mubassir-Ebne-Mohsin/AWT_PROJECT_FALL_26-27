'use strict';
// Versioned (v2) packet/inventory verifier that hashes only through the injected bounded pool.
// Source-only: no CLI, receipt, process launch or host preflight.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const I=require('../investigation-workspace-w7/inventory.cjs'),W4=require('../investigation-preparation-memory-w4/prepare.cjs');
const SECRET=/(^|[\\/])\.env(?:\.|$)/i;
const target=(root,p)=>path.isAbsolute(p)?p:path.join(root,p);
async function verifyPins(pins,{root,pool,kind,label}){assert.ok(Array.isArray(pins)&&pins.length>0,'PINS_REQUIRED');for(let i=0;i<pins.length;i+=8)await Promise.all(pins.slice(i,i+8).map(async pin=>{assert.match(pin.sha256,/^[a-f0-9]{64}$/);assert.equal(await pool.hash(target(root,pin.path),kind),pin.sha256,'PIN_MISMATCH:'+pin.path);}));return pins.length;}
async function verifyInventoryV2({file,sha256,count,root,pool,recorder,lines=I.lines}){
 assert.match(sha256,/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(count)&&count>0&&count<=100000,'INVENTORY_COUNT');
 recorder.checkpoint('inventory.verify');assert.equal(await pool.hash(file,'inventory'),sha256,'INVENTORY_DIGEST');
 let observed=0,previous='',batch=[],targetStage=false;const digest=crypto.createHash('sha256');
 const flush=async()=>{if(!targetStage){recorder.checkpoint('target.hash');targetStage=true;}await Promise.all(batch.map(async pin=>{assert.equal(await pool.hash(target(root,pin.path),'target'),pin.sha256,'PIN_MISMATCH:'+pin.path);}));batch=[];pool.setCounter('inventoryLines',observed);recorder.assertHealthy();};
 for await(const line of lines(file)){digest.update(line+'\n');const pin=JSON.parse(line);assert.deepEqual(Object.keys(pin).sort(),['path','sha256']);assert.ok(typeof pin.path==='string'&&pin.path>previous&&!SECRET.test(pin.path),'INVENTORY_ORDER_OR_SECRET');assert.match(pin.sha256,/^[a-f0-9]{64}$/);previous=pin.path;observed++;assert.ok(observed<=count,'INVENTORY_COUNT');batch.push(pin);if(batch.length===8)await flush();}
 if(batch.length)await flush();
 recorder.checkpoint('inventory.final');assert.equal(observed,count,'INVENTORY_COUNT');assert.equal(digest.digest('hex'),sha256,'INVENTORY_CHANGED_DURING_READ');pool.setCounter('inventoryLines',observed);
 return {verified:true,count:observed,targetFiles:observed};
}
function validateShape(p,{format,runId,inventoryPath}){
 assert.equal(p.format,format,'PACKET_FORMAT');assert.equal(p.runId,runId,'PACKET_RUN');assert.equal(p.minimumAvailableMiB,2048);assert.equal(p.minimumLogicalCpus,4);assert.equal(p.memoryIntervalMs,500);assert.equal(p.liveModelCallsAuthorized,false);assert.equal(p.automaticRetry,false);
 assert.equal(p.compilerProfile?.compilerV8HeapMiB,768);assert.equal(p.phases.build.dockerRequired,false);assert.equal(p.phases.rehearsal.dockerRequired,true);assert.equal(p.phases.build.workMs,540000);assert.equal(p.phases.rehearsal.workMs,360000);assert.equal(p.phases.build.cleanupMs+p.phases.rehearsal.cleanupMs,120000);assert.ok(p.phases.build.workMs+p.phases.rehearsal.workMs+120000<=p.activeWallBudgetMs);
 assert.equal(Object.hasOwn(p,'pins'),false,'NO_RETAINED_PIN_ARRAY');assert.equal(p.pinInventory.path,inventoryPath,'INVENTORY_PATH');return true;
}
// Mandatory order: packet parse -> binding sources -> inventory digest -> every target pin -> final streamed digest.
async function verifyPacketV2({packetPath,root,recorder,pool,shape,extraChecks=()=>{},lines,readPacket=W4.readPacket,statSync=fs.statSync}){
 assert.ok(statSync(packetPath).size<=1048576,'PACKET_METADATA_LIMIT');
 const p=readPacket(packetPath,recorder);validateShape(p,shape);
 recorder.checkpoint('binding.verify');const bindings=await verifyPins(p.compilerBindingSources,{root,pool,kind:'binding'});
 const inv=await verifyInventoryV2({file:target(root,p.pinInventory.path),sha256:p.pinInventory.sha256,count:p.pinInventory.count,root,pool,recorder,lines});
 await extraChecks(p);
 return {verified:true,packet:p,bindingFiles:bindings,count:inv.count,targetFiles:inv.targetFiles};
}
module.exports={verifyPins,verifyInventoryV2,validateShape,verifyPacketV2};
