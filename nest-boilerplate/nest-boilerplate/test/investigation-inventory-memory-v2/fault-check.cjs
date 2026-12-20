'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const dir=path.resolve(__dirname,'../../../../docs/audit/ai-investigation-inventory-memory-v2-20261218',process.argv[2]||'final');fs.mkdirSync(dir,{recursive:true});
const names=fs.readFileSync(path.join(__dirname,'fault-preload.cjs'),'utf8').match(/^ ([A-Za-z]+):\[/gm).map(s=>s.trim().split(':')[0]);
const run=(extra=[],env={})=>spawnSync(process.execPath,['--max-old-space-size=192',...extra,'--test',path.join(__dirname,'integration.test.cjs')],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:1048576,env:{...process.env,...env}});
const baseline=run();fs.writeFileSync(path.join(dir,'baseline.log'),baseline.stdout+baseline.stderr,{flag:'wx'});assert.equal(baseline.status,0,'BASELINE_FAILED');
const results=[];for(const name of names){const r=run(['--require',path.join(__dirname,'fault-preload.cjs')],{SF_INVENTORY_V2_FAULT:name}),text=r.stdout+r.stderr;fs.writeFileSync(path.join(dir,'fault-'+name+'.log'),text,{flag:'wx'});results.push({name,exit:r.status,detected:r.status===1&&text.includes('FAULT_APPLIED:'+name)&&!text.includes('SyntaxError:')&&!text.includes('FAULT_NOT_APPLIED')});}
fs.writeFileSync(path.join(dir,'fault-results.json'),JSON.stringify({baselinePassed:true,faults:results.length,detected:results.filter(r=>r.detected).length,results},null,2),{flag:'wx'});console.log(JSON.stringify(results.map(r=>[r.name,r.detected])));if(results.some(r=>!r.detected))process.exitCode=2;
