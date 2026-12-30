'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),{createRequire}=require('node:module');
const audit=__dirname, backend=path.resolve(audit,'../../../nest-boilerplate/nest-boilerplate'),fromBackend=createRequire(path.join(backend,'package.json')),ts=fromBackend('typescript');
const output=path.join(audit,'reviewed-mutants');fs.mkdirSync(output,{recursive:false});
const faults=JSON.parse(fs.readFileSync(path.join(audit,'fault-definitions.json'))),results=[];
for(const f of faults){
 const source=fs.readFileSync(path.join(backend,'src',f.file),'utf8');if(source.split(f.from).length!==2)throw Error('FAULT_ANCHOR:'+f.id);
 const diagnostics=ts.transpileModule(source.replace(f.from,()=>f.to),{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,experimentalDecorators:true,emitDecoratorMetadata:true}}).diagnostics||[];
 if(diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error('FAULT_SYNTAX:'+f.id);
 const result=cp.spawnSync(process.execPath,['--max-old-space-size=512','node_modules/jest/bin/jest.js','--config',path.join(audit,f.id+'.jest.json'),'--runInBand','--runTestsByPath','src/config/investigation-gemini.settings.spec.ts','--silent'],{cwd:backend,encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:1048576});
 const out=String(result.stdout||'')+String(result.stderr||'');fs.writeFileSync(path.join(output,f.id+'.log'),out,{flag:'wx'});
 const detected=result.status!==0&&/Tests:\s+\d+ failed/.test(out)&&!/heap out of memory|Test suite failed to run/.test(out);
 results.push({id:f.id,syntaxValid:true,detected,exitCode:result.status});console.log(JSON.stringify(results.at(-1)));if(!detected)break;
}
fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2),{flag:'wx'});
if(results.length!==faults.length||results.some(v=>!v.detected))process.exitCode=2;
