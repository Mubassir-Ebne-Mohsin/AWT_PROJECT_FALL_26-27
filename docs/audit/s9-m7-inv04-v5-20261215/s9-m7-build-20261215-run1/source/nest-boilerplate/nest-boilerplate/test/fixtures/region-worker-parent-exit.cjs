// Deliberate parent-exit proof; executed ONLY by the authorized isolated Linux Phase C container.
const {fork,spawn}=require('node:child_process');const fs=require('node:fs');
if(process.argv[2]==='leaf'){setInterval(()=>{},1000);}
else if(process.argv[2]==='descendant'){
 const leaf=spawn(process.execPath,[__filename,'leaf'],{detached:true,stdio:'ignore'});leaf.once('spawn',()=>process.send({kind:'descendants-ready',leafPid:leaf.pid}));setInterval(()=>{},1000);
}else{
 const child=fork(__filename,['descendant'],{detached:true,stdio:['ignore','ignore','ignore','ipc']});child.once('message',m=>{
  if(m.kind!=='descendants-ready'||!Number.isSafeInteger(m.leafPid))process.exit(2);
  const members=fs.readFileSync('/sys/fs/cgroup/cgroup.procs','utf8').trim().split(/\s+/).map(Number);
  if(!members.includes(child.pid)||!members.includes(m.leafPid))process.exit(3);
  fs.writeFileSync('/out/parent-exit-start.json',JSON.stringify({parentPid:process.pid,descendantPid:child.pid,leafPid:m.leafPid,members})+'\n',{flag:'wx'});
  setTimeout(()=>process.exit(23),200);
 });setTimeout(()=>process.exit(4),5000).unref();
}
