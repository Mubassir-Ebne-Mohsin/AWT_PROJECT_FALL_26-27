const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../../../..'),backend=path.resolve(__dirname,'../..');
const audit=path.join(root,'docs/audit/ai-investigation-qualification-i2-20261217'),runtime=path.join(__dirname,'_runtime_i2_v2');
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const compiler=path.join(backend,'node_modules/typescript');
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);}
if(!['--prepare','--compile'].includes(process.argv[2]))throw Error('EXPLICIT_PREPARATION_MODE_REQUIRED');
if(process.argv[2]!=='--compile'){
  if(fs.existsSync(runtime))throw Error('I2_RUNTIME_ALREADY_EXISTS_DO_NOT_OVERWRITE');
  fs.mkdirSync(runtime);fs.writeFileSync(path.join(runtime,'.gitignore'),'*\n!.gitignore\n');
  const config={extends:path.join(backend,'tsconfig.test.json'),compilerOptions:{rootDir:backend,outDir:runtime,declaration:false,sourceMap:false,incremental:false,noEmitOnError:true},include:[path.join(backend,'src/**/*.ts').split(path.sep).join('/')],files:[path.join(backend,'test/fake-redis.ts')],exclude:[path.join(backend,'node_modules'),path.join(backend,'dist'),'**/*.spec.ts','**/*.e2e-spec.ts']};
  fs.writeFileSync(path.join(audit,'runtime-v2.tsconfig.json'),JSON.stringify(config,null,2)+'\n');
  const fd=fs.openSync(path.join(audit,'runtime-v2-compile.log'),'w');let result;
  try{result=spawnSync(process.execPath,['--max-old-space-size=384',__filename,'--compile'],{cwd:backend,windowsHide:true,stdio:['ignore',fd,fd],timeout:120000});}finally{fs.closeSync(fd);}
  if(result.status!==0)throw Error('I2_RUNTIME_PREPARATION_FAILED:'+result.status+':'+(result.error?.code||''));
  console.log(fs.readFileSync(path.join(audit,'runtime-manifest-v2.json'),'utf8').slice(0,200));
}else{
  const ts=require(compiler),configPath=path.join(audit,'runtime-v2.tsconfig.json');
  const read=ts.readConfigFile(configPath,ts.sys.readFile);if(read.error)throw Error('COMPILER_CONFIG_INVALID');
  const config=ts.parseJsonConfigFileContent(read.config,ts.sys,path.dirname(configPath));
  const diagnostics=[...config.errors];
  for(const file of config.fileNames.filter(p=>p.endsWith('.ts')&&!p.endsWith('.d.ts'))){
    const source=fs.readFileSync(file,'utf8');
    const emitted=ts.transpileModule(source,{fileName:file,compilerOptions:config.options,reportDiagnostics:true});
    diagnostics.push(...(emitted.diagnostics||[]));
    if(diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error('TRANSPILE_DIAGNOSTIC');
    const target=path.join(runtime,path.relative(backend,file)).replace(/\.ts$/,'.js');
    fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,emitted.outputText);
  }
  // Copy only source runtime assets; never environment files or test data.
  for(const file of walk(path.join(backend,'src')).filter(p=>/\.(cjs|js|mjs|json)$/.test(p))){const dest=path.join(runtime,'src',path.relative(path.join(backend,'src'),file));fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(file,dest);}
  let aliases=0;
  for(const file of walk(runtime).filter(p=>p.endsWith('.js'))){
    let text=fs.readFileSync(file,'utf8');const ast=ts.createSourceFile(file,text,ts.ScriptTarget.ES2022,true,ts.ScriptKind.JS),edits=[];
    const visit=n=>{
      if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression)&&n.expression.text==='require'&&n.arguments.length===1&&ts.isStringLiteral(n.arguments[0])&&n.arguments[0].text.startsWith('@/')){
        const argument=n.arguments[0];let tail=argument.text.slice(2);if(tail.startsWith('src/'))tail=tail.slice(4);else if(tail.startsWith('types/'))tail='@types/'+tail.slice(6);
        const target=path.join(runtime,'src',tail);
        if(![target,target+'.js',target+'.json',path.join(target,'index.js')].some(p=>fs.existsSync(p)))throw Error('UNRESOLVED_COMPILED_ALIAS:'+argument.text);
        let relative=path.relative(path.dirname(file),target).split(path.sep).join('/');if(!relative.startsWith('.'))relative='./'+relative;
        edits.push({start:argument.getStart(ast),end:argument.getEnd(),text:JSON.stringify(relative)});
      }
      ts.forEachChild(n,visit);
    };visit(ast);
    for(const edit of edits.sort((a,b)=>b.start-a.start)){text=text.slice(0,edit.start)+edit.text+text.slice(edit.end);aliases++;}
    fs.writeFileSync(file,text);
  }
  if(!fs.existsSync(path.join(runtime,'src/modules/simulation/worker/compute.worker.js')))throw Error('COMPILED_WORKER_MISSING');
  const files=walk(runtime).filter(p=>!p.endsWith('.gitignore')).map(p=>({path:path.relative(root,p).split(path.sep).join('/'),sha256:hash(p)}));
  const inputs=config.fileNames.filter(p=>!p.includes('node_modules')).map(p=>({path:path.relative(root,p).split(path.sep).join('/'),sha256:hash(p)}));
  const manifest={format:'INVESTIGATION_JS_RUNTIME_I2_V2',runtimeRoot:path.relative(root,runtime).split(path.sep).join('/'),compilerVersion:ts.version,transpileOnly:true,metadataSemantics:'same TypeScript transpile-only compiler options as original harness',newFullProjectTypecheck:false,compilerPackageSha256:hash(path.join(compiler,'package.json')),files,inputs,aliasesRewritten:aliases,compilerDiagnostics:diagnostics.length,compiledWorker:true,nativeCompilation:false,integrationExecuted:false};
  fs.writeFileSync(path.join(audit,'runtime-manifest-v2.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log(JSON.stringify({files:files.length,inputs:inputs.length,aliasesRewritten:aliases,diagnostics:diagnostics.length}));
}
