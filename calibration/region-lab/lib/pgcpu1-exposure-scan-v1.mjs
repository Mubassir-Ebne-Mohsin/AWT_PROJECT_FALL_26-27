/** Fixed-scope read-only discovery. No shell, native process, SQL or activation. */
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {EXPOSURE_ROOTS,EXPOSURE_SELF_OUTPUT,extractExposureEvents,classifyExposureRecord,buildExposureAudit,exposureCandidates} from './pgcpu1-exposure-core-v1.mjs';
const check=(v,c)=>{if(!v)throw Error(`PGCPU1_EXPOSURE_SCAN_${c}`);};
const secret=p=>/(^|[\\/])\.env(?:[.\\/]|$)/i.test(p);
const planOnly=doc=>Array.isArray(doc)&&doc.length>0&&doc.every(c=>c&&typeof c==='object'&&typeof c.cellId==='string'&&Object.keys(c).every(k=>['cellId','seed','rps','repetition','roots'].includes(k))&&Array.isArray(c.roots)&&c.roots.every(r=>r&&Number.isFinite(r.scheduledMs)&&Object.keys(r).every(k=>['id','scheduledMs','cohort'].includes(k))));
const rank={exposed:4,'registered-attempt':3,unclassified:2,engineering:1,declaration:0};
const key=p=>p.replaceAll('\\','/');
function hashFile(file,io){const h=createHash('sha256'),buffer=Buffer.alloc(524288),fd=io.openSync(file,'r');try{let n;while((n=io.readSync(fd,buffer,0,buffer.length,null))>0)h.update(buffer.subarray(0,n));}finally{io.closeSync(fd);}return h.digest('hex');}
export function scanPgCpu1Exposure(root,{io=fs}={}){
 const repository=io.realpathSync(root),issues=[],files=[],excluded=[],records=[],refs=[],declarationRefs=[],byPath=new Map();let totalJsonBytes=0,methodBytes=null;
 const absolute=p=>path.resolve(repository,p),relative=p=>key(path.relative(repository,p));
 const inScope=p=>EXPOSURE_ROOTS.some(r=>p===r||p.startsWith(r+'/'));
 function walk(dir){let entries;try{entries=io.readdirSync(dir,{withFileTypes:true});}catch(e){issues.push({path:relative(dir),reason:'DIRECTORY_UNREADABLE'});return;}
  for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))){const p=path.join(dir,entry.name),rel=relative(p);
   if(secret(rel)){excluded.push({path:rel,reason:'PROTECTED_ENVIRONMENT_PATH_NO_READ'});continue;}
   if(rel===EXPOSURE_SELF_OUTPUT||rel.startsWith(EXPOSURE_SELF_OUTPUT+'/')){excluded.push({path:rel,reason:'AUDIT_SELF_OUTPUT'});continue;}
   if(['.git','node_modules'].includes(entry.name)){excluded.push({path:rel,reason:'OUTSIDE_EVIDENCE_POLICY'});continue;}
   if(entry.isSymbolicLink()){issues.push({path:rel,reason:'SYMLINK_NOT_FOLLOWED'});continue;}
   if(entry.isDirectory()){walk(p);continue;}if(!entry.isFile()){issues.push({path:rel,reason:'UNSUPPORTED_FILE_TYPE'});continue;}
   if(files.length>=20000){issues.push({path:rel,reason:'FILE_COUNT_CAP'});return;}
   let stat;try{stat=io.statSync(p);}catch{issues.push({path:rel,reason:'FILE_STAT_UNREADABLE'});continue;}const row={path:rel,bytes:stat.size,sha256:null,kind:/\.(json|jsonl|ndjson)$/i.test(entry.name)?'json-evidence':'opaque'};files.push(row);if(byPath.has(rel.toLowerCase())){issues.push({path:rel,reason:'CASE_ALIAS'});continue;}byPath.set(rel.toLowerCase(),row);
   if(row.kind!=='json-evidence')continue;if(Number.isSafeInteger(stat.nlink)&&stat.nlink>1){issues.push({path:rel,reason:'HARDLINK_NOT_READ'});continue;}
   try{
    check(key(io.realpathSync(p)).toLowerCase()===key(p).toLowerCase()&&!secret(io.realpathSync(p)),'CANONICAL_PATH');row.sha256=hashFile(p,io);totalJsonBytes+=stat.size;
    check(stat.size<=256*1024*1024&&totalJsonBytes<=32*1024*1024*1024,'JSON_BYTE_CAP');const data=io.readFileSync(p);check(createHash('sha256').update(data).digest('hex')===row.sha256,'CHANGED_DURING_READ');if(rel==='calibration/region-lab/m4-postgres-cpu1-method.proposed.json')methodBytes=data;const text=data.toString('utf8');const docs=/\.(jsonl|ndjson)$/i.test(p)?text.split(/\r?\n/).filter(x=>x.trim()).map(x=>JSON.parse(x)):[JSON.parse(text)];
    check(docs.length<=100000,'JSONL_RECORD_CAP');const events=[];let classification=null;
    for(let i=0;i<docs.length;i++){const doc=docs[i],extracted=extractExposureEvents(doc,rel),c=classifyExposureRecord(rel,doc);events.push(...extracted.events.map(e=>({...e,recordClass:c,pointer:(docs.length>1?`@line${i+1}`:'')+e.pointer})));check(events.length<=100000,'FILE_EVENT_CAP');issues.push(...extracted.issues.map(e=>({path:rel,...e})));if(classification===null||rank[c]>rank[classification])classification=c;
     if(path.basename(p).toLowerCase()==='manifest.json'&&Object.hasOwn(doc??{},'files')){check(doc.files&&typeof doc.files==='object'&&!Array.isArray(doc.files),'MANIFEST_FILES_SCHEMA');for(const [file,entry]of Object.entries(doc.files)){const metadata=entry&&typeof entry==='object'&&!Array.isArray(entry),sha256=metadata?entry.sha256:entry;check(!metadata||(Number.isSafeInteger(entry.bytes)&&entry.bytes>=0&&Object.keys(entry).every(k=>['bytes','sha256'].includes(k))),'MANIFEST_REFERENCE_SCHEMA');check(typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256),'MANIFEST_REFERENCE_SCHEMA');refs.push({manifest:rel,file,sha256,...(metadata?{bytes:entry.bytes}:{})});events.push({kind:'artifactSha256',value:sha256,recordClass:c,pointer:'@manifest-file/'+file},...extractExposureEvents({},file).events.map(e=>({...e,recordClass:c,pointer:'@manifest-file/'+file+e.pointer})));}}
     if(c==='declaration'&&Array.isArray(doc?.inputs))for(const f of doc.inputs)if(f.role==='plans'&&typeof f.path==='string'&&/^[a-f0-9]{64}$/.test(f.sha256))declarationRefs.push({declaration:rel,path:f.path,sha256:f.sha256});
    }
    records.push({path:rel,sha256:row.sha256,bytes:row.bytes,classification:classification??classifyExposureRecord(rel,null),planOnly:docs.length===1&&planOnly(docs[0]),events});
   }catch(e){issues.push({path:rel,reason:e.message.startsWith('PGCPU1_')?e.message:'UNPARSED_OR_UNREADABLE_JSON'});}
  }
 }
 for(const r of EXPOSURE_ROOTS){const p=absolute(r);if(!io.existsSync(p)){issues.push({path:r,reason:'REQUIRED_ROOT_MISSING'});continue;}if(relative(io.realpathSync(p)).toLowerCase()!==r.toLowerCase()){issues.push({path:r,reason:'ROOT_LINK'});continue;}walk(p);}
 const recordsByPath=new Map(records.map(r=>[r.path.toLowerCase(),r]));
 for(const ref of declarationRefs){const p=relative(absolute(ref.path)),record=recordsByPath.get(p.toLowerCase());if(!record){issues.push({path:ref.declaration,file:ref.path,reason:'DECLARED_PLAN_MISSING'});continue;}if(record.sha256!==ref.sha256){issues.push({path:ref.declaration,file:ref.path,reason:'DECLARED_PLAN_HASH'});continue;}if(record?.classification==='unclassified'&&record.planOnly===true&&record.sha256===ref.sha256){record.classification='declaration';record.events=record.events.map(e=>e.recordClass==='unclassified'?{...e,recordClass:'declaration'}:e);record.declaredBy=ref.declaration;}}
 const referenceChecks=[];
 for(const ref of refs){try{check(typeof ref.file==='string'&&!secret(ref.file),'REFERENCE_PATH');const p=path.resolve(path.dirname(absolute(ref.manifest)),ref.file),rel=relative(p);check(inScope(rel)&&!secret(rel),'REFERENCE_SCOPE');const row=byPath.get(rel.toLowerCase());check(row,'REFERENCE_MISSING');const refStat=io.statSync(p);check(!Number.isSafeInteger(refStat.nlink)||refStat.nlink<=1,'REFERENCE_HARDLINK');check(!secret(io.realpathSync(p))&&relative(io.realpathSync(p)).toLowerCase()===rel.toLowerCase(),'REFERENCE_CANONICAL');if(!row.sha256)row.sha256=hashFile(p,io);check(row.sha256===ref.sha256,'REFERENCE_HASH');check(ref.bytes===undefined||row.bytes===ref.bytes,'REFERENCE_BYTES');referenceChecks.push({...ref,resolved:rel,valid:true});}catch(e){issues.push({path:ref.manifest,file:ref.file,reason:e.message});referenceChecks.push({...ref,valid:false});}}
 check(Buffer.isBuffer(methodBytes),'METHOD_UNAVAILABLE');
 const scope={roots:[...EXPOSURE_ROOTS],selfOutput:EXPOSURE_SELF_OUTPUT,recordTypes:['json','jsonl','ndjson'],nonJsonPolicy:'Catalogued by path/size; hashed when referenced by a saved manifest. No unreferenced opaque content is claimed parsed.',externalObservationCoverage:false};
 const result=buildExposureAudit({records,issues,candidates:exposureCandidates(methodBytes),scope});
 const toolSources=io===fs?[fileURLToPath(import.meta.url),...['./pgcpu1-exposure-core-v1.mjs','./pgcpu1-spec-v1.mjs','./pgcpu1-qualification-review-binding-v1.mjs','./collector.mjs','./pgcpu1-analysis-files-v1.mjs','../pgcpu1-exposure-audit-v1.mjs'].map(p=>fileURLToPath(new URL(p,import.meta.url))),process.execPath].map(p=>({path:p,sha256:hashFile(p,fs)})):[];
 return {...result,toolSources,origin:io===fs?'local-filesystem-audit':'injected-engineering-audit',files:files.sort((a,b)=>a.path.localeCompare(b.path)),recordCatalogue:records,excluded,referenceChecks,totalJsonBytes,inputInventorySha256:createHash('sha256').update(JSON.stringify(files)).digest('hex'),scopeComplete:issues.length===0,corpusCoverage:'Explicit fixed local JSON record universe, not all files or external observations'};
}
/** Addition/deletion/change detection re-enumerates the fixed roots. The audit
 * output directory is excluded by the same fixed policy on both passes. */
export function verifyPgCpu1ExposureSnapshot(root,report,options){
 const current=scanPgCpu1Exposure(root,options);return {stable:current.inputInventorySha256===report.inputInventorySha256&&JSON.stringify(current.issues)===JSON.stringify(report.issues)&&JSON.stringify(current.toolSources)===JSON.stringify(report.toolSources)&&current.status===report.status&&JSON.stringify(current.candidates)===JSON.stringify(report.candidates),previousInventorySha256:report.inputInventorySha256,currentInventorySha256:current.inputInventorySha256,issues:current.issues,physicalExecuted:false};
}
