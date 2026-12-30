const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),net=require('node:net');
const {command,dockerEnvironment}=require('./process-runner.cjs');
const LABEL='sf.stage9.owner';
function projectName(nonce){assert.match(nonce,/^[a-f0-9]{16}$/);return 'stressforge-s9-m7-'+nonce;}
function assertOwnership(info,owner){assert.equal(info.labels?.[LABEL],owner.nonce,'OWNER_LABEL_MISMATCH');assert.equal(info.labels?.['sf.stage9.run'],owner.runId,'RUN_LABEL_MISMATCH');assert.equal(info.labels?.['com.docker.compose.project'],owner.project,'PROJECT_LABEL_MISMATCH');assert.ok(info.name.replace(/^\//,'').startsWith(owner.project+'-')||info.name.startsWith(owner.project+'_'),'RESOURCE_NAME_MISMATCH');}
async function portFree(port){return new Promise((resolve,reject)=>{const server=net.createServer();server.once('error',e=>e.code==='EADDRINUSE'?resolve(false):reject(e));server.listen({host:'127.0.0.1',port,exclusive:true},()=>server.close(e=>e?reject(e):resolve(true)));});}
class OwnedRehearsal {
 constructor({root,run,packet,env,nonce=crypto.randomBytes(8).toString('hex'),invoke=command,clock=Date.now,ports=portFree,restore=false,cutoff}){
  this.root=root;this.run=path.resolve(run);this.packet=packet;this.env=env;this.nonce=nonce;this.project=projectName(nonce);this.runId=packet.runId;this.invoke=invoke;this.clock=clock;this.portProbe=ports;this.deadline=cutoff??clock()+packet.wallMs;this.cleanupDeadline=null;this.index=0;this.creationAllowed=false;
  if(restore){const j=JSON.parse(fs.readFileSync(path.join(this.run,'ownership.json')));assert.equal(j.runId,this.runId);assert.equal(j.nonce,this.nonce);assert.equal(j.project,this.project);this.creationAllowed=j.creationIntent===true;this.index=Math.max(0,...fs.readdirSync(this.run).map(name=>Number(/^docker-(\d+)\.log$/.exec(name)?.[1]??0)));}
 }
 save(name,value){assert.match(name,/^[a-z0-9-]+\.json$/);fs.writeFileSync(path.join(this.run,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});}
 journal(event){const file=path.join(this.run,'ownership-events.jsonl'),fd=fs.openSync(file,'a',0o600);try{fs.writeSync(fd,JSON.stringify({event,at:this.clock(),project:this.project,nonce:this.nonce})+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
 remaining(limit=60000){const left=(this.cleanupDeadline??this.deadline)-this.clock();assert.ok(left>0,'REHEARSAL_DEADLINE');return Math.max(1,Math.min(limit,left));}
 async docker(args,{allowedCodes=[0],timeoutMs=60000,maxRead=4*1024*1024,extraEnv={}}={}){
  this.index++;const log=path.join(this.run,'docker-'+String(this.index).padStart(4,'0')+'.log');
  const r=await this.invoke(this.packet.docker?.path??'docker',args,{cwd:this.root,env:dockerEnvironment({...this.env,...extraEnv}),log,timeoutMs:this.remaining(timeoutMs),allowedCodes});
  assert.ok(fs.statSync(log).size<=maxRead,'DOCKER_CAPTURE_LIMIT');return{...r,text:fs.readFileSync(log,'utf8').trim()};
 }
 async compose(args,options){assert.equal(this.creationAllowed,true,'NO_OWNED_CREATE_INTENT');return this.docker(['compose','--env-file',path.join(this.run,'private','empty.conf'),'-p',this.project,'-f',path.join(this.run,'private','compose.json'),...args],options);}
 async prepare(){
  for(const kind of ['container','volume','network']){const args=kind==='container'?['container','ls','-aq','--filter','name='+this.project]:[kind,'ls','-q','--filter','name='+this.project];const r=await this.docker(args);assert.equal(r.text,'','PREEXISTING_PROJECT_RESOURCE');}
  for(const port of this.packet.ports)assert.equal(await this.portProbe(port),true,'REHEARSAL_PORT_OCCUPIED');
  this.save('ownership.json',{format:'SF_REHEARSAL_OWNERSHIP_V1',runId:this.runId,nonce:this.nonce,project:this.project,creationIntent:true});this.journal('before-compose-create');this.creationAllowed=true;
 }
 async ownedService(service){assert.match(service,/^[a-z][a-z0-9-]+$/);const name=this.project+'-'+service;
  const format='{"id":{{json .Id}},"name":{{json .Name}},"labels":{{json .Config.Labels}}}';const r=await this.docker(['container','inspect','--format',format,name]);const info=JSON.parse(r.text);assertOwnership(info,this);return info.id;
 }
 async stop(service){await this.ownedService(service);return this.compose(['stop','--timeout','15',service]);}
 async restart(service){await this.ownedService(service);return this.compose(['restart','--timeout','15',service]);}
 async copy(service,remote,local){const id=await this.ownedService(service);assert.ok(path.resolve(local).startsWith(this.run+path.sep),'COPY_DESTINATION');assert.equal(fs.existsSync(local),false,'COPY_OVERWRITE');return this.docker(['cp',id+':'+remote,local]);}
 async probe(mode,{database='stressforge',extraEnv={},allowedCodes=[0],timeoutMs=90000}={}){
  assert.ok(['stressforge','stressforge_restore','stressforge_empty'].includes(database),'PROBE_DATABASE_SCOPE');assert.match(mode,/^[a-z-]+$/);
  const names=Object.keys(extraEnv);for(const name of names)assert.match(name,/^SF_M7_[A-Z0-9_]+$/);
  const r=await this.compose(['run','--rm','--no-deps','-e','DB_DATABASE='+database,...names.flatMap(name=>['-e',name]),'probe','node','--max-old-space-size=128','/run/stage9/probe.cjs',mode],{extraEnv,allowedCodes,timeoutMs});
  const lines=r.text.split(/\r?\n/).filter(s=>s.startsWith('{'));assert.equal(lines.length,1,'PROBE_JSON_NOT_UNIQUE');return{code:r.code,value:JSON.parse(lines[0])};
 }
 async candidates(kind){const base=kind==='container'?['container','ls','-aq']:[kind,'ls','-q'];const ids=new Set();for(const filter of ['label=com.docker.compose.project='+this.project,'label='+LABEL+'='+this.nonce,'name='+this.project]){const r=await this.docker([...base,'--filter',filter]);for(const id of r.text.split(/\s+/).filter(Boolean))ids.add(id);}return[...ids];}
 async cleanup(cutoff){
  if(this.cleanupDeadline===null)this.cleanupDeadline=cutoff??this.clock()+this.packet.host.cleanupMs;
  assert.ok(!cutoff||this.cleanupDeadline<=cutoff,'CLEANUP_DEADLINE_RENEWAL');this.journal('cleanup-start');const errors=[];
  if(this.creationAllowed)for(const kind of ['container','volume','network']){
   try{const listed=await this.candidates(kind);
    for(const id of listed){
     try{const format=kind==='container'?'{"id":{{json .Id}},"name":{{json .Name}},"labels":{{json .Config.Labels}}}':'{"name":{{json .Name}},"labels":{{json .Labels}}}';const inspect=await this.docker([kind,'inspect','--format',format,id]);assertOwnership(JSON.parse(inspect.text),this);await this.docker(kind==='container'?['container','rm','-f','-v',id]:[kind,'rm',id]);}catch{errors.push('OWNED_'+kind.toUpperCase()+'_CLEANUP_FAILED');}
    }
   }catch{errors.push('OWNED_'+kind.toUpperCase()+'_INVENTORY_FAILED');}
  }
  const counts={};for(const kind of ['container','volume','network']){try{counts[kind]=(await this.candidates(kind)).length;}catch{counts[kind]=null;errors.push('FINAL_INVENTORY_UNKNOWN');}}
  const free=await Promise.all(this.packet.ports.map(port=>this.portProbe(port).catch(()=>false)));const result={ownedContainers:counts.container,ownedVolumes:counts.volume,ownedNetworks:counts.network,portsFree:free.every(Boolean),errors,hostCleanupPending:true};this.journal('cleanup-ended');return result;
 }
}
module.exports={OwnedRehearsal,assertOwnership,projectName,portFree,LABEL};
