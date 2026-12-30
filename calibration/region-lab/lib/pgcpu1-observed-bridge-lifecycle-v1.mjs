import {PgCpu1FixedCleanupLifecycle} from './pgcpu1-fixed-cleanup-lifecycle-v1.mjs';
export class PgCpu1ObservedBridgeLifecycle extends PgCpu1FixedCleanupLifecycle {
 #transport;#now;#attempted=false;#cutoff=null;#armFailure=false;
 constructor(config){super(config);this.#transport=config.transport;this.#now=config.now;}
 stop(){if(!this.#attempted){this.#attempted=true;try{const t=this.#now();this.#cutoff=this.snapshot().cleanupCutoffParentMs??t+5000;this.freezeCleanupDeadline(this.#cutoff);this.#transport.armCleanup(this.#cutoff);}catch{this.#armFailure=true;}}return super.stop();}
 snapshot(){return {...super.snapshot(),bridgeCutoffParentMs:this.#cutoff,bridgeArmFailure:this.#armFailure};}
}
