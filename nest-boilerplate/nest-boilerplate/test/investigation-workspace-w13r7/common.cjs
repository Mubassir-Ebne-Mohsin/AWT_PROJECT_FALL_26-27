'use strict';
// Sanitize only this Node child; never alter the owner PowerShell or read secret values.
const retainedEnvironmentNames=new Set(['SYSTEMROOT','WINDIR','PATH','PATHEXT','COMSPEC','TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE','NODE_TEST_CONTEXT']);
function sanitizeEnvObject(envObj){for(const key of Object.keys(envObj))if(!retainedEnvironmentNames.has(key.toUpperCase()))delete envObj[key];return envObj;}
sanitizeEnvObject(process.env);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'../../../..'),backend=path.join(root,'nest-boilerplate/nest-boilerplate'),web=path.join(root,'web'),audit=path.join(root,'docs/audit/ai-investigation-workspace-w13r7-20261220');
const req=createRequire(path.join(backend,'package.json')),webReq=createRequire(path.join(web,'package.json'));
const RUN='investigation-workspace-w13r7-20261220-screen1';
const SCOPE='AI_INVESTIGATION_WORKSPACE_W13R7';
const W13_AUDIT=path.join(root,'docs/audit/ai-investigation-workspace-w13-20261220');
const W13_RUN='investigation-workspace-w13-20261220-screen1';
const W13_BUILD_RUN=path.join(W13_AUDIT,'runs',W13_RUN);
const W13_PACKET_SHA256='bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74';
const W13_BUILD_MANIFEST_SHA256='2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06';
const W13_BUILD_EVIDENCE_SHA256='54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462';
const W13R6_AUDIT=path.join(root,'docs/audit/ai-investigation-workspace-w13r6-20261220');
const W13R6_PACKET_SHA256='57489aaa5728f63cd7af5b9e262527b11d94cfd1ad839d240759de7e8ab48d48';
const REHEARSAL_MINIMUM_MIB=768;
const PORTS=Object.freeze({web:55447,api:55448,postgres:55449,redis:55450});
const REDIS='redis:7-alpine@sha256:858f009f9709ce576febc734aa78b8f6d624b82571f9ddb6bda4377c833b3499';
const runtime=path.join(backend,'test/investigation-qualification-i2-r3/_runtime_i2_v4');
const pgClusterRoot=()=>path.join(fs.realpathSync(os.tmpdir()),'stressforge-'+RUN);
const pgDataDir=()=>path.join(pgClusterRoot(),'data');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
function write(file,data){fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'});}
function inside(parent,file){const r=path.relative(parent,file);return !!r&&!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r);}
function sourceAllowed(rel){const parts=rel.replaceAll('\\','/').split('/');return parts.every(n=>n&&!['.','..','node_modules','.git','.next','.next-audit','.next-audit-dev'].includes(n)&&!/^\.env(?:\.|$)/i.test(n))&&(/^(src|public)\//.test(rel)||['package.json','pnpm-lock.yaml','next.config.ts','next-env.d.ts','tsconfig.json','eslint.config.mjs','postcss.config.mjs'].includes(rel));}
async function hash(file){const h=crypto.createHash('sha256');for await(const b of fs.createReadStream(file,{highWaterMark:65536}))h.update(b);return h.digest('hex');}
async function verify(pins,hashFile=hash){for(let i=0;i<pins.length;i+=8)await Promise.all(pins.slice(i,i+8).map(async pin=>{const file=path.isAbsolute(pin.path)?pin.path:path.join(root,pin.path);assert.equal(await hashFile(file),pin.sha256,'PIN_MISMATCH:'+pin.path);}));}
function walk(dir,{links=false}={}){const files=[];function visit(base){for(const e of fs.readdirSync(base,{withFileTypes:true})){if(/^\.env(?:\.|$)/i.test(e.name))continue;const file=path.join(base,e.name);if(e.isSymbolicLink()){if(!links)throw Error('UNDECLARED_LINK:'+file);continue;}if(e.isDirectory())visit(file);else if(e.isFile())files.push(file);else throw Error('SPECIAL_FILE:'+file);}}visit(dir);return files.sort();}
function safeEnvironment(extra={}){const env={};for(const name of ['SystemRoot','WINDIR','PATH','PATHEXT','COMSPEC','TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE'])if(process.env[name])env[name]=process.env[name];return {...env,NEXT_TELEMETRY_DISABLED:'1',CI:'1',...extra};}
function runtimeEnvironment(dir){return safeEnvironment({NODE_ENV:'development',DB_HOST:'127.0.0.1',DB_PORT:String(PORTS.postgres),DB_USER:'sf_iw13r7_fixture',DB_PASSWORD:'fixture-only',DB_DATABASE:'sf_iw13r7_fixture',REDIS_HOST:'127.0.0.1',REDIS_PORT:String(PORTS.redis),JWT_ACCESS_SECRET:'iw13r7-fixture-access-secret-0123456789abcdef',JWT_REFRESH_SECRET:'iw13r7-fixture-refresh-secret-0123456789abcdef',PORT:String(PORTS.api),FRONTEND_URL:'http://127.0.0.1:'+PORTS.web,CORS_ORIGINS:'http://127.0.0.1:'+PORTS.web,AI_ENABLED:'true',AI_INVESTIGATION_ENABLED:'true',AI_EXPLANATIONS:'false',AI_FEATURES:'',MAIL_ENABLED:'false',GOOGLE_AUTH_ENABLED:'false',GITHUB_AUTH_ENABLED:'false',REGION_LAB_DISPATCH_ENABLED:'false',SF_IW13R7_RUN:dir});}
function ownedRun(dir){const resolved=path.resolve(dir);assert.equal(resolved,path.join(audit,'runs',RUN),'EXACT_RUN_REQUIRED');const marker=read(path.join(resolved,'ownership.json'));assert.equal(marker.runId,RUN);assert.equal(marker.scope,SCOPE);assert.equal(fs.lstatSync(resolved).isSymbolicLink(),false);return resolved;}
function browserPolicy(url,method){const u=new URL(url);if(!['http://127.0.0.1:'+PORTS.web,'http://127.0.0.1:'+PORTS.api].includes(u.origin))return {allowed:false,reason:'EXTERNAL'};const route=u.pathname.replace(/\/$/,'');if(method==='POST'&&(route==='/v1/ai/investigation-model/requests'||route.startsWith('/v1/ai/tasks/')||route==='/v1/ai/jobs'))return {allowed:false,reason:'MODEL_POST'};return {allowed:true};}
function redisName(){return 'stressforge-iw13r7-20261220-screen1-redis';}
function redisCreateArgs(){return ['create','--name',redisName(),'--label','sf.iw13r7.run='+RUN,'--label','sf.iw13r7.scope='+SCOPE,'--pull=never','--memory=64m','--memory-swap=64m','--pids-limit=32','--cpus=1','--read-only','--tmpfs','/data:rw,size=16m','-p','127.0.0.1:'+PORTS.redis+':6379',REDIS,'redis-server','--save','','--appendonly','no','--maxmemory','32mb','--maxmemory-policy','noeviction'];}
function verifyRedis(info){assert.equal(info.Name,'/'+redisName());assert.equal(info.Config.Labels['sf.iw13r7.run'],RUN);assert.equal(info.Config.Labels['sf.iw13r7.scope'],SCOPE);assert.equal(info.Config.Image,REDIS);assert.match(info.Id,/^[a-f0-9]{64}$/);return info.Id;}
function validateApproval(a,sha,runId=RUN){assert.equal(a.authorized,true,'OWNER_AUTHORIZATION_REQUIRED');assert.equal(a.packetSha256,sha);assert.equal(a.runId,runId);assert.equal(a.attemptsAuthorized,1);assert.equal(a.liveModelCallsAuthorized,false);return a;}
function safeFailure(e){return {name:e?.name||'Error',code:e?.code||null,frames:String(e?.stack||'').split(/\r?\n/).slice(1,9)};}
function enforceOfflineBackend(){const Module=require('node:module'),load=Module._load;Module._load=function(name,...args){if(name==='dotenv')return {config:()=>({parsed:{}})};if(/^(typescript|ts-node|@swc\/core)(\/|$)/.test(name))throw Error('RUNTIME_COMPILER_FORBIDDEN');return load.call(this,name,...args);};const net=require('node:net'),connect=net.Socket.prototype.connect;net.Socket.prototype.connect=function(...args){let first=args[0];if(Array.isArray(first))first=first[0];const o=typeof first==='object'?first:{port:first,host:typeof args[1]==='string'?args[1]:undefined};assert.ok(!o.path&&Object.values(PORTS).includes(Number(o.port))&&['127.0.0.1','localhost','::1'].includes(o.host||'127.0.0.1'),'NON_FIXTURE_SOCKET_REFUSED');return connect.apply(this,args);};globalThis.fetch=async()=>{throw Error('LIVE_MODEL_AND_EXTERNAL_FETCH_DISABLED');};req('reflect-metadata');}
module.exports={sanitizeEnvObject,pgClusterRoot,pgDataDir,root,backend,web,audit,req,webReq,RUN,SCOPE,W13_AUDIT,W13_RUN,W13_BUILD_RUN,W13_PACKET_SHA256,W13_BUILD_MANIFEST_SHA256,W13_BUILD_EVIDENCE_SHA256,W13R6_AUDIT,W13R6_PACKET_SHA256,REHEARSAL_MINIMUM_MIB,PORTS,REDIS,runtime,read,write,inside,sourceAllowed,hash,verify,walk,safeEnvironment,runtimeEnvironment,ownedRun,browserPolicy,redisName,redisCreateArgs,verifyRedis,validateApproval,safeFailure,enforceOfflineBackend};
