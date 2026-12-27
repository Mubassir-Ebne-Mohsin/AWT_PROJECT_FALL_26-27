import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {hash} from './retention.mjs';
export const ROOT=fs.realpathSync(fileURLToPath(new URL('../../../../',import.meta.url)));
export const RUN='docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z';
export const AUDIT='docs/audit/region-lab-service-variability-diagnostics-r1';
export function check(ok,code){if(!ok)throw Error(code);}
export function shaFile(file){const fd=fs.openSync(file,'r'),buffer=Buffer.alloc(65536),h=createHash('sha256');try{let n;while((n=fs.readSync(fd,buffer,0,buffer.length,null)))h.update(buffer.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd);}}
export function readJson(file){check(fs.statSync(file).size<=32*1024*1024,'JSON_BUDGET');return JSON.parse(fs.readFileSync(file,'utf8'));}
export function verifyPreservation(){const manifest=readJson(new URL('./baseline.json',import.meta.url));for(const e of manifest.files){check(!path.win32.isAbsolute(e.path)&&!e.path.split('/').includes('..')&&!/(^|\/)\.env(?:\.|$)/.test(e.path),'PROTECTED_PATH');const file=path.resolve(ROOT,e.path);check(fs.realpathSync(file)===file&&shaFile(file)===e.sha256,'PROTECTED_HASH:'+e.path);}for(const e of manifest.external)check(shaFile(e.path)===e.sha256,'EXTERNAL_PIN');return{files:manifest.files.length,external:manifest.external.length,baselineHash:shaFile(new URL('./baseline.json',import.meta.url)),allMatched:true};}
export function verifySelf(){const pins=readJson(new URL('./source-pins.json',import.meta.url));for(const e of pins.files){check(/^[a-zA-Z0-9.-]+$/.test(e.path),'SELF_PATH');check(shaFile(new URL('./'+e.path,import.meta.url))===e.sha256,'SELF_HASH:'+e.path);}return shaFile(new URL('./source-pins.json',import.meta.url));}
export function dependencySnapshot(){const require=createRequire(path.join(ROOT,'nest-boilerplate/nest-boilerplate/package.json'));return Object.keys(require.cache).filter(p=>p.includes('node_modules')).sort().map(p=>{check(!/(^|[\\/])\.env(?:\.|$)/.test(p),'DEPENDENCY_ENV_FORBIDDEN');return{path:path.relative(ROOT,p).split(path.sep).join('/'),sha256:shaFile(p)};});}
export function verifyReport(report){const {reportHash,...body}=report;check(hash(body)===reportHash&&reportHash==='d7677df56e18e2796005ec6be6e5c23e9b64146a0d380fe8e5949b7aa0a0a87a','HISTORICAL_REPORT_HASH');check(report.numericalAccepted===false&&report.releaseAccepted===false&&report.productionCalibrated===false,'HISTORICAL_DECISION');}
export class ArtifactWriter{
 constructor(root,maxBytes){this.root=root;this.maxBytes=maxBytes;this.bytes=0;this.files=[];check(!fs.existsSync(root),'OUTPUT_EXISTS');const parent=path.dirname(root);check(fs.existsSync(parent),'OUTPUT_PARENT');let p=parent;for(;;){check(!fs.lstatSync(p).isSymbolicLink(),'OUTPUT_REPARSE');const next=path.dirname(p);if(next===p)break;p=next;}fs.mkdirSync(root);}
 save(name,value){check(/^[a-zA-Z0-9._-]+\.json$/.test(name),'ARTIFACT_NAME');const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');check(bytes.length<=3*1024*1024&&this.bytes+bytes.length<=this.maxBytes,'ARTIFACT_BUDGET');const file=path.join(this.root,name),fd=fs.openSync(file,'wx');try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}this.bytes+=bytes.length;this.files.push({path:name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});return name;}
}
