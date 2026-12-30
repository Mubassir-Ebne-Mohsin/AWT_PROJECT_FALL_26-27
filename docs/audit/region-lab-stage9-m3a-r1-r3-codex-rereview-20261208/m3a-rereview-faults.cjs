const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const script=path.join(__dirname,'m3a-rereview.cjs'),out=process.argv[2];
const findings=[];
for(const fault of['R1','R2-duplicates','R2-calls','R3']){
 const r=spawnSync(process.execPath,[script,path.join(__dirname,'unused-fault-output.json')],{cwd:process.cwd(),env:{...process.env,M3A_REVIEW_MUTATION:fault},encoding:'utf8',timeout:30000});
 const assertionKilled=r.status===1&&r.stderr.includes('AssertionError')&&!r.stderr.includes('SyntaxError');
 const item={fault,status:r.status,signal:r.signal,error:r.error?.message??null,assertionKilled,stderr:r.stderr};findings.push(item);assert(assertionKilled,JSON.stringify(item));
}
fs.writeFileSync(out,JSON.stringify({method:'Four isolated Node child evaluations with read-time TS loader mutations; zero on-disk implementation/test edits',findings},null,2)+'\n');
console.log(JSON.stringify(findings.map(({stderr,...x})=>x)));
