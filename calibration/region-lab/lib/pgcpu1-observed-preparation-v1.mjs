/** Preparation hooks are invoked before creating the disposable PostgreSQL
 * cluster; teardown remains delegated to its already-owned controller. */
export function createPgCpu1ObservedPreparation({cluster,runtimeHooks,parentBinding}){
 let begun=false;
 return {get identity(){return cluster.identity;},
  async prepare(options){if(begun)throw Error('PGCPU1_OBSERVED_PREPARATION_ONCE');begun=true;await runtimeHooks.intent('parent',{key:'parent'},options);await runtimeHooks.bind('parent',parentBinding,options);await runtimeHooks.intent('postgres',{key:'postgres'},options);const identity=await cluster.prepare(options);await runtimeHooks.bind('postgres',identity,options);return identity;},
  stop:options=>cluster.stop(options),snapshot:()=>cluster.snapshot?.()??null};
}
