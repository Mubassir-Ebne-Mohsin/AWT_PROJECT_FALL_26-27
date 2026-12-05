const fs=require('node:fs'),{registerHooks}=require('node:module');const id=process.env.SF_LP1_MUTATION;
const changes={
 EXTRA_PARSE:['timing-r2-low-perturbation-observer.mjs',"onStdoutData(chunk){this.capture('in',chunk);", "onStdoutData(chunk){JSON.parse(Buffer.from(chunk).toString('utf8'));this.capture('in',chunk);"],
 NO_FENCE:['timing-r2-low-perturbation-observer.mjs','if(this.lpStop)return Promise.reject(new Error(this.lpStop));','if(false)return Promise.reject(new Error(this.lpStop));'],
 ALLOW_UNKNOWN:['timing-r2-low-perturbation-observer.mjs','if(rawSample.acPower!==true)','if(rawSample.acPower===false)'],
 EXTEND_CLEANUP:['timing-r2-low-perturbation-phase1.mjs','budgetMs: 5000','budgetMs: 50000'],
 HIDE_IDENTITY:['timing-r2-low-perturbation-observer.mjs','bound.reply=m;const request=bound.request;','bound.reply=m;const request=bound.request;if(request.jobId)m.jobId=request.jobId;'],
 WRONG_BYTES:['timing-r2-low-perturbation-observer.mjs','this.lpBytes+=bytes.length','this.lpBytes+=1'],
 FALSE_PASS:['timing-r2-low-perturbation-observer.mjs','stageBPassed:false','stageBPassed:true'],
 UNBOUNDED_METADATA:['timing-r2-low-perturbation-observer.mjs','if(this.lpMetadata>=this.lpLimits.metadataRecords)','if(false)'],
 SKIP_LATE_BOUNDARY:['timing-r2-low-perturbation-observer.mjs','if(this.activeJobIds.size===0&&this.lpCursor<this.lpEntries.length)this.interpret();','if(false)this.interpret();'],
 BACKDATE_OBSERVATION:['timing-r2-low-perturbation-phase1.mjs','const observationCompletedAt = now();','const observationCompletedAt = rawSample.callEnd;']};
const change=changes[id];if(!change)throw Error('UNKNOWN_MUTATION');
registerHooks({load(u,c,next){if(!u.endsWith('/'+change[0]))return next(u,c);const source=fs.readFileSync(new URL(u),'utf8');if(!source.includes(change[1]))throw Error('MUTATION_TARGET_MISSING:'+id);return{format:'module',source:source.replaceAll(change[1],change[2]),shortCircuit:true};}});
