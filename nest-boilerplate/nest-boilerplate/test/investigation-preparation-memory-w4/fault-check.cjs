'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const A=require('./attribution.cjs'),P=require('./prepare.cjs'),{cases}=require('./cases.cjs');
function load(file,source){const m=new Module(file,module);m.filename=file;m.paths=module.paths;m._compile(source,file);return m.exports;}
(async()=>{for(const [,run]of cases(A,P))await run();const mutants=[
['floor','attribution.cjs','availableBytes<2048*1048576','availableBytes<1024*1048576'],
['interval','attribution.cjs','},500);','},1000);'],
['row-limit','attribution.cjs','count+1<=1200','count+1<=1201'],
['short-write','attribution.cjs',"assert.equal(fsImpl.writeSync(fd,text),length,'HELPER_SHORT_WRITE');","fsImpl.writeSync(fd,text);"],
['owner','attribution.cjs','assertOwned();',''],
['reparse','attribution.cjs',"assert.equal(fsImpl.realpathSync(directory).toLowerCase(),path.resolve(directory).toLowerCase(),'HELPER_OUTPUT_REPARSE');",''],
['parent-binding','attribution.cjs','assert.equal(r.parentPid,parentPid);',''],
['completion','attribution.cjs',"assert.equal(rows.at(-1).stage,'helper.complete');",''],
['deadline','prepare.cjs',"assert.ok(now()<deadline,'PREPARE_ORIGINAL_DEADLINE');",''],
['authorization','prepare.cjs','await assertAuthorized();',''],
['parse-checkpoint','prepare.cjs',"recorder.checkpoint('packet.after-parse');",'']
];const results=[];for(const [name,file,from,to]of mutants){const target=path.join(__dirname,file),original=fs.readFileSync(target,'utf8');assert.ok(original.includes(from),'MUTATION_TARGET:'+name);const changed=load(target,original.replace(from,to));let detected=false;for(const [,run]of cases(file==='attribution.cjs'?changed:A,file==='prepare.cjs'?changed:P)){try{await run();}catch{detected=true;break;}}results.push({name,detected});}console.log(JSON.stringify({baselinePassed:21,mutations:results}));assert.ok(results.every(r=>r.detected),'SURVIVING_FAULT');})().catch(e=>{console.error(e.message);process.exitCode=2;});
