/** Explicit, read-only engineering discovery v4 for the accepted V8/V9/V7/V6/V8 stack.
 * Never loads candidate modules, executes native tools, starts threads, reads .env files or authorizes a run. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire,builtinModules} from 'node:module';

const hash=file=>{const h=createHash('sha256'),b=Buffer.alloc(524288),fd=fs.openSync(file,'r');try{let n;while((n=fs.readSync(fd,b,0,b.length,null))>0)h.update(b.subarray(0,n));}finally{fs.closeSync(fd);}return h.digest('hex');};
const norm=p=>p.replaceAll('\\','/');

export const V4_ROOT_NAMES=Object.freeze([
 'pgcpu1-typed-campaign-cell-v7.mjs',
 'pgcpu1-observed-campaign-v8.mjs',
 'pgcpu1-typed-campaign-session-v7.mjs',
 'pgcpu1-typed-campaign-result-v6.mjs',
 'pgcpu1-typed-parent-entry-v6.mjs',
 'pgcpu1-owned-parent-bootstrap-v3.mjs',
 'pgcpu1-observed-thread-bootstrap-v3.mjs',
 'pgcpu1-authorized-thread-entry-v1.mjs',
 'pgcpu1-private-observer-rpc-v3.mjs',
 'pgcpu1-acquisition-private-pipe-v9.mjs',
 'pgcpu1-observer-provider-bridge-v6.mjs',
 'pgcpu1-coverage-provider-lifecycle-v9.mjs',
 'pgcpu1-runtime-thread-channel-v1.mjs',
 'pgcpu1-typed-runtime-worker-v2.mjs',
 'pgcpu1-nine-cell-analysis-v1.mjs'
]);

export const V4_NATIVE_SOURCES=Object.freeze([
 'pgcpu1-private-etw-host-v3.cs',
 'pgcpu1-win32-etw-v5.cs',
 'pgcpu1-tdh-evidence-emitter-v4.cs',
 'pgcpu1-tdh-property-reader-v2.cs',
 'pgcpu1-runtime-snapshot-v1.cs',
 'pgcpu1-acquisition-private-host-v8.cs',
 'pgcpu1-acquisition-kernel-v8.cs',
 'pgcpu1-held-descendant-capture-v2.cs',
 'pgcpu1-runtime-thread-v1.cc'
]);

const RESOLVED_DYNAMIC_MAP=Object.freeze({
 'calibration/region-lab/lib/pgcpu1-early-entry-v1.mjs':{target:'calibration/region-lab/lib/pgcpu1-authorized-thread-entry-v1.mjs',role:'worker-entry',description:'Role-specific Worker/Sampler entry imported via loader.entry in observation config'},
 'calibration/region-lab/lib/pgcpu1-owned-parent-bootstrap-v3.mjs':{target:'calibration/region-lab/lib/pgcpu1-typed-parent-entry-v6.mjs',role:'parent-entry',description:'Concrete typed parent entry imported via loaders.parent.entry in observation config'}
});

export function discoverPgCpu1DependenciesV4(repository){
 const repoReal=fs.realpathSync(repository);
 const rel=p=>norm(path.relative(repoReal,p));
 const backend=path.join(repoReal,'nest-boilerplate/nest-boilerplate/package.json'),require=createRequire(backend),ts=require('typescript');
 const roots=V4_ROOT_NAMES.map(n=>fs.realpathSync(path.join(repoReal,'calibration/region-lab/lib',n)));
 const files=new Map(),unresolved=[],resolvedDynamic=[],builtins=new Set(),resolverBindings=[],queue=[...roots];
 let total=0;
 while(queue.length){
  const p=fs.realpathSync(queue.pop());
  if(files.has(p))continue;
  if(files.size>=512)throw Error('PGCPU1_DISCOVERY_V4_FILE_LIMIT');
  if(/(^|[\\/])\.env(?:[.\\/]|$)/i.test(p))throw Error('PGCPU1_DISCOVERY_V4_SECRET_PATH');
  const bytes=fs.readFileSync(p);total+=bytes.length;
  if(total>64*1024*1024)throw Error('PGCPU1_DISCOVERY_V4_BYTE_LIMIT');
  const row={path:p,repoPath:rel(p),sha256:hash(p),bytes:bytes.length,kind:/\.(?:[cm]?js|ts)$/.test(p)?'source':'binary',dependencies:[],eagerDependencies:[]};
  files.set(p,row);
  if(row.kind!=='source')continue;
  const ast=ts.createSourceFile(p,bytes.toString('utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),specs=[];
  function visit(n){
   if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n))&&n.moduleSpecifier){
    if(ts.isStringLiteralLike(n.moduleSpecifier))specs.push({value:n.moduleSpecifier.text,kind:'import',eager:true});
    else unresolved.push({path:p,repoPath:row.repoPath,reason:'nonliteral-module'});
   }
   if(ts.isCallExpression(n)&&(n.expression.kind===ts.SyntaxKind.ImportKeyword||ts.isIdentifier(n.expression)&&n.expression.text==='require')){
    if(n.arguments.length===1&&ts.isStringLiteralLike(n.arguments[0])){
     specs.push({value:n.arguments[0].text,kind:n.expression.kind===ts.SyntaxKind.ImportKeyword?'dynamic-import':'require',eager:false});
    }else{
     const line=ast.getLineAndCharacterOfPosition(n.pos).line+1;
     const mapped=RESOLVED_DYNAMIC_MAP[row.repoPath];
     if(mapped){
      const targetAbs=fs.realpathSync(path.join(repoReal,mapped.target));
      resolvedDynamic.push({sourcePath:p,sourceRepoPath:row.repoPath,line,targetPath:targetAbs,targetRepoPath:mapped.target,role:mapped.role,description:mapped.description});
      row.dependencies.push(targetAbs);
      queue.push(targetAbs);
     }else{
      unresolved.push({path:p,repoPath:row.repoPath,line,reason:'dynamic-require-or-import'});
     }
    }
   }
   ts.forEachChild(n,visit);
  }
  visit(ast);
  const text=bytes.toString('utf8');
  const backendRequire=(p.endsWith(`${path.sep}pgcpu1-thread-entry-v1.mjs`)||p.endsWith(`${path.sep}pgcpu1-authorized-thread-entry-v1.mjs`))&&text.includes('nest-boilerplate/nest-boilerplate/package.json')||p.endsWith(`${path.sep}protocol.mjs`)&&text.includes('createRequire(path.join(backend, "package.json"))');
  if(backendRequire)resolverBindings.push({sourcePath:p,sourceRepoPath:row.repoPath,sourceSha256:row.sha256,requireBase:backend,requireBaseRepoPath:rel(backend)});
  for(const item of new Map(specs.map(x=>[x.kind+':'+x.value,x])).values()){
   const spec=item.value;
   if(spec.startsWith('node:')||builtinModules.includes(spec)){builtins.add(spec);continue;}
   try{
    const resolved=fs.realpathSync((backendRequire&&item.kind==='require'?require:createRequire(p)).resolve(spec));
    row.dependencies.push(resolved);
    if(item.eager)row.eagerDependencies.push(resolved);
    queue.push(resolved);
   }catch{
    unresolved.push({path:p,repoPath:row.repoPath,specifier:spec,reason:'unresolved-static-dependency-no-exclusion-assumed'});
   }
  }
  if(p.includes(`${path.sep}node_modules${path.sep}`)){
   let dir=path.dirname(p);
   while(path.dirname(dir)!==dir){
    const manifest=path.join(dir,'package.json');
    if(fs.existsSync(manifest)){
     const real=fs.realpathSync(manifest);
     if(real!==p){row.dependencies.push(real);queue.push(real);}
     break;
    }
    dir=path.dirname(dir);
   }
  }
  row.dependencies=[...new Set(row.dependencies)];
  row.eagerDependencies=[...new Set(row.eagerDependencies)];
 }
 const statHash=p=>fs.existsSync(p)?{path:fs.realpathSync(p),sha256:hash(p),bytes:fs.statSync(p).size,status:'PRESENT_HASH_ONLY_NOT_EXECUTED'}:{path:p,status:'MISSING',sha256:null,bytes:null};
 const nativeSources=V4_NATIVE_SOURCES.map(n=>{const abs=path.resolve(repoReal,'calibration/region-lab/native',n);return {...statHash(abs),repoPath:norm(path.join('calibration/region-lab/native',n))};});
 const hostTools=[
  {role:'node',path:process.execPath},
  {role:'helper-binary',path:path.resolve(repoReal,'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe'),repoPath:'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe'},
  ...['initdb','postgres','pg_ctl','createdb'].map(n=>({role:'pg-'+n,path:'C:/Program Files/PostgreSQL/17/bin/'+n+'.exe'}))
 ].map(x=>({...x,...statHash(x.path)}));
 const tool=fileURLToPath(import.meta.url),parser=require.resolve('typescript');
 return {
  format:'pgcpu1-ast-dependency-discovery-v4',
  status:unresolved.length?'INCOMPLETE_NO_SILENT_EXCLUSIONS':'ENGINEERING_STATIC_CLOSURE_DISCOVERED_NOT_AUTHORIZATION',
  roots,
  rootRepoPaths:roots.map(rel),
  files:[...files.values()],
  builtins:[...builtins].sort(),
  resolverBindings,
  resolvedDynamic,
  unresolved,
  nativeSources,
  hostTools,
  extractor:{path:tool,repoPath:rel(tool),sha256:hash(tool),parser,parserSha256:hash(parser),parserVersion:ts.version},
  runtime:{node:process.version,platform:process.platform,arch:process.arch},
  limitations:[
   'Static literal import/require graph plus explicit resolved dynamic loader bindings and package metadata; not observation of modules loaded during a physical run',
   'Offline parser/tool trust and platform-specific resolution must remain pinned and independently reviewed in the exact physical packet'
  ],
  physicalExecutionAuthorized:false,
  nativeExecuted:false
 };
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]!=='--discover-offline')throw Error('PGCPU1_DISCOVERY_V4_EXPLICIT_READ_ONLY_MODE_REQUIRED');
 const repository=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 process.stdout.write(JSON.stringify(discoverPgCpu1DependenciesV4(repository),null,2)+'\n');
}
