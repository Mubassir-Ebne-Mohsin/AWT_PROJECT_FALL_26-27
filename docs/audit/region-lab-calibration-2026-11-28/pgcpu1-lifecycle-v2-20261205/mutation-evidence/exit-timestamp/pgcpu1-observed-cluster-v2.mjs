import fsDefault from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
import {assertPgCpu1CellPermit,pgCpu1CellWorkspace,pgCpu1CellInput} from './pgcpu1-execution-authority-v1.mjs';
const nativeExec=promisify(execFile),check=(v,c)=>{if(!v)throw new Error(`PGCPU1_CLUSTER_${c}`);};
const PGCPU1_DATABASE=Object.freeze({host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1'});
/** Direct bindings to initdb/pg_ctl/createdb, kept behind the closed physical
 * gate. Preparation is explicitly bounded and separate from timed exposure.
 * No directories, user databases or volumes are deleted by this controller. */
export function createPgCpu1ObservedClusterV2({executionPermit,mode,workspace,runtimeRoot,runId,launchToken,generation,scopeToken,now,portFree,fs=fsDefault,execute=nativeExec,bin='C:/Program Files/PostgreSQL/17/bin',binaryPins={},env={},commandObserver,setTimer=setTimeout,clearTimer=clearTimeout}){
  check(mode==='source-engineering'&&/^pgcpu1-[a-z0-9-]{1,60}$/.test(runId)&&/^[a-z0-9-]{16,80}$/.test(launchToken)&&typeof now==='function'&&typeof portFree==='function'&&Object.keys(env).every(k=>['TEMP','TMP','SystemRoot'].includes(k)),'CONFIG');
  const scope=pgCpu1CellWorkspace(executionPermit);check(path.resolve(workspace)===path.resolve(scope.workspace)&&path.resolve(runtimeRoot)===scope.runtimeRoot,'WORKSPACE');check(executionPermit.testOnly||(execute===nativeExec&&fs===fsDefault),'NATIVE_INJECTION');if(!executionPermit.testOnly)for(const n of ['initdb','postgres','pg_ctl','createdb']){const f=pgCpu1CellInput(executionPermit,'pg-'+n);check(f.absolutePath===path.resolve(bin,n+'.exe')&&f.sha256===binaryPins[n+'.exe'],'TOOL_PIN');}
  check(executionPermit&&runId===executionPermit.context.runId&&generation===executionPermit.context.generation&&scopeToken===executionPermit.context.scopeToken&&launchToken===executionPermit.launchToken,'AUTHORITY_IDENTITY');
  check(commandObserver&&typeof commandObserver.event==='function','COMMAND_OBSERVER');const observationTasks=[],observationFaults=[];let commandSequence=0;const notify=event=>{let result;try{result=commandObserver.event(structuredClone(event));}catch(e){observationFaults.push(e.message);return;}const task=Promise.resolve(result).then(value=>{if(value?.complete===false){observationFaults.push('COMMAND_CAPTURE_INCOMPLETE');return {ok:false};}return {ok:true};},e=>{observationFaults.push(e.message);return {ok:false};});observationTasks.push(task);return task;};
  const root=path.resolve(runtimeRoot),dir=path.resolve(root,runId),data=path.join(dir,'data'),marker=path.join(dir,'ownership.json'),emergencyControl=path.join(dir,'emergency-pg_ctl.exe');
  let last=0,preparing=null,active=null,closing=false,stopPromise=null,cutoff=null,started=false,startIssued=false,owner=null,ownerSha=null,pid=null,startupAdopted=false,emergencyUsed=false,startCommandSucceeded=false;
  const time=()=>{const t=now();check(Number.isFinite(t)&&t>=last&&t>=0&&t<=1e9,'CLOCK');last=t;return t;};
  const inside=(child,parent)=>child.toLowerCase().startsWith(parent.toLowerCase()+path.sep);
  const observeBounded=async(event,cleanup)=>{const target=Math.min(event.deadlineParentMs,time()+(cleanup?50:5000));let timer,done=false,rearms=0;const source=notify(event);const result=await new Promise(resolve=>{const finish=value=>{if(done)return;done=true;try{clearTimer(timer);}catch{value={ok:false};}resolve(value);};const expire=()=>{const left=target-time();if(left>0&&++rearms<=32){timer=setTimer(expire,left);return;}observationFaults.push('COMMAND_OBSERVATION_TIMEOUT');finish({ok:false});};try{timer=setTimer(expire,Math.max(0,target-time()));Promise.resolve(source).then(finish,()=>finish({ok:false}));}catch{finish({ok:false});}});if(!cleanup)check(result?.ok===true,'COMMAND_OBSERVATION');return result;};
  const command=(name,args,budget,deadline,cleanup=false)=>{
    assertPgCpu1CellPermit(executionPermit,{action:cleanup?'cleanup':'sql',native:execute===nativeExec});if(!cleanup)check(!closing,'START_FENCED');check(deadline-time()>0,'DEADLINE');const key='pg-command-'+(++commandSequence);
    const p=Promise.resolve().then(async()=>{check(cleanup||!closing,'START_FENCED');check(time()<deadline,'DEADLINE');let executable=path.join(bin,name);if(cleanup&&name==='pg_ctl.exe'&&(!fs.existsSync(executable)||pgCpu1Hash(fs.readFileSync(executable))!==binaryPins[name])){check(fs.existsSync(emergencyControl)&&inside(fs.realpathSync(emergencyControl),fs.realpathSync(dir))&&pgCpu1Hash(fs.readFileSync(emergencyControl))===binaryPins[name],'EMERGENCY_CONTROL_PIN');executable=emergencyControl;emergencyUsed=true;}check(binaryPins[name]&&pgCpu1Hash(fs.readFileSync(executable))===binaryPins[name],'BINARY_PIN');const common={key,executable,cleanup,emergency:executable===emergencyControl,deadlineParentMs:deadline,scopeToken};
      await observeBounded({...common,kind:'intent',args:[...args],observedParentMs:time()},cleanup);check(cleanup||!closing,'START_FENCED');const remaining=deadline-time();check(remaining>0,'DEADLINE');
      const operation=execute(executable,args,{windowsHide:true,cwd:bin,env:{...env},timeout:Math.ceil(Math.min(remaining,budget)),maxBuffer:1024*1024});const pid=operation?.child?.pid??null;
      // Attach both settlement handlers immediately: observation latency must not shift raw exit time or leave a rejected child unhandled.
      const settled=Promise.resolve(operation).then(result=>{const observedParentMs=time()+1;notify({...common,kind:'exit',pid,exitCode:0,observedParentMs});return {result};},error=>{const observedParentMs=time();notify({...common,kind:'exit',pid,exitCode:Number.isInteger(error?.code)?error.code:null,observedParentMs});return {error};}).catch(error=>({error}));
      // Queue started synchronously before the settlement microtask can queue exit.
      const started=observeBounded({...common,kind:'started',pid,observedParentMs:time()},cleanup);let observationError;try{await started;}catch(e){observationError=e;}const outcome=await settled;if(observationError)throw observationError;if(outcome.error)throw outcome.error;return outcome.result;
    });if(!cleanup){active=p;p.finally(()=>{if(active===p)active=null;}).catch(()=>{});}return p;
  };
  const identity=()=>({kind:'managed-postgres',runId,launchToken,generation,scopeToken,dataDir:data,postmasterPid:pid,ownerSha256:ownerSha,database:{...PGCPU1_DATABASE}});
  return {
    get identity(){check(started&&pid!==null,'NOT_PREPARED');return identity();},
    prepare({deadlineParentMs}){
      assertPgCpu1CellPermit(executionPermit,{action:'prepare',native:execute===nativeExec});
      check(['initdb.exe','postgres.exe','pg_ctl.exe','createdb.exe'].every(n=>typeof binaryPins[n]==='string'&&/^[a-f0-9]{64}$/.test(binaryPins[n])),'BINARY_INVENTORY');check(preparing===null&&!closing&&Number.isFinite(deadlineParentMs)&&deadlineParentMs>time()&&deadlineParentMs-time()<=60000,'PREPARE_STATE');
      preparing=(async()=>{
        check(inside(root,path.resolve(workspace))&&inside(dir,root)&&!fs.existsSync(dir),'DIRECTORY');
        fs.mkdirSync(root,{recursive:true});check(inside(fs.realpathSync(root),fs.realpathSync(workspace)),'RUNTIME_LINK');
        check(await portFree(PGCPU1_DATABASE),'PORT_OCCUPIED');check(!closing&&time()<deadlineParentMs,'START_FENCED');fs.mkdirSync(dir);
        owner={kind:'stressforge-pgcpu1-disposable',runId,launchToken,dataDir:data,database:{...PGCPU1_DATABASE}};const bytes=JSON.stringify(owner);ownerSha=pgCpu1Hash(bytes);fs.writeFileSync(marker,bytes,{flag:'wx'});const control=fs.readFileSync(path.join(bin,'pg_ctl.exe'));check(pgCpu1Hash(control)===binaryPins['pg_ctl.exe'],'BINARY_PIN');fs.writeFileSync(emergencyControl,control,{flag:'wx'});check(pgCpu1Hash(fs.readFileSync(emergencyControl))===binaryPins['pg_ctl.exe'],'EMERGENCY_CONTROL_PIN');
        await command('initdb.exe',['-D',data,'-U','sf_pgcpu1','--auth-host=trust','--auth-local=trust','-E','UTF8','--no-locale'],30000,deadlineParentMs);
        check(!closing,'START_FENCED');check(pgCpu1Hash(fs.readFileSync(path.join(bin,'postgres.exe')))===binaryPins['postgres.exe'],'BINARY_PIN');startIssued=true;
        await command('pg_ctl.exe',['-D',data,'-o','-h 127.0.0.1 -p 55470 -c shared_buffers=16MB -c max_connections=16','-l',path.join(dir,'server.log'),'-w','-t','8','start'],10000,deadlineParentMs);startCommandSucceeded=true;started=true;
        check(inside(fs.realpathSync(data),fs.realpathSync(dir)),'DATA_LINK');const text=fs.readFileSync(path.join(data,'postmaster.pid'),'utf8').split(/\r?\n/)[0];check(/^[1-9][0-9]*$/.test(text)&&Number.isSafeInteger(Number(text)),'POSTMASTER_PID');pid=Number(text);
        await command('createdb.exe',['-h','127.0.0.1','-p','55470','-U','sf_pgcpu1','--maintenance-db=postgres','sf_pgcpu1'],5000,deadlineParentMs);check(!closing,'START_FENCED');return identity();
      })();return preparing;
    },
    async joinCommandObservations(){const results=await Promise.all(observationTasks);return {complete:observationFaults.length===0&&results.every(x=>x.ok),faults:[...observationFaults]};},
    stop({cutoffParentMs}){
      assertPgCpu1CellPermit(executionPermit,{action:'cleanup',native:execute===nativeExec});
      check(Number.isFinite(cutoffParentMs)&&cutoffParentMs>time()&&(cutoff===null||cutoff===cutoffParentMs),'CUTOFF');if(stopPromise)return stopPromise;cutoff=cutoffParentMs;closing=true;
      stopPromise=(async()=>{
        if(active)await active.catch(()=>{});check(time()<cutoff,'DEADLINE');check(owner&&fs.existsSync(marker)&&inside(fs.realpathSync(marker),fs.realpathSync(dir))&&pgCpu1Hash(fs.readFileSync(marker))===ownerSha,'OWNERSHIP');
        check(inside(fs.realpathSync(dir),fs.realpathSync(root))&&inside(fs.realpathSync(data),fs.realpathSync(dir)),'DATA_LINK');
        if(startIssued&&pid===null&&fs.existsSync(path.join(data,'postmaster.pid'))){
          const lines=fs.readFileSync(path.join(data,'postmaster.pid'),'utf8').split(/\r?\n/);check(/^[1-9][0-9]*$/.test(lines[0])&&Number.isSafeInteger(Number(lines[0]))&&path.resolve(lines[1]??'')===path.resolve(data)&&/^[1-9][0-9]*$/.test(lines[2]??''),'UNCONFIRMED_PID_FILES');
          const opts=fs.readFileSync(path.join(data,'postmaster.opts'),'utf8').match(/"[^"]*"|[^\s]+/g)?.map(s=>s.startsWith('"')?s.slice(1,-1):s);check(opts&&path.resolve(opts[0])===path.resolve(bin,'postgres.exe')&&opts.includes('-D')&&path.resolve(opts[opts.indexOf('-D')+1])===path.resolve(data)&&opts[opts.indexOf('-h')+1]==='127.0.0.1'&&opts[opts.indexOf('-p')+1]==='55470','UNCONFIRMED_OWNERSHIP');
          check(pgCpu1Hash(fs.readFileSync(path.join(bin,'postgres.exe')))===binaryPins['postgres.exe'],'BINARY_PIN');const status=await command('pg_ctl.exe',['-D',data,'status'],1000,cutoff,true);const match=String(status.stdout).match(/\(PID:\s*(\d+)\)/);check(match&&Number(match[1])===Number(lines[0]),'UNCONFIRMED_STATUS');pid=Number(lines[0]);started=true;startupAdopted=true;
        }
        if(fs.existsSync(path.join(data,'postmaster.pid'))){const current=fs.readFileSync(path.join(data,'postmaster.pid'),'utf8').split(/\r?\n/)[0];check(pid!==null&&/^[1-9][0-9]*$/.test(current)&&Number(current)===pid,'POSTMASTER_IDENTITY');try{await command('pg_ctl.exe',['-D',data,'-m','fast','-w','-t','2','stop'],2500,cutoff,true);}catch{await command('pg_ctl.exe',['-D',data,'-m','immediate','-w','-t','1','stop'],2000,cutoff,true);}}
        check(!startIssued||started,'START_UNRESOLVED');check(started&&pid!==null,'START_UNCONFIRMED');check(!fs.existsSync(path.join(data,'postmaster.pid')),'PID_FILE_REMAINS');check(await portFree(PGCPU1_DATABASE),'LISTENER_REMAINS');check(time()<cutoff,'DEADLINE');
        return {kind:'pg-control-stop',scopeToken,runId,launchToken,dataDir:data,postmasterPid:pid,ownerSha256:ownerSha,ownerMarkerVerified:true,startupConfirmed:true,startupConfirmedVia:startupAdopted?'pg_ctl-status-and-owned-files':'start-command',startCommandSucceeded,emergencyControlUsed:emergencyUsed,stopped:true,pidFileAbsent:true,listenerAbsent:true,cutoffParentMs:cutoff};
      })();return stopPromise;
    },
    snapshot:()=>({runId,dataDir:data,startupAdopted,startCommandSucceeded,emergencyControlUsed:emergencyUsed,startIssued,startupConfirmed:started,pid,closing,cutoffParentMs:cutoff,activeCommand:active!==null,observationFaults:[...observationFaults],observationTasks:observationTasks.length,physicalExecutionAuthorized:false})
  };
}
