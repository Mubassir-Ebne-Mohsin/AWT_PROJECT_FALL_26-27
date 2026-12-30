/** Offline diagnostics only. Never authorizes execution or establishes campaign acceptance. */
import { createHash } from 'node:crypto';
export const proposedRules = Object.freeze({
  version: 'stage9-extension-diagnostics-draft1',
  throughputRelative: .10, p50Relative: .15, p50AbsoluteMs: 1,
  p95Relative: .20, p95AbsoluteMs: 2, errorRelative: .20, errorAbsolute: .01,
  minimumSuccessfulSamples: 1000, generatorP99Ms: 5, generatorMaxMs: 50,
});
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const finite = (n, name, min = 0) => { if (typeof n !== 'number' || !Number.isFinite(n) || n < min) throw Error('INVALID_' + name); return n; };
const exact = (v, keys, name) => { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join('|') !== [...keys].sort().join('|')) throw Error('INVALID_' + name); };
export function percentile(values, q) {
  if (!Array.isArray(values) || !values.length || !Number.isFinite(q) || q <= 0 || q > 1) throw Error('INVALID_PERCENTILE');
  values.forEach(n => finite(n, 'SAMPLE')); const sorted = [...values].sort((a,b) => a-b);
  return sorted[Math.floor(q * sorted.length) - 1];
}
export function validatePlan(plan) {
  exact(plan, ['cellId','family','seed','warmupMs','measurementMs','drainMs','arrivals'], 'PLAN');
  if (typeof plan.cellId !== 'string' || !/^[a-z][a-z0-9-]{0,95}$/.test(plan.cellId) || !['pool-healthy','pool-pressure','breaker-retry','autoscale-ramp','dns-no-fallback','dns-fallback','all-five'].includes(plan.family)) throw Error('INVALID_CELL');
  if (!Number.isInteger(plan.seed) || plan.seed < 0 || plan.seed > 4294967295) throw Error('INVALID_SEED');
  finite(plan.warmupMs,'WARMUP'); finite(plan.measurementMs,'WINDOW',10000); finite(plan.drainMs,'DRAIN',1);
  if(plan.warmupMs>120000||plan.measurementMs>3600000||plan.drainMs>60000)throw Error('INVALID_WINDOW');
  if(!Array.isArray(plan.arrivals)||!plan.arrivals.length||plan.arrivals.length>100000)throw Error('INVALID_ARRIVALS');
  const end=plan.warmupMs+plan.measurementMs; let prior=-1; const ids=new Set();
  for(const row of plan.arrivals){exact(row,['id','scheduledMs','deadlineMs'],'ARRIVAL');if(typeof row.id!=='string'||!row.id||row.id.length>96||ids.has(row.id))throw Error('INVALID_ARRIVAL_ID');ids.add(row.id);finite(row.scheduledMs,'SCHEDULE');finite(row.deadlineMs,'DEADLINE',1);if(row.scheduledMs<prior||row.scheduledMs>=end||row.deadlineMs>plan.drainMs)throw Error('INVALID_SCHEDULE');prior=row.scheduledMs;}
  return hash(plan);
}
/** Raw records include every warmup/measurement root, including unsent/late requests. */
export function summarizeTrace(plan, trace) {
  const planSha256=validatePlan(plan);exact(trace,['planSha256','cleanupComplete','roots'],'TRACE');
  if(trace.planSha256!==planSha256||typeof trace.cleanupComplete!=='boolean'||!Array.isArray(trace.roots)||trace.roots.length!==plan.arrivals.length)throw Error('TRACE_PLAN_MISMATCH');
  const mapped=new Map();for(const row of trace.roots){exact(row,['id','sentMs','observedMs','outcome'],'ROOT');if(typeof row.id!=='string'||mapped.has(row.id))throw Error('DUPLICATE_ROOT');if(!['success','error','timeout','unsent'].includes(row.outcome))throw Error('INVALID_OUTCOME');mapped.set(row.id,row);}
  const issues=[],latencies=[],dispatch=[];let measured=0,successes=0,errors=0;
  const end=plan.warmupMs+plan.measurementMs,stop=end+plan.drainMs;
  for(const arrival of plan.arrivals){const row=mapped.get(arrival.id);if(!row)throw Error('MISSING_ROOT');const included=arrival.scheduledMs>=plan.warmupMs;
    if(included)measured++;
    if(row.outcome==='unsent'){if(row.sentMs!==null||row.observedMs!==null)throw Error('INVALID_UNSENT');issues.push('UNSENT_ROOT:'+row.id);if(included)errors++;continue;}
    finite(row.sentMs,'SENT');finite(row.observedMs,'OBSERVED');if(row.sentMs<arrival.scheduledMs||row.observedMs<row.sentMs||row.observedMs>stop)throw Error('INVALID_ROOT_CLOCK');
    dispatch.push(row.sentMs-arrival.scheduledMs);
    const timely=row.observedMs<=arrival.scheduledMs+arrival.deadlineMs;
    if(!timely&&row.outcome==='success')issues.push('LATE_RESPONSE_MARKED_SUCCESS:'+row.id);
    if(row.outcome==='timeout'&&row.observedMs<arrival.scheduledMs+arrival.deadlineMs)throw Error('EARLY_TIMEOUT');
    if(included){if(row.outcome==='success'&&timely){successes++;latencies.push(row.observedMs-arrival.scheduledMs);}else errors++;}
  }
  if(!trace.cleanupComplete)issues.push('CLEANUP_UNVERIFIED');
  if(dispatch.length&&(percentile(dispatch,.99)>proposedRules.generatorP99Ms||Math.max(...dispatch)>proposedRules.generatorMaxMs))issues.push('GENERATOR_LAG');
  if(!measured)issues.push('NO_MEASURED_ROOTS');
  return {planSha256,operationallyValid:issues.length===0,issues,measured,successes,errors,
    metrics:{throughputRps:successes/(plan.measurementMs/1000),errorRate:measured?errors/measured:null,p50Ms:latencies.length?percentile(latencies,.5):null,p95Ms:latencies.length?percentile(latencies,.95):null},
    successfulSampleCount:latencies.length};
}
export function comparePrediction(plan,trace,prediction){
  const measured=summarizeTrace(plan,trace);exact(prediction,['planSha256','modelSha256','metrics'],'PREDICTION');
  if(prediction.planSha256!==measured.planSha256||!/^[a-f0-9]{64}$/.test(prediction.modelSha256))throw Error('PREDICTION_BINDING_MISMATCH');
  exact(prediction.metrics,['throughputRps','errorRate','p50Ms','p95Ms'],'METRICS');
  finite(prediction.metrics.throughputRps,'THROUGHPUT');finite(prediction.metrics.errorRate,'ERROR_RATE');if(prediction.metrics.errorRate>1)throw Error('INVALID_ERROR_RATE');
  for(const k of ['p50Ms','p95Ms'])if(prediction.metrics[k]!==null)finite(prediction.metrics[k],k);
  if(prediction.metrics.p50Ms!==null&&prediction.metrics.p95Ms!==null&&prediction.metrics.p50Ms>prediction.metrics.p95Ms)throw Error('INVALID_PERCENTILE_ORDER');
  const r=proposedRules,checks=[];
  for(const [metric,relative,absolute]of [['throughputRps',r.throughputRelative,0],['errorRate',r.errorRelative,r.errorAbsolute],['p50Ms',r.p50Relative,r.p50AbsoluteMs],['p95Ms',r.p95Relative,r.p95AbsoluteMs]]){
    const observed=measured.metrics[metric],predicted=prediction.metrics[metric],enough=!metric.endsWith('Ms')||measured.successfulSampleCount>=r.minimumSuccessfulSamples;
    const tolerance=observed===null?null:Math.max(relative*observed,absolute);
    checks.push({metric,observed,predicted,tolerance,status:!measured.operationallyValid||!enough||observed===null||predicted===null?'inconclusive':Math.abs(predicted-observed)<=tolerance?'pass':'fail'});
  }
  return {scope:'OFFLINE_DIAGNOSTIC_ONLY',acceptance:false,productionCalibrated:false,physicalProvenanceVerified:false,
    status:!measured.operationallyValid?'inconclusive':checks.some(c=>c.status==='fail')?'fail':checks.some(c=>c.status==='inconclusive')?'inconclusive':'pass',measured,checks};
}
