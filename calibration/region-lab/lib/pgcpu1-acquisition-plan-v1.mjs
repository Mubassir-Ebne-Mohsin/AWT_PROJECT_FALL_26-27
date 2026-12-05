/** Data-only acquisition plan and canonical DTOs. No I/O or execution authority. */
import {createHash} from 'node:crypto';
export const PGCPU1_ACQUISITION_METHOD_SHA256='127c496bef86709cd47ebe6484340bad46f412dd0558a355bf4c784b6df3f589';
const plans=new WeakMap();
export const acquisitionHash=b=>createHash('sha256').update(b).digest('hex');
export function demand(v,c){if(!v)throw Error('PGCPU1_ACQUISITION_'+c);}
export const isHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export const isId=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,127}$/.test(s);
export const isTime=t=>Number.isFinite(t)&&t>=0&&t<=1e9;
export const pathKey=p=>p.replaceAll('\\','/').toLowerCase();
export const isPath=p=>typeof p==='string'&&p.length<=2048&&/^[a-z]:[\\/]/i.test(p)&&!/[\0\r\n]/.test(p)&&!p.slice(2).includes(':')&&!p.split(/[\\/]/).slice(1).some(s=>!s||/[. ]$/.test(s))&&!/(^|[\\/])(?:\.env(?:[.\\/]|$)|\.{1,2}(?:[\\/]|$))/i.test(p);
export function fields(o,keys){demand(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&Object.keys(o).every(k=>keys.includes(k)),'FIELDS');}
function canonical(x,depth=0){demand(depth<=32,'JSON_DEPTH');if(Array.isArray(x)){demand(x.length<=8192,'JSON_ARRAY');return '['+x.map(v=>canonical(v,depth+1)).join(',')+']';}if(x&&typeof x==='object'){demand(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null,'JSON_OBJECT');return '{'+Object.keys(x).sort().map(k=>{demand(!['__proto__','constructor','prototype'].includes(k),'JSON_KEY');const d=Object.getOwnPropertyDescriptor(x,k);demand(d&&'value'in d,'JSON_ACCESSOR');return JSON.stringify(k)+':'+canonical(d.value,depth+1);}).join(',')+'}';}demand(x===null||typeof x==='boolean'||typeof x==='string'&&x.length<=4096||typeof x==='number'&&Number.isFinite(x),'JSON_VALUE');return JSON.stringify(x);}
export const encodeAcquisitionDto=x=>Buffer.from(canonical(x)+'\n');
export function decodeAcquisitionDto(bytes,cap=16384){demand(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=cap,'DTO_BYTES');let x;try{x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('PGCPU1_ACQUISITION_JSON');}demand(encodeAcquisitionDto(x).equals(bytes),'CANONICAL_JSON');return x;}
export function qpc(s){demand(typeof s==='string'&&/^(0|[1-9][0-9]{0,18})$/.test(s)&&BigInt(s)<=9223372036854775807n,'QPC');return BigInt(s);}
export function validateContext(c){fields(c,['runId','cellId','generation','scopeToken','sessionId']);demand(['runId','cellId','generation'].every(k=>isId(c[k]))&&/^[a-f0-9]{32}$/.test(c.scopeToken)&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(c.sessionId),'CONTEXT');}
export function sameContext(a,b){return ['runId','cellId','generation','scopeToken','sessionId'].every(k=>a?.[k]===b?.[k]);}
const text=s=>typeof s==='string'&&s.length>0&&s.length<=128&&!/[\0\r\n]/.test(s);
export function validateIdentity(i){fields(i,['pid','creationFileTime','nonce','imageSha256','imageFileId','containerId','handleLeaseId']);demand(Number.isSafeInteger(i.pid)&&i.pid>0&&typeof i.creationFileTime==='string'&&/^[1-9][0-9]{0,19}$/.test(i.creationFileTime)&&BigInt(i.creationFileTime)<=18446744073709551615n&&[i.nonce,i.imageFileId,i.containerId,i.handleLeaseId].every(text)&&isHash(i.imageSha256),'IDENTITY');}
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
const profileRoles=Object.freeze({initdb:'native-control','pgctl-start':'native-control',createdb:'native-control','power-helper':'power-helper','emergency-stop':'emergency-control','safety-control':'native-control'});
export function compilePgCpu1AcquisitionPlan({proposalBytes,planBytes}){
 demand(Buffer.isBuffer(proposalBytes)&&proposalBytes.length<=128*1024&&acquisitionHash(proposalBytes)===PGCPU1_ACQUISITION_METHOD_SHA256,'METHOD_PIN');const p=decodeAcquisitionDto(planBytes,512*1024);
 fields(p,['format','context','packageSha256','schemaSha256','ownedRoot','broker','profiles','postgresImage','cluster']);demand(p.format==='pgcpu1-acquisition-plan-v1'&&isHash(p.packageSha256)&&isHash(p.schemaSha256)&&isPath(p.ownedRoot),'PLAN');validateContext(p.context);validateIdentity(p.broker);
 demand(Array.isArray(p.profiles)&&p.profiles.length===6&&new Set(p.profiles.map(x=>x.id)).size===6,'PROFILES');
 for(const x of p.profiles){fields(x,['id','path','sha256','bytes','imageFileId','argumentsSha256','dependenciesSha256','maxInstances']);demand(Object.hasOwn(profileRoles,x.id)&&isPath(x.path)&&isHash(x.sha256)&&Number.isSafeInteger(x.bytes)&&x.bytes>0&&x.bytes<=134217728&&text(x.imageFileId)&&isHash(x.argumentsSha256)&&isHash(x.dependenciesSha256)&&Number.isSafeInteger(x.maxInstances)&&x.maxInstances>0&&x.maxInstances<=1024,'PROFILE');if(!['power-helper','safety-control'].includes(x.id))demand(x.maxInstances===1,'SINGLE_PROFILE');}
 const tool=p.profiles.find(x=>x.id==='pgctl-start'),emergency=p.profiles.find(x=>x.id==='emergency-stop');demand(emergency.sha256===tool.sha256&&pathKey(emergency.path).startsWith(pathKey(p.ownedRoot)+'/')&&pathKey(emergency.path)!==pathKey(tool.path),'EMERGENCY_COPY');
 fields(p.postgresImage,['path','sha256','bytes','imageFileId']);demand(isPath(p.postgresImage.path)&&isHash(p.postgresImage.sha256)&&Number.isSafeInteger(p.postgresImage.bytes)&&p.postgresImage.bytes>0&&p.postgresImage.bytes<=134217728&&text(p.postgresImage.imageFileId),'POSTGRES_IMAGE');
 fields(p.cluster,['key','dataDir','markerSha256']);demand(isId(p.cluster.key)&&isPath(p.cluster.dataDir)&&pathKey(p.cluster.dataDir).startsWith(pathKey(p.ownedRoot)+'/')&&isHash(p.cluster.markerSha256),'CLUSTER');
 const state=freeze({...p,profiles:p.profiles.map(x=>({...x,role:profileRoles[x.id]})),methodSha256:PGCPU1_ACQUISITION_METHOD_SHA256,planSha256:acquisitionHash(planBytes)}),token=Object.freeze({format:'pgcpu1-private-acquisition-plan-v1',planSha256:state.planSha256,methodSha256:state.methodSha256,executionAuthorized:false,physicalOriginVerified:false});plans.set(token,state);return token;
}
export function inspectAcquisitionPlan(token){const p=plans.get(token);demand(p,'PRIVATE_PLAN');return p;}
