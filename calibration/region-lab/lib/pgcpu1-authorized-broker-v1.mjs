import {Win32JobBrokerClientV5} from './timing-r2-win32-broker-client-v5.mjs';
import {TIMING_R2_SHA} from './timing-r2-core.mjs';
import {assertPgCpu1CellPermit,pgCpu1CellInput,verifyPgCpu1CellSource} from './pgcpu1-execution-authority-v1.mjs';
/** Fresh private permission is checked first; legacy flags below are constructor
 * compatibility metadata only. No historical receipt is read or reused, and no
 * compilation API is exposed. The frozen V5 binary and wire behavior are reused. */
export function createPgCpu1AuthorizedBroker({executionPermit,now,timeOrigin,BrokerClass=Win32JobBrokerClientV5}){
 const a=assertPgCpu1CellPermit(executionPermit,{action:'broker-start',native:BrokerClass===Win32JobBrokerClientV5});
 if(!a.testOnly&&BrokerClass!==Win32JobBrokerClientV5)throw Error('PGCPU1_AUTH_BROKER_CLASS');
 const input=r=>pgCpu1CellInput(executionPermit,r),broker=input('broker-binary'),helper=input('helper-binary');
 const b=new BrokerClass({now,timeOrigin,mode:'power-status-v2',receipt:{proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true,stageBCompilationAndNativeAuthorized:true},brokerBinaryPath:broker.absolutePath,brokerSourcePath:input('broker-source').absolutePath,helperBinaryPath:helper.absolutePath,helperSourcePath:input('helper-source').absolutePath,expectedBrokerBinarySha256:broker.sha256,expectedHelperBinarySha256:helper.sha256});
 let started=false;
 for(const name of ['start','hello','launchContainedQuery','setCleanupCutoff','shutdown','terminateJob','verifyJob','destroyStdinForEof']){
  if(typeof b[name]!=='function')continue;const original=b[name].bind(b);
  b[name]=(...args)=>{if(['start','hello'].includes(name))verifyPgCpu1CellSource(executionPermit);const cleanup=['setCleanupCutoff','shutdown','terminateJob','verifyJob','destroyStdinForEof'].includes(name);assertPgCpu1CellPermit(executionPermit,{action:cleanup?'cleanup':'helper',native:BrokerClass===Win32JobBrokerClientV5});if(name==='start'){if(started)throw Error('PGCPU1_AUTH_BROKER_RESTART');started=true;}return original(...args);};
 }
 return b;
}
