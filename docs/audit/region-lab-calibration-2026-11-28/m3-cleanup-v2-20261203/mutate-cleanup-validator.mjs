// Assertion-mutation check for the V2 cleanup-proof validator. Mutates the validator IN PLACE, runs only the CV2 tests,
// ALWAYS restores the exact original bytes (hash-verified). A mutation is "caught" when the CV2 tests fail.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {spawnSync} from 'node:child_process';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',rl=root+'/calibration/region-lab';
const target=rl+'/lib/timing-r2-m3-cleanup-proof-v2.mjs',original=fs.readFileSync(target),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const src=original.toString('utf8');
const M=[
 ['no-op wrapper (V1 verdict only)',"if(extra.length===0)return {...base,cleanupProofV2:{valid:true,reasons:[]}};","return base;if(extra.length===0)return {...base,cleanupProofV2:{valid:true,reasons:[]}};"],
 ['skip physical branch',"if(physical){\n  if(!isObj(b))","if(false){\n  if(!isObj(b))"],
 ['accept missing broker',"if(!isObj(b)){fail('broker cleanup proof missing');return reasons;}","if(!isObj(b)){return reasons;}"],
 ['ignore broker aggregate',"if(b.cleanupComplete!==true)fail('broker cleanup incomplete');",""],
 ['ignore broker cutoff',"if(!finite(b.cutoffEpoch)||Math.abs(b.cutoffEpoch-cutoff)>EPS)fail('broker cutoff mismatch');",""],
 ['ignore broker exit',"if(s.exited!==true||s.exitCode!==0)fail('broker did not exit cleanly');",""],
 ['ignore broker in-budget',"if(s.inBudgetVerified!==true)fail('broker shutdown not in budget');",""],
 ['ignore broker unresolved jobs',"if(!emptyArray(s.unresolvedJobIds))fail('broker unresolved jobs');",""],
 ['ignore shutdown reply',"if(!isObj(r)||r.ok!==true||r.shutdown!==true||r.expiredBeforeOrDuringShutdown!==false||r.inBudgetVerified!==true||r.allVerifiedEmpty!==true||r.unresolvedCount!==0)fail('broker shutdown reply not affirmative');",""],
 ['ignore ownership debt',"if(b.unresolvedContainers!==0)fail('broker ownership debt');",""],
 ['ignore process inventory',"if(!isObj(inv)||inv.parentOwnedBrokerCount!==1||inv.resourceWorkerBrokerCount!==0)fail('broker process inventory');",""],
 ['ignore endpoint inventory list',"if(!Array.isArray(list)||list.length!==expected.length||list.some((e,i)=>!isObj(e)||e.kind!==expected[i]))fail('broker endpoint inventory');\n  else{","if(false)fail('x');\n  else if(Array.isArray(list)){"],
 ['ignore endpoint/raw proof disagreement',"||hashR2(e.proof)!==hashR2(proofs[i])",""],
 ['ignore echo exit',"if(proof.exited!==true)fail(name+' did not exit');",""],
 ['ignore worker timedOut',"if(proof.timedOut!==false)fail(name+' close timed out or unverified');",""],
 ['ignore worker close reply generation',"if(typeof generation!=='string'||reply.generation!==generation)fail(name+' close reply generation');",""],
 ['ignore sampler cleanupComplete',"if(p.cleanupComplete!==true)fail(name+' cleanup incomplete');",""],
 ['ignore sampler unverified query',"if(p.unverifiedQueries!==0)fail(name+' unverified query');",""],
 ['ignore sampler unresolved scopes',"if(!emptyArray(p.unresolvedScopeIds))fail(name+' unresolved scopes');",""],
 ['ignore containment incomplete',"if(k.cleanupComplete!==true)fail('containment cleanup incomplete');",""],
 ['ignore containment cutoff',"if(!finite(k.cleanupDeadlineEpochMs)||Math.abs(k.cleanupDeadlineEpochMs-cutoff)>EPS)fail('containment cutoff mismatch');",""],
 ['ignore finished-after-cutoff',"if(c.finishedParent>c.deadlineParent+EPS)fail('cleanup proof: finished after cutoff');",""],
 ['ignore duration mismatch',"if(Math.abs(c.durationMs-(c.finishedParent-c.startedParent))>1e-3)fail('cleanup proof: duration mismatch');",""],
 ['ignore deadlineExceeded absence',"if(c.deadlineExceeded!==false)fail('cleanup proof: deadline not affirmatively met');",""],
 ['allow broker on synthetic',"if(b!==undefined&&b!==null)fail('synthetic raw must not carry broker proof');",""],
 ['throwing instead of rejecting',"catch{return ['cleanup proof: malformed evidence'];}","catch(e){throw e;}"],
];
const results=[];let restored=false;
try{
 const base=spawnSync(process.execPath,['--test','--test-name-pattern=CV2',rl+'/test/timing-r2-m3-cleanup-v2.test.mjs'],{encoding:'utf8',timeout:240000});
 results.push({id:'baseline-unmutated',exitCode:base.status,expected:0});
 for(const [id,from,to] of M){
  if(!src.includes(from)){results.push({id,caught:false,error:'MUTATION_TARGET_NOT_FOUND'});continue;}
  fs.writeFileSync(target,src.replace(from,to));
  const r=spawnSync(process.execPath,['--test','--test-name-pattern=CV2',rl+'/test/timing-r2-m3-cleanup-v2.test.mjs'],{encoding:'utf8',timeout:240000});
  results.push({id,caught:r.status!==0,exitCode:r.status});
 }
}finally{fs.writeFileSync(target,original);restored=sha(fs.readFileSync(target))===sha(original);}
const out={status:results.slice(1).every(r=>r.caught)&&results[0].exitCode===0&&restored?'ALL_MUTATIONS_CAUGHT':'MUTATION_GAP',total:M.length,caught:results.slice(1).filter(r=>r.caught).length,restoredExactBytes:restored,validatorSha256:sha(original),results,nativeExecuted:false};
fs.writeFileSync(root+'/docs/audit/region-lab-calibration-2026-11-28/m3-cleanup-v2-20261203/mutation-results.json',JSON.stringify(out,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:out.status,total:out.total,caught:out.caught,restored}));
