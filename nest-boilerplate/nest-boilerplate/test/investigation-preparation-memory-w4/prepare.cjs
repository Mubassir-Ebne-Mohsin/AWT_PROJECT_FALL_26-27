'use strict';
// Source-only integration primitive: no CLI, receipt activation, subprocess or build launcher.
const fs=require('node:fs'),assert=require('node:assert/strict'),{createAttribution}=require('./attribution.cjs');
function readPacket(file,recorder,{read=fs.readFileSync,parse=JSON.parse}={}){recorder.checkpoint('packet.before-read');let text=read(file,'utf8');recorder.checkpoint('packet.after-read');const packet=parse(text);text=null;recorder.checkpoint('packet.after-parse');return packet;}
async function prepareWithAttribution({recorderOptions,assertAuthorized,verifyPacket,snapshot,deadline,now=()=>performance.now(),createRecorder=createAttribution}){
 assert.equal(typeof assertAuthorized,'function');assert.equal(typeof verifyPacket,'function');assert.equal(typeof snapshot,'function');assert.ok(Number.isFinite(deadline),'ORIGINAL_DEADLINE_REQUIRED');const check=()=>{assert.ok(now()<deadline,'PREPARE_ORIGINAL_DEADLINE');};check();
 const recorder=createRecorder(recorderOptions);try{await assertAuthorized();check();recorder.checkpoint('verification.before');const packet=await verifyPacket(recorder);check();recorder.assertHealthy();recorder.checkpoint('verification.after');recorder.checkpoint('snapshot.before');const result=await snapshot(packet,recorder);check();recorder.assertHealthy();recorder.checkpoint('snapshot.after');recorder.checkpoint('helper.complete');return {result,memory:recorder.summary()};}finally{recorder.close();}}
module.exports={readPacket,prepareWithAttribution};
