import {plan,context,identity,hash} from './base-fixture.mjs';import {encodeAcquisitionDto as enc,acquisitionHash as sha,inspectAcquisitionPlan} from '../../lib/pgcpu1-acquisition-plan-v1.mjs';import {createAcquisitionPipeForTest} from '../../lib/pgcpu1-acquisition-private-pipe-v1.mjs';import {createAcquisitionProcessDecoder} from '../../lib/pgcpu1-acquisition-process-decoder-v1.mjs';
export {enc,context,identity,hash};
export function fixture(options={}){const nonce='c'.repeat(32),p=plan(x=>{x.broker.nonce=nonce;for(const v of x.profiles)v.argumentsSha256=sha(Buffer.from('"'+v.path.replaceAll('/','\\')+'"'));});let t=0,id=0,pipe;const requests=[],timers=new Map(),root=identity(1,'initdb');
 const clock={now:()=>t,setTimer:(fn,ms)=>{const n=++id;timers.set(n,{fn,due:t+ms});return n;},clearTimer:n=>timers.delete(n),advance:ms=>{t+=ms;for(const[n,x]of [...timers])if(x.due<=t){timers.delete(n);x.fn();}},get pendingTimers(){return timers.size;}};
 const hello={broker:{...identity(99,'broker'),nonce},ownerPid:42,ownerBirth:'500',qpc:'1000',frequency:'1000',complete:false,nativePending:true};
 function deliver(op,data,id){const m={format:'pgcpu1-acquisition-rpc-v1',context,nonce,id,op,ok:true,data};options.changeReply?.(m);pipe.receive(enc(m));}
 const io={kind:'offline-test',pid:199,send(b){const m=JSON.parse(b);requests.push(m);if(options.drop&&options.drop===m.op||options.drop==='bootstrap'&&m.format==='pgcpu1-acquisition-bootstrap-v1')return;if(m.format==='pgcpu1-acquisition-bootstrap-v1'){deliver('hello',hello,0);return;}const payload=m.payload;let data;
  if(m.op==='clock')data={qpc:String(1000+t),frequency:'1000'};
  else if(m.op==='bind')data={planSha256:payload.planSha256,complete:false,nativePending:true};
  else if(m.op==='create')data={identity:root,parent:hello.broker,creationTimeJobList:true,suspended:true,restrictedInheritance:true,breakaway:false};
  else if(m.op==='identity')data=root;
  else if(m.op==='resume')data={previousSuspendCount:1,commitQpc:'1010'};
  else if(m.op==='poll')data={identity:root,heldHandleSignaled:true,exitCode:0,exitObservedQpc:'1999'};
  else if(m.op==='terminate')data={empty:true};
  else if(m.op==='accounting')data={containerId:root.containerId,totalProcesses:1,activeProcesses:0,totalTerminatedProcesses:0,limitEvidencePending:true};
  else if(m.op==='release'||m.op==='shutdown')data={handlesClosed:true};
  else throw Error('Unexpected fake op');deliver(m.op,data,m.id);
 },closeWrite(){pipe.processExited(0,null);pipe.streamsClosed(0,null);}};
 pipe=createAcquisitionPipeForTest({context,nonce,ownerPid:42,ownerBirth:'500',hostSha256:hash,hostFileId:'file-broker',clock,io});const decoder=createAcquisitionProcessDecoder(p);
 const profiles=inspectAcquisitionPlan(p).profiles.map(v=>{const image=v.path.replaceAll('/','\\'),commandLine='"'+image+'"',environmentBlock='\0\0';return {id:v.id,image,commandLine,commandSha256:sha(Buffer.from(commandLine)),environmentBlock,environmentSha256:sha(Buffer.from(environmentBlock,'utf16le')),directory:'C:\\owned',imageSha256:v.sha256,imageFileId:v.imageFileId,imageBytes:String(v.bytes),dependenciesSha256:v.dependenciesSha256};});
 return {p,pipe,clock,io,hello,decoder,requests,root,deliver,profiles,async ready(){await pipe.start({deadlineMs:50});await pipe.bindPlan({value:p,profiles,hardStopMs:1000,deadlineMs:50});},event(kind,sequence,overrides={}){return enc({format:'pgcpu1-acquisition-process-event-v1',context,planSha256:p.planSha256,schemaSha256:hash,sequence,kind,identity:root,parent:kind==='start'?hello.broker:null,qpc:kind==='start'?'1005':'1011',uncertaintyQpc:'0',osThreadId:101,imagePath:kind==='start'?'C:/tools/initdb.exe':null,...overrides});}};
}
