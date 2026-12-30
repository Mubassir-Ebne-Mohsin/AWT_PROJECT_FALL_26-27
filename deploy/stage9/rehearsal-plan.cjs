const assert=require('node:assert/strict');const {REHEARSAL_CHECKS,acceptRehearsal,validateImages}=require('./contracts.cjs');
const ORDER=Object.freeze([
 ['start-and-tls',['https-trusted-ca','https-untrusted-ca-rejected','pg-tls-trusted','pg-tls-untrusted-rejected','pg-tls-hostname-rejected','proxy-csrf-and-forwarding']],
 ['migrate-populated',['least-privilege','populated-prior-schema-migration','populated-rollback-refused']],
 ['browser',['real-auth-region-v2-browser','designs-browser-smoke','zero-page-errors']],
 ['restart',['redis-revocation-survives-restart','api-worker-restart-recovery']],
 ['backup-restore',['backup-restored-and-compared','safe-clone-rollback-reapply']],
 ['operations',['operations-ready','operations-faults-rejected']],
]);
async function superviseRehearsal(images,adapters){validateImages(images);const result={checks:[],resourcesClean:false,cleanupComplete:false,hostCleanupPending:true,productionCalibrated:false,stage9Complete:false};let failure,currentPhase='initialization';
 try{for(const[phase,checks]of ORDER){currentPhase=phase;assert.equal(typeof adapters[phase],'function','Missing live adapter:'+phase);const proof=await adapters[phase]();for(const id of checks){assert.equal(proof[id],true,'Missing physical proof:'+id);result.checks.push({id,passed:true});}}}catch(error){failure=error;}
 finally{try{assert.equal(typeof adapters.cleanup,'function');const cleaned=await adapters.cleanup();assert.equal(cleaned.ownedContainers,0);assert.equal(cleaned.ownedVolumes,0);assert.equal(cleaned.ownedNetworks,0);assert.equal(cleaned.portsFree,true);assert.deepEqual(cleaned.errors,[]);result.resourcesClean=true;}catch(error){failure=failure??error;}}
 if(failure)return{...result,status:'FAILED_OR_INCOMPLETE',reason:'REHEARSAL_PHASE_FAILED:'+currentPhase,failureCode:typeof failure?.code==='string'?failure.code:(failure?.name??'Error')};return{...result,status:'WORKLOAD_PASSED_PENDING_HOST_PROOF'};
}
function finalizeRehearsal(workload,host){assert.equal(workload.status,'WORKLOAD_PASSED_PENDING_HOST_PROOF');assert.equal(workload.resourcesClean,true);assert.equal(workload.hostCleanupPending,true);require('./verify-build.cjs').verifyHost(host);const result={...workload,checks:[...workload.checks,{id:'owned-teardown',passed:true}],cleanupComplete:true,hostCleanupPending:false,status:'REHEARSAL_CHECKS_PASSED_REQUIRES_REVIEW'};acceptRehearsal(result);return result;}
module.exports={ORDER,superviseRehearsal,finalizeRehearsal};
