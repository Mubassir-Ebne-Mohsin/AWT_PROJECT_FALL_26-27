/** Offline-only byte/proof replay and writer. Never starts a child or executes a native binary. */
import {LowPerturbationBrokerClientR2} from './timing-r2-low-perturbation-observer.mjs';
import {TIMING_R2_SHA,parsePowerStatusOutputV2} from './timing-r2-core.mjs';
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {parentPort,workerData} from 'node:worker_threads';
const ALLOWED=Object.freeze({'phase.json':25165824,'capture.json':2097152,'summary.json':65536,'execution-started.json':65536});
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const ensure=(ok,why)=>{if(!ok)throw new Error(why);};
export function verifyEvidence(output){
 ensure(!fs.lstatSync(output).isSymbolicLink(),'LP1_EVIDENCE_SYMLINK');
 ensure(JSON.stringify(fs.readdirSync(output).sort())===JSON.stringify([...Object.keys(ALLOWED),'manifest.json'].sort()),'LP1_EVIDENCE_FILE_SET');
 const mf=path.join(output,'manifest.json');ensure(fs.lstatSync(mf).isFile()&&fs.statSync(mf).size<=65536,'LP1_MANIFEST_LIMIT');
 const manifest=JSON.parse(fs.readFileSync(mf));ensure(manifest.format==='stressforge-lp1-native-evidence-v1'&&manifest.complete===true,'LP1_MANIFEST_INCOMPLETE');
 ensure(JSON.stringify(Object.keys(manifest.files).sort())===JSON.stringify(Object.keys(ALLOWED).sort()),'LP1_MANIFEST_FILE_SET');
 let total=fs.statSync(mf).size;
 for(const [file,limit]of Object.entries(ALLOWED)){const f=path.join(output,file),st=fs.lstatSync(f);ensure(st.isFile()&&!st.isSymbolicLink()&&st.size<=limit,'LP1_ARTIFACT_LIMIT_OR_SYMLINK');const bytes=fs.readFileSync(f);ensure(bytes.length===manifest.files[file].bytes&&digest(bytes)===manifest.files[file].sha256,'LP1_ARTIFACT_HASH:'+file);JSON.parse(bytes);total+=bytes.length;}
 ensure(total<=33554432,'LP1_TOTAL_LIMIT');
 const marker=JSON.parse(fs.readFileSync(path.join(output,'execution-started.json'))),summary=JSON.parse(fs.readFileSync(path.join(output,'summary.json')));
 ensure(marker.runId===manifest.runId&&marker.packetSha256===manifest.packetSha256&&summary.packetSha256===manifest.packetSha256,'LP1_EVIDENCE_BINDING');
 ensure(summary.stage8Accepted===false&&summary.stageBPassed===false,'LP1_NO_ACCEPTANCE_CLAIM');
 const phase=JSON.parse(fs.readFileSync(path.join(output,'phase.json'))),capture=JSON.parse(fs.readFileSync(path.join(output,'capture.json')));
 ensure(marker.runId==='lp1-native-observation-1'&&marker.attemptConsumed===true,'LP1_START_BINDING');
 ensure(capture.format==='stressforge-lp1-native-raw-v1'&&Array.isArray(capture.wire)&&capture.wire.length<=4096,'LP1_CAPTURE_SHAPE');
 let wireBytes=0,lastAt=-Infinity;
 for(const [i,e]of capture.wire.entries()){
  ensure(e.sequence===i&&(e.direction==='in'||e.direction==='out')&&Number.isFinite(e.atMs)&&e.atMs>=lastAt&&typeof e.bytesBase64==='string','LP1_WIRE_SEQUENCE');
  const bytes=Buffer.from(e.bytesBase64,'base64');ensure(bytes.toString('base64')===e.bytesBase64,'LP1_BASE64');lastAt=e.atMs;wireBytes+=bytes.length;
 }
 ensure(wireBytes===capture.capturedBytes&&wireBytes<=1048576&&Number.isSafeInteger(capture.droppedBytes)&&capture.droppedBytes>=0,'LP1_CAPTURE_BYTE_COUNT');
 ensure(summary.completedCount===phase.completedCount&&JSON.stringify(summary.cleanupProof)===JSON.stringify(phase.cleanupProof??null)&&summary.abortedReason===(phase.abortedReason??null),'LP1_SUMMARY_PHASE_DISAGREEMENT');
 if(phase.observation?.wire)ensure(JSON.stringify(phase.observation.wire)===JSON.stringify(capture.wire),'LP1_RAW_CAPTURE_DISAGREEMENT');
 const clean=summary.outcome==='INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES';
 if(clean)ensure(phase.samples?.length===30&&phase.samples.every(s=>s.valid===true&&s.cleanupComplete===true&&s.acPower===true)&&phase.cleanupProof?.cleanupComplete===true&&phase.cleanupProof.unresolvedContainers===0&&phase.abortedReason===null&&capture.fault===null&&capture.droppedBytes===0&&phase.observation?.classification?.classification===summary.outcome,'LP1_FALSE_CLEAN');
 const attribution=clean||/^(H1_|H2_|H3_|OTHER_NON_AFFIRMATIVE)/.test(summary.outcome);
 if(attribution){
  ensure(capture.droppedBytes===0&&capture.fault===null&&Array.isArray(capture.normalizedProofs)&&capture.normalizedProofs.length<=4096&&Array.isArray(capture.sampleBindings),'LP1_REPLAY_INPUT');
  const replay=new LowPerturbationBrokerClientR2({receipt:{proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true},expectedHelperBinarySha256:'f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94',syntheticTransport:true,transportFactory:()=>{throw new Error('LP1_OFFLINE_SPAWN_FORBIDDEN');},now:()=>lastAt,timeOrigin:capture.timeOrigin});
  replay.lpEntries=capture.wire.map(e=>({...e,bytes:Buffer.from(e.bytesBase64,'base64')}));replay.lpBytes=wireBytes;replay.lpNormalizedProofs=capture.normalizedProofs;
  replay.interpret();ensure(replay.lpFault===null&&[...replay.lpRequests.values()].every(x=>x.reply!==null),'LP1_WIRE_REPLAY_INVALID');
  ensure(capture.sampleBindings.length===phase.samples.length&&phase.completedCount===phase.samples.length,'LP1_SAMPLE_BINDINGS_MISSING');
  const scopes=new Set();
  for(const [i,sample]of phase.samples.entries()){
   const b=capture.sampleBindings[i];ensure(b.index===i&&sample.sampleIndex===i&&sample.plannedTickOffsetMs===i*1000&&b.launched===Number.isFinite(sample.queryLaunchRequestedAt)&&b.valid===sample.valid&&b.acPower===sample.acPower&&b.sampleCallEnd===sample.callEnd,'LP1_SAMPLE_BINDING_DISAGREEMENT');
   if(b.launched){const job=[...replay.lpJobs.values()].find(j=>j.scopeId===b.scopeId);ensure(job&&job.scopeId==='stageb-p1-seq-q'+(i+1)&&job.pid===b.pid&&!scopes.has(b.scopeId)&&replay.lpExited.has(job.jobId)&&replay.lpProofs.some(p=>p.jobId===job.jobId),'LP1_WIRE_SAMPLE_IDENTITY');scopes.add(b.scopeId);const completions=replay.lpFrames.filter(f=>f.direction==='in'&&f.raw.type==='job-exited'&&f.raw.jobId===job.jobId);ensure(completions.length===1,'LP1_WIRE_POWER_COMPLETION');const completion=completions[0].raw,parsed=parsePowerStatusOutputV2(completion);ensure(parsed.ok===true&&parsed.acPower===sample.acPower&&completion.outputBytes===Buffer.byteLength(completion.stdout+completion.stderr,'utf8'),'LP1_WIRE_POWER_DISAGREEMENT');}
  }
  const computed=replay.classify(phase);ensure(computed.classification===summary.outcome,'LP1_WIRE_CLASSIFICATION_DISAGREEMENT');
  ensure(JSON.stringify(replay.lpProofs)===JSON.stringify(phase.observation?.proofs),'LP1_WIRE_PROOFS_MISSING_OR_DISAGREE');
  ensure(JSON.stringify(replay.lpFrames)===JSON.stringify(phase.observation?.frames),'LP1_WIRE_FRAMES_MISSING_OR_DISAGREE');
 }
 return {verified:true,files:5,totalBytes:total,summary};
}
export function writeEvidence({output,phase,capture,summary,packetHash,runId}){
 ensure(!fs.lstatSync(output).isSymbolicLink(),'LP1_OUTPUT_SYMLINK');
 ensure(JSON.stringify(fs.readdirSync(output))===JSON.stringify(['execution-started.json']),'LP1_OUTPUT_NOT_EXCLUSIVE');
 const files={};let total=0;
 for(const [file,value]of Object.entries({'phase.json':phase,'capture.json':capture,'summary.json':summary})){
  const bytes=Buffer.from(JSON.stringify(value));ensure(bytes.length<=ALLOWED[file],'LP1_ARTIFACT_LIMIT:'+file);total+=bytes.length;ensure(total<=33554432,'LP1_TOTAL_LIMIT');
  fs.writeFileSync(path.join(output,file),bytes,{flag:'wx'});files[file]={bytes:bytes.length,sha256:digest(bytes)};
 }
 const markerPath=path.join(output,'execution-started.json');ensure(fs.lstatSync(markerPath).isFile()&&!fs.lstatSync(markerPath).isSymbolicLink(),'LP1_MARKER_SYMLINK');const marker=fs.readFileSync(markerPath);ensure(marker.length<=ALLOWED['execution-started.json'],'LP1_MARKER_LIMIT');files['execution-started.json']={bytes:marker.length,sha256:digest(marker)};
 const manifest={format:'stressforge-lp1-native-evidence-v1',complete:true,runId,packetSha256:packetHash,files};
 fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest),{flag:'wx'});
 return verifyEvidence(output);
}
if(parentPort){try{parentPort.postMessage(workerData.mode==='verify'?verifyEvidence(workerData.output):writeEvidence(workerData));}catch(e){parentPort.postMessage({verified:false,error:e.message});}}
