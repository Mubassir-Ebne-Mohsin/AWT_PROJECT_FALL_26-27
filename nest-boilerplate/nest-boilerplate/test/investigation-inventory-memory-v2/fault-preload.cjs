'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');const name=process.env.SF_INVENTORY_V2_FAULT,read=fs.readFileSync;
const faults={
 skipInventoryDigest:['verify.cjs',"assert.equal(await pool.hash(file,'inventory'),sha256,'INVENTORY_DIGEST');","await pool.hash(file,'inventory');"],
 skipTargetDigest:['verify.cjs',"assert.equal(await pool.hash(target(root,pin.path),'target'),pin.sha256,'PIN_MISMATCH:'+pin.path);","await pool.hash(target(root,pin.path),'target');"],
 skipBindingVerification:['verify.cjs',"const bindings=await verifyPins(p.compilerBindingSources,{root,pool,kind:'binding'});","const bindings=0;"],
 skipFinalDigest:['verify.cjs',"assert.equal(digest.digest('hex'),sha256,'INVENTORY_CHANGED_DURING_READ');","digest.digest('hex');"],
 skipCountCheck:['verify.cjs',"assert.equal(observed,count,'INVENTORY_COUNT');","void 0;"],
 skipCoverageBeforeSnapshot:['prepare.cjs',"assert.equal(s.filesTarget,verification.count,'FULL_TARGET_COVERAGE');",""],
 allocationChurn:['pooled-hash.cjs','buffer=free.pop();active++;','buffer=allocate(65536);free.pop();active++;'],
 deadlineMissed:['pooled-hash.cjs','t<deadline,','t<=deadline+600000,'],
 deadlineExtended:['prepare.cjs','pool=createPool({...poolOptions,deadline,now,','pool=createPool({...poolOptions,deadline:deadline+600000,now,'],
 observerBypass:['prepare.cjs','assertHealthy:()=>recorder.observe(),','assertHealthy:()=>{},'],
 floorNotChecked:['attribution.cjs','low=a<floor;','low=false;'],
 earlyEofAccepted:['pooled-hash.cjs',"assert.equal(size,initial.size,'HASH_SOURCE_TRUNCATED');",''],
 closeFailureSwallowed:['pooled-hash.cjs','closeFailures++;fail(error);','closeFailures++;'],
 recorderCloseSwallowed:['attribution.cjs',"stop('PREPARE_MEMORY_OBSERVER_FAILED');throw e;}}\n try{sample('helper.start')","stop('PREPARE_MEMORY_OBSERVER_FAILED');}}\n try{sample('helper.start')"],
 prematureSuccess:['prepare.cjs','await pool.drain();check();recorder.assertHealthy();\n  const s=pool.assertComplete();','check();recorder.assertHealthy();\n  const s=pool.snapshot();'],
 noSeal:['pooled-hash.cjs','sealed=true;phase=\'closed\';','phase=\'closed\';'],
 noDrainOnFailure:['prepare.cjs','try{if(pool)await pool.close();}catch{}',''],
 validatorTargetCount:['attribution.cjs',"assert.equal(f.filesTarget,expectedTargets,'PROGRESS_TARGET_COUNT');",''],
 validatorPending:['attribution.cjs',"assert.equal(f.activeHashes,0,'PROGRESS_PENDING_WORK');",''],
 unboundedProgress:['attribution.cjs',"assert.ok(Object.keys(p).length===allowed.size&&Object.keys(p).every(k=>allowed.has(k)),'PROGRESS_KEYS');",''],
 concurrencyUncapped:['pooled-hash.cjs',"if(active>=8||free.length===0)throw Error('HASH_CONCURRENCY_LIMIT');",''],
 secretAllowed:['pooled-hash.cjs',"assert.ok(!/(^|[\\\\/])\\.env(?:\\.|$)/i.test(file),'SECRET_SOURCE_REJECTED');",''],
 observeFloorSilent:['attribution.cjs',"if(low){stop('PREPARE_MEMORY_FLOOR');throw Error('PREPARE_MEMORY_FLOOR');}}\n function setProgress","}\n function setProgress"]
};
const row=faults[name];if(!row)throw Error('UNKNOWN_FAULT');const target=path.resolve(__dirname,row[0]);
fs.readFileSync=function(file,...args){const value=read.call(this,file,...args);if(typeof file==='string'&&path.resolve(file)===target){const raw=Buffer.isBuffer(value)?value.toString('utf8'):value,text=raw.replace(/\r\n/g,'\n');const result=text.replace(row[1],row[2]);if(result===text)throw Error('FAULT_NOT_APPLIED:'+name);new vm.Script(result,{filename:target});console.log('FAULT_APPLIED:'+name);return Buffer.isBuffer(value)?Buffer.from(result):result;}return value;};
module.exports={names:Object.keys(faults)};
