import {createHash} from 'node:crypto';
const check=(ok,code)=>{if(!ok)throw Error(code);};
export function canonical(v){return Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;}
export const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
export function metricsFromRaw(raw,measurementMs){const s=raw?.summary;check(s&&s.latency,'RAW_SUMMARY');return{offered:s.offeredRequests,successes:s.successfulRequests,failures:s.failedRequests,unresolved:s.unresolvedRequests,throughputRps:s.successfulRequests/(measurementMs/1000),errorRate:s.errorRateRatio,p50Ms:s.latency.p50Ms,p95Ms:s.latency.p95Ms};}
export function sameComparison(a,b){return a.status===b.status&&hash(a.reasons)===hash(b.reasons)&&(a.p95RelativeError===b.p95RelativeError||Math.abs(a.p95RelativeError-b.p95RelativeError)<1e-12);}
export function makeRecord(context,prediction){
 const {plan,fit,candidate,seed,scenario,measured,captureHash,provenance}=context;
 check(prediction.planHash===plan.planHash&&prediction.fitHash===fit.fitHash&&prediction.candidate===candidate&&prediction.seed===seed,'PREDICTION_IDENTITY');
 check(prediction.scenarioHash===hash(scenario)&&prediction.sourceVerified===true&&prediction.scope==='OFFLINE_PREDICTION_ONLY','PREDICTION_PROVENANCE');
 check(/^[a-f0-9]{64}$/.test(prediction.inputHash)&&prediction.inputHash===context.expectedInputHash&&hash(prediction.binding)===hash(context.bindingIdentity),'INPUT_OR_BINDING_PROVENANCE');
 check(hash(prediction.metrics)===hash(metricsFromRaw(prediction.raw,plan.measurementMs)),'RAW_METRIC_MISMATCH');
 check(prediction.metrics.offered===prediction.metrics.successes+prediction.metrics.failures+prediction.metrics.unresolved,'PREDICTION_CONSERVATION');
 const body={format:'RL_SV_FULL_PREDICTION_RECORD_1',origin:'OFFLINE_RECONSTRUCTION_NOT_ORIGINAL_CAPTURE',cellId:plan.cellId,candidate,seed,planHash:plan.planHash,fitHash:fit.fitHash,captureHash,measurementMs:plan.measurementMs,scenario,scenarioHash:hash(scenario),inputHash:prediction.inputHash,binding:prediction.binding,measured,prediction,provenance,acceptance:false,physicalExecuted:false,productionCalibrated:false};
 return{...body,recordHash:hash(body)};
}
export function validateRecord(record,context){const {recordHash,...body}=record;check(recordHash===hash(body),'RECORD_HASH');const fresh=makeRecord(context,record.prediction);check(hash(fresh)===hash(record),'RECORD_CONTEXT_MISMATCH');return true;}
export function errorRecord(context,error){const code=typeof error?.code==='string'&&/^[A-Z0-9_:-]{1,120}$/.test(error.code)?error.code:'OFFLINE_PREDICTION_FAILED';return{format:'RL_SV_PREDICTION_ERROR_1',cellId:context.plan.cellId,candidate:context.candidate,seed:context.seed,planHash:context.plan.planHash,fitHash:context.fit.fitHash,status:'ERROR',errorCode:code,provenance:context.provenance,acceptance:false,physicalExecuted:false,productionCalibrated:false};}
export function retainOutcome(context,call,compare,expected){let prediction=null;try{prediction=call();const record=makeRecord(context,prediction);validateRecord(record,context);const comparison=compare(context.measured,prediction.metrics);return{status:'SUCCESS',record,comparison,historicalComparisonMatches:sameComparison(comparison,expected)};}catch(error){const body={...errorRecord(context,error),unverifiedPrediction:prediction};return{status:'ERROR',record:{...body,recordHash:hash(body)},historicalComparisonMatches:false};}}
