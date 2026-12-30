const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_PARENT_BROKER_${c}`);};
/** Frozen V5 adapter, same parent JS clock function only. timeOrigin is an
 * immutable API coordinate offset, never a current wall-clock observation.
 * Integer flooring can shorten the native budget by <1ms; never extends it. */
export function createPgCpu1ParentBrokerCutoff({broker,now,parentDomain,brokerParentDomain}){
  check(broker&&broker.now===now&&typeof now==='function'&&typeof parentDomain==='string'&&parentDomain.length>0&&parentDomain===brokerParentDomain&&Number.isFinite(broker.timeOrigin)&&typeof broker.setCleanupCutoff==='function','SAME_PARENT');
  let frozen=null,promise=null;
  return ({cutoffParentMs})=>{
    check(Number.isFinite(cutoffParentMs)&&cutoffParentMs>now()&&(frozen===null||frozen===cutoffParentMs),'CUTOFF');
    if(promise)return promise;frozen=cutoffParentMs;
    const nativeEpoch=Math.floor(broker.timeOrigin+frozen);check(nativeEpoch-broker.timeOrigin<=frozen&&nativeEpoch-broker.timeOrigin>now(),'ROUNDING');
    promise=Promise.resolve().then(()=>broker.setCleanupCutoff({cleanupDeadlineEpochMs:nativeEpoch})).then(ack=>{
      check(ack?.ok===true&&ack.expiredBeforeReceipt===false&&ack.cutoffBoundByParent===true&&Number.isSafeInteger(ack.brokerCutoffTicks)&&Number.isSafeInteger(ack.brokerNowTicks)&&ack.brokerNowTicks<ack.brokerCutoffTicks&&
        Number.isFinite(broker.lockedCleanupDeadlineParentMs)&&broker.lockedCleanupDeadlineParentMs<=frozen&&broker.lockedCleanupDeadlineParentMs>now(),'ACK');
      return Object.freeze({parentDomain,cutoffParentMs:frozen,nativeCutoffParentMs:broker.lockedCleanupDeadlineParentMs,ack:structuredClone(ack),physicalExecutionAuthorized:false});
    });return promise;
  };
}
