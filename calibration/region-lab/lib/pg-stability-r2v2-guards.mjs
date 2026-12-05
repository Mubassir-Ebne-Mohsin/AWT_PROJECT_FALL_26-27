import {ensure,loadPacket,finite} from './pg-stability-core.mjs';
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),empty=v=>Array.isArray(v)&&v.length===0;
/** Same preflight decision for live collection and saved evidence; never repairs a proof. */
export function assertPgR2Preflight(p,{physical=false,packet=loadPacket()}={}){
 ensure(obj(p)&&p.valid===true&&p.acPower===true&&p.cleanupComplete===true,'R2_PREFLIGHT_INVALID');
 ensure(finite(p.availableMiB)&&p.availableMiB>=packet.validity.minFreeMemoryMiB&&Number.isSafeInteger(p.logicalCpus)&&p.logicalCpus>=packet.validity.minLogicalCpus,'R2_PREFLIGHT_RESOURCES');
 if(physical||p.hostBroker!==undefined){
  const b=p.hostBroker,s=b?.shutdown;
  ensure(obj(b)&&b.cleanupComplete===true&&finite(b.cutoffEpoch)&&b.unverifiedQueries===0&&b.unresolvedContainers===0&&empty(b.faults),'R2_PREFLIGHT_BROKER');
  ensure(obj(s)&&s.exited===true&&s.exitCode===0&&s.cleanupComplete===true&&s.inBudgetVerified===true&&empty(s.unresolvedJobIds),'R2_PREFLIGHT_SHUTDOWN');
 }
 return true;
}
