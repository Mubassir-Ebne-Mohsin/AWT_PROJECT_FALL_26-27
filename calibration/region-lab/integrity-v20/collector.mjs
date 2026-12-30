import http from 'node:http';import {spawn} from 'node:child_process';import {performance} from 'node:perf_hooks';
import {assertChildAuthorityV18,verifyPinnedFileV20} from './authority.mjs';
import {workloadLimitsV18} from '../stage9-qualification/workload-contract-v18.mjs';
/** One-ahead open-loop collector. All clocks/providers/emission are injectable; no host resource is opened here. */
export async function collectHttpV18({clock,driver,emit,requests=2000,rps=100,measurementMs=22000,deadlineMs=1000}){
  if(!Number.isInteger(requests)||requests<1||requests>2000||rps!==100||measurementMs!==22000||deadlineMs!==1000)throw Error('HTTP_COLLECTION_PLAN');
  const epoch=clock.now(),rows=new Array(requests),timers=new Set(),active=new Map();let completed=0,late=0,closed=false,resolveDone,nextRequest=0;
  const done=new Promise(r=>{resolveDone=r;}),now=()=>clock.now()-epoch;
  function at(t, fn) {
    const deadline = epoch + t;
    let nativeCancel, cancelled = false;
    const cancel = () => { cancelled = true; nativeCancel?.(); timers.delete(cancel); };
    const wake = () => {
      if (cancelled) return;
      if (clock.now() < deadline) {
        nativeCancel = clock.at(deadline, wake);
        return;
      }
      timers.delete(cancel);
      fn();
    };
    timers.add(cancel);
    nativeCancel = clock.at(deadline, wake);
    return cancel;
  }
  function terminal(i,row){if(rows[i]){late++;return;}rows[i]=row;active.delete(i);emit('root',row);if(++completed===requests)resolveDone();}
  function publish(i){if(i>=requests||closed)return;const scheduledMs=i*1000/rps;
    at(Math.max(scheduledMs,now()),()=>{
      if(closed)return;
      // At most the declared 2,000 roots can become due. Original deadlines decide admission.
      while(nextRequest < requests && now() >= nextRequest * 1000 / rps) {
      const i = nextRequest++;
      const scheduledMs = i * 1000 / rps;
      const sentMs=now(),base={id:'q'+i,scheduledMs,sentMs};
      if(sentMs>=scheduledMs+deadlineMs||active.size>=workloadLimitsV18.maxPendingHttp)terminal(i,{...base,sentMs:null,endMs:sentMs,status:null,bodyVerified:false,outcome:'unsent'});
      else{
        const request={cancel:null};active.set(i,request);const cancelDeadline=at(scheduledMs+deadlineMs,()=>{if(rows[i])return;request.cancel?.();terminal(i,{...base,endMs:now(),status:null,bodyVerified:false,outcome:'timeout'});});
        try{request.cancel=driver.request('q'+i,response=>{if(closed||rows[i]){late++;return;}cancelDeadline();timers.delete(cancelDeadline);const endMs=now(),timely=endMs<=scheduledMs+deadlineMs;terminal(i,{...base,endMs,status:response?.status??null,bodyVerified:timely&&response?.bodyVerified===true,outcome:timely&&response?.status===200&&response.bodyVerified===true?'success':timely?'error':'timeout'});});}catch{cancelDeadline();timers.delete(cancelDeadline);terminal(i,{...base,endMs:now(),status:null,bodyVerified:false,outcome:'error'});}
      }
      }
      if(nextRequest < requests)publish(nextRequest);
    });
  }
  const stop=at(measurementMs,()=>{for(let i=0;i<requests;i++)if(!rows[i]){active.get(i)?.cancel?.();terminal(i,{id:'q'+i,scheduledMs:i*10,sentMs:null,endMs:now(),status:null,bodyVerified:false,outcome:'unsent'});}});
  publish(0);await done;closed=true;for(const cancel of timers)cancel();timers.clear();stop();await driver.close();
  const proof=driver.accounting();if(proof.closed!==true||proof.requests!==0||proof.sockets!==0)throw Error('HTTP_CLOSURE_UNVERIFIED');
  return {requests,lateResponses:late,roots:rows,resources:proof};
}
export function createRealHttpDriverV18(authority,variant){
  assertChildAuthorityV18(authority);if(!['A','B'].includes(variant))throw Error('HTTP_VARIANT');
  let server=null,agent=null,port=null,closed=false;const requests=new Set(),sockets=new Set();let observedEvents=0;
  const track=s=>{if(sockets.has(s))return;sockets.add(s);s.once('close',()=>sockets.delete(s));};
  return {
    async prepare(){
      server=http.createServer((q,r)=>{const id=q.url?.slice(1);if(q.method!=='GET'||!/^q\d{1,4}$/.test(id??'')){r.writeHead(400);r.end();return;}r.end(JSON.stringify({id,nonce:authority.args.nonce}));});server.maxConnections=32;server.on('connection',track);server.requestTimeout=1000;server.headersTimeout=1000;
      await new Promise((resolve,reject)=>{server.once('error',reject);server.listen({host:'127.0.0.1',port:0,exclusive:true},resolve);});port=server.address().port;agent=new http.Agent({keepAlive:true,maxSockets:32,maxTotalSockets:32,maxFreeSockets:4});
    },
    request(id,done){
      if(closed||!port||requests.size>=32)throw Error('HTTP_DRIVER_CAPACITY');let finished=false;
      const finish=value=>{if(finished)return;finished=true;requests.delete(req);done(value);};
      const req=http.get({host:'127.0.0.1',port,path:'/'+id,agent},res=>{let bytes=0,parts=[];res.on('data',b=>{bytes+=b.length;if(bytes>1024){res.destroy();req.destroy();finish({status:null,bodyVerified:false});}else parts.push(b);});res.on('error',()=>finish({status:null,bodyVerified:false}));res.on('aborted',()=>finish({status:null,bodyVerified:false}));res.on('end',()=>{let valid=false;try{const v=JSON.parse(Buffer.concat(parts));valid=v.id===id&&v.nonce===authority.args.nonce;}catch{}finish({status:res.statusCode,bodyVerified:valid});});});
      requests.add(req);req.on('socket',track);req.on('error',()=>finish({status:null,bodyVerified:false}));req.on('close',()=>{if(!finished)finish({status:null,bodyVerified:false});});
      if(variant==='B')for(const name of ['socket','finish','response','close'])req.on(name,()=>{observedEvents++;performance.now();});return()=>req.destroy();
    },
    async close(){closed=true;for(const req of requests)req.destroy();agent?.destroy();for(const socket of sockets)socket.destroy();if(server)await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
      const cutoff=performance.now()+1000;while((requests.size||sockets.size)&&performance.now()<cutoff)await new Promise(r=>setTimeout(r,5));if(requests.size||sockets.size)throw Error('HTTP_RESOURCES_REMAIN');},
    accounting:()=>({closed,requests:requests.size,sockets:sockets.size,observerEvents:observedEvents,variant})
  };
}
export async function collectPowerV18({clock,query,emit,samples=30}){
  if(samples!==30)throw Error('POWER_COLLECTION_PLAN');const epoch=clock.now(),rows=[];
  for(let index=0;index<samples;index++){const startMs=clock.now()-epoch,result=await query(),endMs=clock.now()-epoch;const row={index,startMs,endMs,ac:result.ac===true,exitCode:result.exitCode,helperClosed:result.helperClosed===true};rows.push(row);emit('power',row);if(!row.ac||row.exitCode!==0||!row.helperClosed||endMs-startMs>1200)throw Error('POWER_SAMPLE_INVALID');}
  return {samples:rows};
}
export function queryRealPowerV18(authority){
  assertChildAuthorityV18(authority);verifyPinnedFileV20(authority.power);
  return new Promise((resolve,reject)=>{let child,out='',err='',exited=null,stdoutEnd=false,stderrEnd=false,timedOut=false,joinTimer;
    const timeout=setTimeout(()=>{timedOut=true;try{child?.kill('SIGKILL');}catch{}joinTimer=setTimeout(()=>reject(Error('POWER_CHILD_UNJOINED')),500);},1200);
    try{child=spawn(authority.power.path,[],{shell:false,windowsHide:true,detached:false,stdio:['ignore','pipe','pipe'],env:{...authority.profile.environment}});
      child.stdout.on('data',b=>{if(out.length+b.length>64){timedOut=true;child.kill('SIGKILL');}else out+=b.toString('utf8');});child.stderr.on('data',b=>{if(err.length+b.length>256){timedOut=true;child.kill('SIGKILL');}else err+=b.toString('utf8');});child.stdout.on('end',()=>{stdoutEnd=true;});child.stderr.on('end',()=>{stderrEnd=true;});child.on('exit',(code,signal)=>{exited={code,signal};});
      for(const x of [child,child.stdout,child.stderr])x.on('error',()=>{timedOut=true;try{child.kill('SIGKILL');}catch{}});
      child.on('close',()=>{clearTimeout(timeout);clearTimeout(joinTimer);const helperClosed=stdoutEnd&&stderrEnd&&exited!==null;if(timedOut||!helperClosed)reject(Error('POWER_HELPER_INVALID'));else resolve({ac:out==='Online\n'&&err===''&&exited.signal===null,exitCode:exited.code,helperClosed});});
    }catch(e){clearTimeout(timeout);reject(e);}
  });
}
