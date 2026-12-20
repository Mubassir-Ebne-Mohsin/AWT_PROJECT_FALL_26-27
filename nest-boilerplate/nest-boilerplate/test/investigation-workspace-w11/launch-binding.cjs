'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{createRequire}=require('node:module'),B=require('./binding.cjs');
function policy(context,proc,tokenize){
 const web=path.join(B.run,'source/web'),resolve=createRequire(path.join(B.root,'web/package.json')).resolve;
 const tscPath=resolve('typescript/bin/tsc'),tsconfigPath=path.join(web,'tsconfig.json');
 const required=[tscPath,resolve('typescript/package.json'),path.join(path.dirname(resolve('typescript/package.json')),'lib/_tsc.js')];
 for(const file of required)assert.ok(context.sources.some(s=>path.resolve(B.root,s.path)===file),'TYPED_SOURCE_NOT_PINNED');
 const verifyBinding=()=>{const auth=B.authority('build');B.validateContext(context,auth,{pid:proc.pid,parentPid:proc.ppid,envPath:proc.env.SF_W11_COMPILER_BINDING});B.assertSnapshot(web,'build');};
 const inheritedOptions=proc.env.NODE_OPTIONS,inheritedBinding=proc.env.SF_W11_COMPILER_BINDING;verifyBinding();return {nodeExecutable:proc.execPath,tscPath,tsconfigPath,cwd:web,cacheDir:path.join(web,'.next/cache'),environment:()=>{assert.equal(proc.env.NODE_OPTIONS,inheritedOptions,'PRELOAD_ENV_CHANGED');assert.equal(proc.env.SF_W11_COMPILER_BINDING,inheritedBinding,'BINDING_ENV_CHANGED');return {...proc.env};},preloadPath:path.join(__dirname,'compiler-bootstrap.cjs'),tokenize,verifyBinding};
}
const descriptor=()=>({id:'OWNED_TYPESCRIPT_CLI_V1',queryLimit:3,typecheckLimit:1,outputBytesPerChild:1048576,compilerV8HeapMiB:768,inheritOriginalDeadline:true,recorderRequired:true,rawMemoryAndClosureRequired:true});
module.exports={policy,descriptor};
