/** Exact prospective native closure; data validation only, never authority to build or execute. */
export const PGCPU1_RPC_TOTAL_V1=16384;
export const PGCPU1_RPC_NORMAL_V1=8192;
export const PGCPU1_RPC_CLEANUP_V1=Object.freeze(['lock-cutoff','fence-normal','stop-postgres','descendant-page','terminate','accounting','job-evidence','fence','bootstrap-evidence','release','shutdown']);
const check=(v,c)=>{if(!v)throw Error('PGCPU1_NATIVE_DESCENDANT_CLOSURE_'+c);};
export const PGCPU1_NATIVE_DESCENDANT_SOURCES_V1=Object.freeze({
 'acquisition-host-source':'pgcpu1-acquisition-private-host-v8.cs',
 'acquisition-kernel-source':'pgcpu1-acquisition-kernel-v8.cs',
 'held-descendant-capture-source':'pgcpu1-held-descendant-capture-v2.cs'
});
export function verifyNativeDescendantClosureV1({inputs,config}){
 const roles=Object.keys(PGCPU1_NATIVE_DESCENDANT_SOURCES_V1);
 check(inputs&&config?.format==='pgcpu1-acquisition-host-config-v8'&&Array.isArray(config.nativeSources)&&config.nativeSources.length===roles.length,'FORMAT');
 check(config.rpcBudget?.total===PGCPU1_RPC_TOTAL_V1&&config.rpcBudget.normal===PGCPU1_RPC_NORMAL_V1&&Object.keys(config.rpcBudget).length===2,'RPC_BUDGET');
 for(const role of roles){
  const p=inputs[role],rows=config.nativeSources.filter(x=>x.role===role);
  check(p&&typeof p.path==='string'&&p.path.replaceAll('\\','/').endsWith('/'+PGCPU1_NATIVE_DESCENDANT_SOURCES_V1[role])&&/^[a-f0-9]{64}$/.test(p.sha256)&&Number.isSafeInteger(p.bytes)&&p.bytes>0,'SOURCE_PIN');
  check(rows.length===1&&Object.keys(rows[0]).length===2&&rows[0].sha256===p.sha256,'SOURCE_HASH_BINDING');
 }
 return Object.freeze({format:'pgcpu1-native-descendant-closure-v1',sourceRoles:roles,sourceConsistent:true,compileAuthorized:false,executionAuthorized:false});
}
export function nextDescendantRpcIdV1({serial,op}){
 check(Number.isSafeInteger(serial)&&serial>=0&&serial<PGCPU1_RPC_TOTAL_V1,'RPC_TOTAL');
 check(PGCPU1_RPC_CLEANUP_V1.includes(op)||serial<PGCPU1_RPC_NORMAL_V1,'RPC_CLEANUP_RESERVE');return serial+1;
}
