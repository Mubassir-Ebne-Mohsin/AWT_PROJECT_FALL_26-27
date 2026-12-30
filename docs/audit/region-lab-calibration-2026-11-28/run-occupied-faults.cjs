const fs=require('fs'),path=require('path'),cp=require('child_process'),os=require('os'),assert=require('assert/strict');
const repo='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',back=repo+'/nest-boilerplate/nest-boilerplate';const outcomes=[];
for(const [fault,pattern]of [['processing','one occupied demand'],['double','one occupied demand'],['children','CPU slot releases'],['timeout','immutable client deadline'],['release','CPU slot releases']]){
 const r=cp.spawnSync(process.execPath,['--max-old-space-size=192',back+'/node_modules/jest/bin/jest.js','--config','test/jest-occupied-fault.json','--runInBand','--no-cache','--silent','--testNamePattern',pattern],{cwd:back,encoding:'utf8',env:{...process.env,SF_OCCUPIED_ENGINEERING_FAULT:fault},maxBuffer:2*1024*1024});
 const text=r.stdout+r.stderr;assert.ok(r.status!==0&&text.includes('OCCUPIED_FAULT_INJECTED:'+fault)&&text.includes('Tests:'),fault+' must fail a real assertion');outcomes.push({fault,detected:true,exitCode:r.status});
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-occupied-fault-'));const original=fs.readFileSync(repo+'/calibration/region-lab/lib/occupied-cpu-r1.mjs','utf8'),tests=fs.readFileSync(repo+'/calibration/region-lab/test/occupied-cpu-r1.test.mjs','utf8');
for(const [fault,a,b,pattern]of [
 ['complement','return(completedMs-scheduledMs)-(serverPreEndMs-handlerEntryMs);','return(completedMs-scheduledMs)-(serverPreEndMs-handlerEntryMs)+.2;','clock mismatch'],
 ['foreign','check(admitted.has(key(s))&&!seen.has(key(s)),','check(true,','missing, duplicate']]){
 assert.ok(original.includes(a),'mjs fault anchor');const mutated=original.replace(a,b),url='data:text/javascript;base64,'+Buffer.from(mutated).toString('base64');const testFile=path.join(temp,fault+'.test.mjs');fs.writeFileSync(testFile,tests.replace("'../lib/occupied-cpu-r1.mjs'",JSON.stringify(url)));
 const r=cp.spawnSync(process.execPath,['--max-old-space-size=128','--test','--test-name-pattern',pattern,testFile],{encoding:'utf8',maxBuffer:1024*1024});assert.ok(r.status!==0&&(r.stdout+r.stderr).includes('AssertionError'),fault+' must fail an assertion');outcomes.push({fault,detected:true,exitCode:r.status});
}
console.log(JSON.stringify({faults:outcomes,count:outcomes.length,sourceMutatedOnDisk:false,measurements:false},null,2));
fs.writeFileSync(path.join(__dirname,'occupied-fault-results.json'),JSON.stringify(outcomes,null,2));
