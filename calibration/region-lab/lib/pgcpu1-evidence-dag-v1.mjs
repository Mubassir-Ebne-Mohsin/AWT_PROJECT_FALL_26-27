import {gzipSync,gunzipSync} from 'node:zlib';
/** Lossless content-addressed evidence. Bounded storage and expansion; no executable recipes. */
import {acquisitionHash as hash} from './pgcpu1-acquisition-plan-v1.mjs';
const STORED=16777216,EXPANDED=67108864,NODES=131072;
const check=(v,c)=>{if(!v)throw Error('PGCPU1_EVIDENCE_DAG_'+c);};
const bytes=x=>Buffer.byteLength(JSON.stringify(x));
export function encodeEvidenceDagV1(value){
 const nodes=[],seen=new Map(),memo=new WeakMap();let expanded=0,visits=0;
 const visit=(v,depth=0)=>{
  check(depth<=40&&++visits<=262144,'DEPTH_OR_WORK');if(v&&typeof v==='object'&&memo.has(v))return memo.get(v);let row;
  if(v===null||['boolean','number','string'].includes(typeof v)){check(typeof v!=='number'||Number.isFinite(v),'NUMBER');row=['scalar',v];}
  else if(Array.isArray(v))row=['array',v.map(x=>visit(x,depth+1))];
  else{
   check(v&&Object.getPrototypeOf(v)===Object.prototype,'OBJECT');
   if(v.type==='Buffer'&&Array.isArray(v.data)&&Object.keys(v).length===2){check(v.data.length<=STORED&&v.data.every(x=>Number.isInteger(x)&&x>=0&&x<=255),'BUFFER');row=['node-buffer',Buffer.from(v.data).toString('base64')];}
   else row=['object',Object.entries(v).map(([k,x])=>{check(!['__proto__','constructor','prototype'].includes(k),'KEY');return [k,visit(x,depth+1)];})];
  }
  const text=JSON.stringify(row),id=hash(Buffer.from(text));
  if(!seen.has(id)){check(nodes.length<NODES,'NODE_CAP');expanded+=Buffer.byteLength(text);check(expanded<=STORED,'UNIQUE_BUDGET');seen.set(id,true);nodes.push([id,row]);}
  if(v&&typeof v==='object')memo.set(v,id);return id;
 };
 const root=visit(value),plain=Buffer.from(JSON.stringify({format:'pgcpu1-evidence-dag-v1',root,nodes})+'\n');check(plain.length<=STORED*2,'DAG_BUDGET');
 const compressed=gzipSync(plain,{level:6}),out=Buffer.from(JSON.stringify({format:'pgcpu1-evidence-dag-gzip-v1',plainBytes:plain.length,plainSha256:hash(plain),chunks:compressed.toString('base64').match(/.{1,4096}/g)??[]})+'\n');check(out.length<=STORED,'STORED_BUDGET');
 // Apply the same expansion checks before claiming a writable evidence record.
 decodeEvidenceDagV1(out);return out;
}
export function decodeEvidenceDagV1(buffer){
 check(Buffer.isBuffer(buffer)&&buffer.length>0&&buffer.length<=STORED,'STORED_BUDGET');
 let p=JSON.parse(buffer);
 if(p.format==='pgcpu1-evidence-dag-gzip-v1'){
  check(Number.isSafeInteger(p.plainBytes)&&p.plainBytes>0&&p.plainBytes<=STORED*2&&Array.isArray(p.chunks)&&p.chunks.length>0&&p.chunks.length<=8192&&p.chunks.every(x=>typeof x==='string'&&x.length>0&&x.length<=4096),'GZIP_HEADER');
  const text=p.chunks.join(''),compressed=Buffer.from(text,'base64');check(compressed.toString('base64')===text,'BASE64');
  const plain=gunzipSync(compressed,{maxOutputLength:STORED*2});check(plain.length===p.plainBytes&&hash(plain)===p.plainSha256,'GZIP_HASH');p=JSON.parse(plain);
 }
 check(p.format==='pgcpu1-evidence-dag-v1'&&typeof p.root==='string'&&Array.isArray(p.nodes)&&p.nodes.length>0&&p.nodes.length<=NODES,'FORMAT');
 const table=new Map();
 for(const entry of p.nodes){
  check(Array.isArray(entry)&&entry.length===2,'NODE');const [id,row]=entry;
  check(/^[a-f0-9]{64}$/.test(id)&&!table.has(id)&&Array.isArray(row)&&row.length===2&&hash(Buffer.from(JSON.stringify(row)))===id,'NODE_HASH');
  const [kind,data]=row;let value,size;
  const child=ref=>{const c=table.get(ref);check(c,'FORWARD_OR_MISSING_REF');return c;};
  if(kind==='scalar'){check(data===null||['string','boolean','number'].includes(typeof data)&&!(typeof data==='number'&&!Number.isFinite(data)),'SCALAR');value=data;size=bytes(data);}
  else if(kind==='node-buffer'){
   check(typeof data==='string'&&data.length<=Math.ceil(STORED/3)*4,'BUFFER_CAP');const b=Buffer.from(data,'base64');check(b.toString('base64')===data,'BASE64');value={type:'Buffer',data:[...b]};size=bytes(value);
  }else if(kind==='array'){
   check(Array.isArray(data)&&data.length<=NODES,'ARRAY');const rows=data.map(child);size=2+Math.max(0,rows.length-1)+rows.reduce((n,c)=>n+c.size,0);check(size<=EXPANDED,'EXPANSION');value=rows.map(c=>c.value);
  }else{
   check(kind==='object'&&Array.isArray(data)&&data.length<=8192,'OBJECT');value={};size=2;const used=new Set();
   for(const pair of data){check(Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&!['__proto__','constructor','prototype'].includes(pair[0])&&!used.has(pair[0]),'KEY');used.add(pair[0]);const c=child(pair[1]);size+=bytes(pair[0])+1+c.size+(used.size>1?1:0);check(size<=EXPANDED,'EXPANSION');value[pair[0]]=c.value;}
  }
  check(size<=EXPANDED,'EXPANSION');table.set(id,{value,size});
 }
 const root=table.get(p.root);check(root&&table.size===p.nodes.length,'ROOT');return root.value;
}
export function evidenceJsonRecipeV1(buffer){
 check(Buffer.isBuffer(buffer)&&buffer.length<=STORED,'SOURCE_BUDGET');const value=JSON.parse(buffer);
 check(Buffer.from(JSON.stringify(value)+'\n').equals(buffer),'SOURCE_SERIALIZATION');
 return {format:'pgcpu1-json-source-recipe-v1',sha256:hash(buffer),bytes:buffer.length,value};
}
export function verifyEvidenceJsonRecipeV1(recipe){
 check(recipe?.format==='pgcpu1-json-source-recipe-v1'&&Number.isSafeInteger(recipe.bytes)&&recipe.bytes>0&&recipe.bytes<=STORED,'RECIPE');
 const b=Buffer.from(JSON.stringify(recipe.value)+'\n');check(b.length===recipe.bytes&&hash(b)===recipe.sha256,'SOURCE_HASH');return b;
}
