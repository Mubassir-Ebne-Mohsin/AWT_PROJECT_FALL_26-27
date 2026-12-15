import {qualificationCells,proposedQualificationRules} from './qualification-preparation-v5.mjs';
export const workloadCellsV13=Object.freeze(qualificationCells.map(c=>Object.freeze({...c,mode:c.kind==='control'?c.id.slice(8):c.kind==='power'?'power':'http'})));
export const workloadRulesV13=proposedQualificationRules;
export const workloadLimitsV13=Object.freeze({availableMiB:2048,cpus:4,readyMs:1500,cleanupMs:500,stdoutBytes:4194304,stderrBytes:4096,campaignMs:450000,setupMs:5000,parentReserveMs:500,heartbeatMs:250,heartbeatStaleMs:2000,snapshotMs:250,requestMs:1000,eventBytes:1048576,frameBytes:8192,maxRecords:22000,maxPendingHttp:32});
export const shaPatternV13=/^[a-f0-9]{64}$/;
export function parseWorkloadArgsV13(argv){
  const a={};for(const s of argv){const m=/^--([a-z-]+)=(.+)$/.exec(s);if(!m||m[1] in a)throw Error('WORKLOAD_ARGUMENT');a[m[1]]=m[2];}
  const keys=['private-workload','run-id','nonce','cell','variant','role','packet','receipt','attempt','case-attempt'];
  if(Object.keys(a).sort().join('|')!==keys.sort().join('|')||a['private-workload']!=='v13'||!/^[-a-z0-9]{1,96}$/.test(a['run-id'])||!/^[a-f0-9]{32}$/.test(a.nonce)||!['root','leaf','intermediate'].includes(a.role)||!['A','B','-'].includes(a.variant)||!workloadCellsV13.some(c=>c.id===a.cell))throw Error('WORKLOAD_ARGUMENT_BINDING');
  return Object.freeze(a);
}
export const workloadPolicyV13=Object.freeze({memoryBytes:268435456,activeProcessLimit:32,killOnClose:true,breakawayAllowed:false,jobHandleInheritable:false});
