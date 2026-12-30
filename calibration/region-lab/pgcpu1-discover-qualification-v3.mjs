/** Explicit, read-only engineering discovery. Never loads candidate modules,
 * executes native tools, starts threads, reads .env files or authorizes a run. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire,builtinModules} from 'node:module';
const hash=file=>{const h=createHash('sha256'),b=Buffer.alloc(524288),fd=fs.openSync(file,'r');try{let n;while((n=fs.readSync(fd,b,0,b.length,null))>0)h.update(b.subarray(0,n));}finally{fs.closeSync(fd);}return h.digest('hex');};
export function discoverPgCpu1DependenciesV3(repository){
  const backend=path.join(repository,'nest-boilerplate/nest-boilerplate/package.json'),require=createRequire(backend),ts=require('typescript');
  const roots=["pgcpu1-observer-provider-bridge-v1.mjs","pgcpu1-private-observer-rpc-v2.mjs","pgcpu1-acquisition-private-pipe-v4.mjs","pgcpu1-live-cell-binding-v2.mjs","pgcpu1-observed-campaign-v2.mjs","pgcpu1-owned-parent-bootstrap-v2.mjs","pgcpu1-observed-thread-bootstrap-v2.mjs","pgcpu1-nine-cell-analysis-v1.mjs","pgcpu1-runtime-closure-v1.mjs","pgcpu1-parent-clock-v1.mjs"].map(n=>path.join(repository,'calibration/region-lab/lib',n));
  const files=new Map(),unresolved=[],builtins=new Set(),resolverBindings=[],queue=[...roots];let total=0;
  while(queue.length){const p=fs.realpathSync(queue.pop());if(files.has(p))continue;if(files.size>=512)throw Error('PGCPU1_DISCOVERY_FILE_LIMIT');if(/(^|[\\/])\.env(?:[.\\/]|$)/i.test(p))throw Error('PGCPU1_DISCOVERY_SECRET_PATH');const bytes=fs.readFileSync(p);total+=bytes.length;if(total>64*1024*1024)throw Error('PGCPU1_DISCOVERY_BYTE_LIMIT');
    const row={path:p,sha256:hash(p),bytes:bytes.length,kind:/\.(?:[cm]?js|ts)$/.test(p)?'source':'binary',dependencies:[]};files.set(p,row);if(row.kind!=='source')continue;
    const ast=ts.createSourceFile(p,bytes.toString('utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),specs=[];
    function visit(n){if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n))&&n.moduleSpecifier){if(ts.isStringLiteralLike(n.moduleSpecifier))specs.push({value:n.moduleSpecifier.text,kind:'import'});else unresolved.push({path:p,reason:'nonliteral-module'});}if(ts.isCallExpression(n)&&(n.expression.kind===ts.SyntaxKind.ImportKeyword||ts.isIdentifier(n.expression)&&n.expression.text==='require')){if(n.arguments.length===1&&ts.isStringLiteralLike(n.arguments[0]))specs.push({value:n.arguments[0].text,kind:'require'});else unresolved.push({path:p,line:ast.getLineAndCharacterOfPosition(n.pos).line+1,reason:'dynamic-require-or-import'});}ts.forEachChild(n,visit);}visit(ast);
    // These two pinned sources explicitly construct their lexical require from
    // the backend package, rather than from their calibration directory.
    const backendRequire=p.endsWith(`${path.sep}pgcpu1-thread-entry-v1.mjs`)&&bytes.includes(Buffer.from('nest-boilerplate/nest-boilerplate/package.json'))||p.endsWith(`${path.sep}protocol.mjs`)&&bytes.toString().includes('createRequire(path.join(backend, "package.json"))');
    if(backendRequire)resolverBindings.push({sourcePath:p,sourceSha256:row.sha256,requireBase:backend});
    for(const item of new Map(specs.map(x=>[x.kind+':'+x.value,x])).values()){const spec=item.value;if(spec.startsWith('node:')||builtinModules.includes(spec)){builtins.add(spec);continue;}try{const resolved=fs.realpathSync((backendRequire&&item.kind==='require'?require:createRequire(p)).resolve(spec));row.dependencies.push(resolved);queue.push(resolved);}catch{unresolved.push({path:p,specifier:spec,reason:'unresolved-static-dependency-no-exclusion-assumed'});}}
    if(p.includes(`${path.sep}node_modules${path.sep}`)){let dir=path.dirname(p);while(path.dirname(dir)!==dir){const manifest=path.join(dir,'package.json');if(fs.existsSync(manifest)){const real=fs.realpathSync(manifest);if(real!==p){row.dependencies.push(real);queue.push(real);}break;}dir=path.dirname(dir);}}
    row.dependencies=[...new Set(row.dependencies)];
  }
  const native=["pgcpu1-private-etw-host-v2.cs","pgcpu1-win32-etw-v4.cs","pgcpu1-tdh-evidence-emitter-v3.cs","pgcpu1-tdh-property-reader-v2.cs","pgcpu1-acquisition-private-host-v4.cs","pgcpu1-acquisition-kernel-v4.cs","pgcpu1-job-evidence-emitter-v3.cs","timing-r2-win32-job-broker-v5.cs","timing-r2-win32-power-status-v2.cs"].map(n=>path.resolve(repository,'calibration/region-lab/native',n)).concat([process.execPath,...['initdb.exe','postgres.exe','pg_ctl.exe','createdb.exe'].map(n=>'C:/Program Files/PostgreSQL/17/bin/'+n)]).map(p=>fs.existsSync(p)?{path:fs.realpathSync(p),sha256:hash(p),bytes:fs.statSync(p).size,status:'PRESENT_HASH_ONLY_NOT_EXECUTED'}:{path:p,status:'MISSING',sha256:null,bytes:null});
  const tool=fileURLToPath(import.meta.url),parser=require.resolve('typescript');return {format:'pgcpu1-ast-dependency-discovery-v3',status:unresolved.length?'INCOMPLETE_NO_SILENT_EXCLUSIONS':'ENGINEERING_STATIC_CLOSURE_DISCOVERED_NOT_AUTHORIZATION',roots,files:[...files.values()],builtins:[...builtins].sort(),resolverBindings,unresolved,native,extractor:{path:tool,sha256:hash(tool),parser,parserSha256:hash(parser),parserVersion:ts.version},runtime:{node:process.version,platform:process.platform,arch:process.arch},limitations:['Static literal import/require graph plus resolution package metadata; not observation of modules loaded during a physical run','Offline parser/tool trust and platform-specific resolution must be pinned and independently reviewed in the exact physical packet'],physicalExecutionAuthorized:false,nativeExecuted:false};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv[2]!=='--discover-offline')throw Error('PGCPU1_DISCOVERY_EXPLICIT_READ_ONLY_MODE_REQUIRED');
  const repository=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');process.stdout.write(JSON.stringify(discoverPgCpu1DependenciesV3(repository),null,2)+'\n');
}
