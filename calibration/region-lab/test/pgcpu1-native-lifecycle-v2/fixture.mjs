import {fixture as base,graph,limitData,enc,sha,metadata} from './base-fixture.mjs';
import {inspectAcquisitionPlan} from '../../lib/pgcpu1-acquisition-plan-v1.mjs';
import {createAcquisitionPipeForTestV2} from '../../lib/pgcpu1-acquisition-private-pipe-v2.mjs';
import {createCoverageProviderLifecycleV2} from '../../lib/pgcpu1-coverage-provider-lifecycle-v2.mjs';
export {enc,sha};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;},u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;},utf=s=>Buffer.from(s+'\0','utf16le');
export function fixture(options={}){
 const f=base(),p=inspectAcquisitionPlan(f.base),initial=graph(f),limits=limitData(f,initial);limits.bootstrap.identity=p.broker;
 let now=0,timerId=0,pipe,lifecycle;const timers=new Map(),requests=[],slots=new Map(),histories=[],jobs=[];
 for(const j of limits.jobs){const h={format:'pgcpu1-job-limit-history-v2',policySha256:f.policy.policySha256,containerId:j.containerId,setCalls:[{qpc:'0',flags:8200,activeProcessLimit:j.activeProcessLimit}],before:{qpc:'0',flags:8200,activeProcessLimit:j.activeProcessLimit},after:{qpc:j.accountingQpc,flags:8200,activeProcessLimit:j.activeProcessLimit}};const b=enc(h);histories.push(b);j.limitHistorySha256=sha(b);jobs.push({format:'pgcpu1-job-evidence-native-v2',policySha256:f.policy.policySha256,containerId:j.containerId,history:h,accounting:{containerId:j.containerId,totalProcesses:j.totalProcesses,activeProcesses:j.activeProcesses,totalTerminatedProcesses:j.totalTerminatedProcesses},beforeCreationQpc:j.beforeCreationQpc,accountingQpc:j.accountingQpc,limitEvidencePending:true,complete:false,nativePending:true});}
 const clock={now:()=>now,setTimer:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,at:now+ms});return id;},clearTimer:id=>timers.delete(id),advance(ms){now+=ms;for(const [id,t]of [...timers])if(t.at<=now){timers.delete(id);t.fn();}},get pendingTimers(){return timers.size;}};
 function deliver(op,data,id){const reply={format:'pgcpu1-acquisition-rpc-v1',context:p.context,nonce:p.broker.nonce,id,op,ok:true,data};options.changeReply?.(reply);pipe.receive(enc(reply));}
 const io={kind:'offline-test',pid:p.broker.pid,send(b){const m=JSON.parse(b);requests.push(m);if(options.throwOp&&options.throwOp===m.op)throw Error('injected '+m.op);if(options.drop===m.op&&m.op)return;
  if(m.format==='pgcpu1-acquisition-bootstrap-v1'){deliver('hello',{broker:p.broker,ownerPid:42,ownerBirth:'500',qpc:'0',frequency:'1000',complete:false,nativePending:true},0);return;}
  const v=m.payload;let data;
  if(m.op==='clock')data={qpc:String(now),frequency:'1000'};
  else if(m.op==='bind')data={planSha256:p.planSha256,complete:false,nativePending:true};
  else if(m.op==='create'){const identity=v.profile==='initdb'?f.i:f.lb;slots.set(v.launchKey,identity);data={identity,parent:p.broker,creationTimeJobList:true,suspended:true,restrictedInheritance:true,breakaway:false};}
  else if(m.op==='identity')data=slots.get(v.launchKey);
  else if(m.op==='resume')data={previousSuspendCount:1,commitQpc:slots.get(v.launchKey).pid===f.i.pid?'50':'140'};
  else if(m.op==='poll')data={identity:slots.get(v.launchKey),heldHandleSignaled:true,exitCode:0,exitObservedQpc:'999'};
  else if(m.op==='terminate')data={empty:true};
  else if(m.op==='job-evidence')data=jobs.find(x=>x.containerId===slots.get(v.launchKey)?.containerId);
  else if(m.op==='fence')data={commandsFencedQpc:'940'};
  else if(m.op==='bootstrap-evidence')data={job:jobs.at(-1),commandsFencedQpc:'940',outerInspectionComplete:true,unknownOuterJobs:0};
  else if(m.op==='release'||m.op==='shutdown')data={handlesClosed:true};
  else throw Error('Unexpected fake op '+m.op);deliver(m.op,data,m.id);
 },closeWrite(){pipe.processExited(0,null);pipe.streamsClosed(0,null);}};
 pipe=createAcquisitionPipeForTestV2({context:p.context,nonce:p.broker.nonce,ownerPid:42,ownerBirth:'500',hostSha256:p.broker.imageSha256,hostFileId:p.broker.imageFileId,clock,io});
 const profiles=p.profiles.map(x=>{const image=x.path.replaceAll('/','\\'),environmentBlock='\0\0';return {id:x.id,image,commandLine:'"'+image+'"',commandSha256:x.argumentsSha256,environmentBlock,environmentSha256:sha(Buffer.from(environmentBlock,'utf16le')),directory:'C:\\owned',imageSha256:x.sha256,imageFileId:x.imageFileId,imageBytes:String(x.bytes),dependenciesSha256:x.dependenciesSha256};});
 const packets=[];
 function event(kind,id,parent,qpc,imagePath,commandLine){const entry=f.catalog.entries.find(x=>x.kind===kind),raw={pid:u32(id.pid),creationFileTime:u64(id.creationFileTime),...(kind==='start'?{parentPid:u32(parent.pid),parentCreationFileTime:u64(parent.creationFileTime),commandLine:utf(commandLine)}:{}),...(kind!=='exit'?{imagePath:utf(imagePath)}:{})};packets.push(enc({format:'pgcpu1-tdh-frame-v2',policySha256:f.policy.policySha256,sequence:packets.length+1,header:{provider:entry.provider,eventId:entry.eventId,version:entry.version,opcode:entry.opcode,pointerBytes:8,clockType:'QPC',qpc,uncertaintyQpc:'0',osThreadId:777},metadataHex:[metadata.toString('hex')],propertiesHex:Object.fromEntries(entry.properties.map(x=>[x.name,[raw[x.field].toString('hex')]]))}));}
 for(const r of f.graphData.rootLifetimes){const profile=r.launchKey==='initdb-1'?'initdb':'pgctl-start',cfg=profiles.find(x=>x.id===profile);event('start',r.identity,p.broker,r.birthQpc,cfg.image,cfg.commandLine);event('exit',r.identity,null,r.exitQpc);}
 for(const x of f.graphData.events)event(x.kind,x.identity,x.parent,x.qpc,x.imagePath,x.commandLine);
 return {f,p,pipe,profiles,clock,requests,jobs,limits,histories,packets,deliver,get lifecycle(){return lifecycle;},async ready(){await pipe.start({deadlineMs:1000});await pipe.bindPlan({value:f.base,policy:f.policy,profiles,hardStopMs:1000,deadlineMs:1000});lifecycle=createCoverageProviderLifecycleV2({pipe,plan:f.base,policy:f.policy,journal:f.journal,catalogBytes:f.catalogBytes,catalogSha256:sha(f.catalogBytes),clock});},async launch(){for(const [launchKey,profile,id]of [['initdb-1','initdb',f.i],['pgctl-1','pgctl-start',f.lb]]){const l=lifecycle.beginCreate({launchKey,profile,planSha256:p.planSha256});await l.created({deadlineMs:1000});await l.resume({identity:id,deadlineMs:1000});}},feed(){for(const b of packets)lifecycle.feedTdhFrame(b);},sealInput(){f.graphData.traceSha256=sha(Buffer.concat(packets));limits.traceSha256=f.graphData.traceSha256;const graphBytes=enc(f.graphData),limitBytes=enc(limits);return {graphBytes,graphSha256:sha(graphBytes),limitBytes,limitSha256:sha(limitBytes),histories};}};
}
