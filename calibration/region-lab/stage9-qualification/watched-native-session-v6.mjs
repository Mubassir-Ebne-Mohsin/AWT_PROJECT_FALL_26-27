/** Connect bounded native-protocol I/O to the existing held-Job watchdog using injected ports only. */
import {createInjectedNativeJobAdapter} from './native-job-wire-v6.mjs';
import {createInjectedHeldJobPort} from './held-job-port-v5.mjs';
import {runContainedWatchdog} from './contained-watchdog-v5.mjs';
export async function runInjectedNativeSession({transport,clock,context,profile,plan,channel,persist,signal}){
 const adapter=createInjectedNativeJobAdapter({transport,clock,context,profile});
 const port=createInjectedHeldJobPort({api:adapter.api,clock,context});
 const watchdog=await runContainedWatchdog({plan,clock,port,channel,persist,signal});
 const nativeWire=adapter.diagnostics();
 return{scope:'INJECTED_WATCHED_NATIVE_SESSION_V6_NOT_PHYSICAL',watchdog,nativeWire,sourceLifecycleClosed:watchdog.capacityMayBeReleased&&nativeWire.released&&nativeWire.closed&&!nativeWire.pending&&!nativeWire.unconfirmed.length&&!nativeWire.faults.length,acceptance:false,physicalProvenanceVerified:false,productionCalibrated:false};
}
