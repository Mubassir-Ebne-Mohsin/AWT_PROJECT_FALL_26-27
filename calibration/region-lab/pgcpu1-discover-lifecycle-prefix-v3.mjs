/** Offline AST discovery for eager bootstrap edges. Never imports a candidate. */
import fs from 'node:fs';import path from 'node:path';import {createRequire,isBuiltin} from 'node:module';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const hash=b=>createHash('sha256').update(b).digest('hex');
export function discoverPgCpu1CapturePrelude(repository){
 const req=createRequire(path.join(repository,'nest-boilerplate/nest-boilerplate/package.json')),parserPath=req.resolve('typescript'),ts=req(parserPath);
 const roots=['pgcpu1-live-cell-binding-v2.mjs','pgcpu1-observed-campaign-v2.mjs','pgcpu1-observed-thread-bootstrap-v2.mjs','pgcpu1-owned-parent-bootstrap-v2.mjs'].map(n=>path.join(repository,'calibration/region-lab/lib',n)),queue=[...roots],files=new Map(),unresolved=[];let bytesRead=0;
 const safe=p=>{if(/(^|[\\/])\.env(?:[.\\/]|$)/i.test(p))throw Error('PGCPU1_PREFIX_SECRET_PATH');return fs.realpathSync(p);};
 while(queue.length){const p=safe(queue.pop());if(files.has(p))continue;if(files.size>=512)throw Error('PGCPU1_PREFIX_FILE_CAP');const bytes=fs.readFileSync(p);bytesRead+=bytes.length;if(bytesRead>64*1024*1024)throw Error('PGCPU1_PREFIX_BYTE_CAP');
  const js=/\.[cm]?js$/i.test(p),row={path:p,bytes:bytes.length,sha256:hash(bytes),kind:js?'source':'binary',dependencies:[],eagerDependencies:[]};files.set(p,row);if(!js)continue;
  const ast=ts.createSourceFile(p,bytes.toString('utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),specs=[];
  const functionNode=n=>ts.isFunctionDeclaration(n)||ts.isFunctionExpression(n)||ts.isArrowFunction(n)||ts.isMethodDeclaration(n)||ts.isGetAccessorDeclaration(n)||ts.isSetAccessorDeclaration(n)||ts.isConstructorDeclaration(n);
  function visit(n,depth){if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n))&&n.moduleSpecifier){if(ts.isStringLiteralLike(n.moduleSpecifier))specs.push(n.moduleSpecifier.text);else unresolved.push({path:p,reason:'nonliteral-static-module'});}
   if(depth===0&&ts.isCallExpression(n)&&(n.expression.kind===ts.SyntaxKind.ImportKeyword||ts.isIdentifier(n.expression)&&n.expression.text==='require')){if(n.expression.kind===ts.SyntaxKind.ImportKeyword)unresolved.push({path:p,reason:'eager-dynamic-import'});else if(n.arguments.length===1&&ts.isStringLiteralLike(n.arguments[0]))specs.push(n.arguments[0].text);else unresolved.push({path:p,reason:'eager-nonliteral-require'});}
   ts.forEachChild(n,c=>visit(c,depth+(functionNode(n)?1:0)));}visit(ast,0);
  const resolver=createRequire(p);for(const specifier of specs){if(isBuiltin(specifier))continue;try{const target=safe(resolver.resolve(specifier));row.eagerDependencies.push(target);queue.push(target);}catch{unresolved.push({path:p,specifier,reason:'unresolved-eager-module'});}}
  let dir=path.dirname(p);while(path.dirname(dir)!==dir){const pkg=path.join(dir,'package.json');if(fs.existsSync(pkg)){const canonical=safe(pkg);row.eagerDependencies.push(canonical);queue.push(canonical);break;}dir=path.dirname(dir);}
  row.eagerDependencies=[...new Set(row.eagerDependencies)];row.dependencies=[...row.eagerDependencies];
 }
 const tool=fileURLToPath(import.meta.url);return {format:'pgcpu1-eager-prefix-discovery-v3',executable:false,physicalOriginVerified:false,roots,files:[...files.values()],unresolved,bytesRead,tool:{path:tool,sha256:hash(fs.readFileSync(tool)),parserPath,parserSha256:hash(fs.readFileSync(parserPath)),parserVersion:ts.version},limits:['Eager static import/export and top-level require edges only; guarded lazy entry imports are intentionally not eager edges','Merge into and review the complete source closure before freezing a physical package; this report alone grants no execution']};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){if(process.argv[2]!=='--discover-offline')throw Error('PGCPU1_PREFIX_EXPLICIT_MODE');const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');process.stdout.write(JSON.stringify(discoverPgCpu1CapturePrelude(repo),null,2)+'\n');}
