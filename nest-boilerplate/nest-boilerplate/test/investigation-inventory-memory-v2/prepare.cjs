'use strict';
// Versioned (v2) preparation orchestration. Source-only primitive: no CLI, receipt activation, subprocess or build launcher.
const assert=require('node:assert/strict'),pooled=require('./pooled-hash.cjs'),{createAttribution}=require('./attribution.cjs');
async function prepareWithPool({recorderOptions,assertAuthorized,verifyPacket,snapshot,deadline,now=()=>performance.now(),createRecorder=createAttribution,createPool=pooled.create,poolOptions={}}){
 assert.equal(typeof assertAuthorized,'function');assert.equal(typeof verifyPacket,'function');assert.equal(typeof snapshot,'function');assert.ok(Number.isFinite(deadline),'ORIGINAL_DEADLINE_REQUIRED');
 const check=()=>{assert.ok(now()<deadline,'PREPARE_ORIGINAL_DEADLINE');};check();
 const recorder=createRecorder(recorderOptions);let pool,result,memory;
 try{
  pool=createPool({...poolOptions,deadline,now,assertHealthy:()=>recorder.observe(),onProgress:s=>recorder.setProgress(s)});
  await assertAuthorized();check();recorder.checkpoint('verification.before');
  const verification=await verifyPacket({recorder,pool});await pool.drain();check();recorder.assertHealthy();
  const s=pool.assertComplete();assert.equal(verification?.verified,true,'VERIFICATION_REQUIRED');assert.equal(s.filesTarget,verification.count,'FULL_TARGET_COVERAGE');assert.equal(s.inventoryLines,verification.count,'FULL_INVENTORY_COVERAGE');assert.ok(s.filesInventory>=1&&s.filesBinding>=1,'FULL_SOURCE_VERIFICATION_REQUIRED');
  recorder.checkpoint('verification.after');recorder.checkpoint('snapshot.before');
  result=await snapshot({packet:verification.packet,recorder,pool,verification});await pool.drain();check();recorder.assertHealthy();pool.assertComplete();recorder.checkpoint('snapshot.after');
  const final=await pool.close();recorder.setProgress(final);recorder.checkpoint('helper.complete');memory=recorder.summary();
 }finally{
  try{if(pool)await pool.close();}catch{}
  recorder.close();
 }
 return {result,memory};
}
module.exports={prepareWithPool};
