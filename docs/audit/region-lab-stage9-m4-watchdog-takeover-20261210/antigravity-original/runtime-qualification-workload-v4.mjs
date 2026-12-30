/** V4 runtime-qualification fixture workload (child side). Behavior is declarative and host-injected; every blocking or sleeping action is bounded. Not a CLI. */
export const workloadModes=Object.freeze(['healthy','stall','crash-descendant','hang-before-hello','leak-after-done','orphan-chain','power-probe','http-timer']);
export const workloadBounds=Object.freeze({maxBlockMs:60000,maxLifetimeMs:90000,descendantSleepSeconds:120,maxEvidenceBytes:1048576});
export function parseWorkloadArgs(argv){
  const out={};for(const a of argv){const m=/^--([a-z-]+)=(.+)$/.exec(a);if(!m)throw Error('INVALID_WORKLOAD_ARGUMENT');out[m[1]]=m[2];}
  const allowed=['watchdog-run-id','watchdog-nonce','qual-mode','evidence-dir'];if(Object.keys(out).some(k=>!allowed.includes(k)))throw Error('UNKNOWN_WORKLOAD_ARGUMENT');
  if(!/^[a-z][a-z0-9-]{0,95}$/.test(out['watchdog-run-id']??'')||!/^[a-f0-9]{32,64}$/.test(out['watchdog-nonce']??'')||!workloadModes.includes(out['qual-mode']))throw Error('INVALID_WORKLOAD_ARGUMENT');
  return Object.freeze({runId:out['watchdog-run-id'],nonce:out['watchdog-nonce'],mode:out['qual-mode'],evidenceDir:out['evidence-dir']??null});
}
export function runWorkload({mode,endpoint,host,digest}){
  if(!workloadModes.includes(mode))throw Error('UNKNOWN_QUALIFICATION_MODE');
  const finish=(clean=true)=>{endpoint.done({digest:digest(),claimsCleanup:clean});};
  host.after(workloadBounds.maxLifetimeMs,()=>host.exit(3));
  if(mode==='hang-before-hello')return;
  endpoint.start(()=>host.exit(0));endpoint.phase('acquiring');endpoint.phase('acquired');
  switch(mode){
   case 'healthy':host.after(500,()=>finish());break;
   case 'stall':host.spawnDescendant({marked:false});host.after(1000,()=>host.block(workloadBounds.maxBlockMs));break;
   case 'crash-descendant':host.spawnDescendant({marked:false});host.after(800,()=>host.exit(1));break;
   case 'leak-after-done':host.spawnDescendant({marked:false});host.after(500,()=>finish());break;
   case 'orphan-chain':host.spawnDescendant({marked:true,chain:true});host.after(1500,()=>finish());break;
   case 'power-probe':host.measurePower(30).then(()=>finish(),()=>endpoint.fatal());break;
   case 'http-timer':host.measureHttp(2000,100).then(()=>finish(),()=>endpoint.fatal());break;
  }
}
