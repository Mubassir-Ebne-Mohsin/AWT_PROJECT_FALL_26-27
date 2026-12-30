const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const results=[];
for(const fault of ['cancel','stale','uncounted','timeline']){
 const child=spawnSync(process.execPath,[path.join(__dirname,'m3b-rereview.cjs'),path.join(__dirname,'unused-fault-output.json')],{cwd:process.cwd(),env:{...process.env,M3B_REREVIEW_FAULT:fault},encoding:'utf8',timeout:30000});
 const assertionKilled=child.status===1&&child.stderr.includes('AssertionError')&&!child.stderr.includes('SyntaxError');const r={fault,status:child.status,signal:child.signal,error:child.error?.message??null,assertionKilled,stderr:child.stderr};results.push(r);assert(assertionKilled,JSON.stringify(r));
}
fs.writeFileSync(process.argv[2],JSON.stringify({method:'Read-time TS loader faults in isolated offline Node processes; no source/test edits',results},null,2)+'\n');console.log(JSON.stringify(results.map(({stderr,...r})=>r)));
