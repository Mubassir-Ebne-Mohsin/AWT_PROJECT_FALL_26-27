/** Symmetric, bounded, data-only evidence codec. No getters, orphan nodes or executable recipes. */
import {gzipSync,gunzipSync} from 'node:zlib';
import {types} from 'node:util';
import {acquisitionHash as hash} from './pgcpu1-acquisition-plan-v1.mjs';
const STORED=16777216,EXPANDED=67108864,NODES=131072,DEPTH=40,WORK=262144;
const check=(v,c)=>{if(!v)throw Error('PGCPU1_EVIDENCE_DAG_V2_'+c);};
const bytes=x=>Buffer.byteLength(JSON.stringify(x));
const immutableJson=new WeakSet();
function freezeParsedJson(value){
 const pending=[[value,0]];let count=0;
 while(pending.length){const [v,depth]=pending.pop();check(depth<=DEPTH&&++count<=WORK,'SOURCE_DEPTH_OR_WORK');if(!v||typeof v!=='object')continue;Object.freeze(v);immutableJson.add(v);for(const child of Object.values(v))if(child&&typeof child==='object')pending.push([child,depth+1]);}
 return value;
}
const forbidden=k=>['__proto__','constructor','prototype'].includes(k);
function descriptors(value,array=false){
 check(value&&typeof value==='object'&&!types.isProxy(value)&&Object.getPrototypeOf(value)===(array?Array.prototype:Object.prototype),'OBJECT');
 const d=Object.getOwnPropertyDescriptors(value),keys=Reflect.ownKeys(d);
 for(const k of keys)check(typeof k==='string'&&!forbidden(k)&&Object.hasOwn(d[k],'value')&&(array&&k==='length'||d[k].enumerable),'ACCESSOR_OR_HIDDEN');
 if(array){const n=d.length.value;check(Number.isSafeInteger(n)&&n>=0&&n<=STORED&&keys.length===n+1,'DENSE_ARRAY');for(let i=0;i<n;i++)check(Object.hasOwn(d,String(i)),'DENSE_ARRAY');}
 return d;
}
const exact=(v,keys)=>{check(v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),'FIELDS');};

export function encodeEvidenceDagV2(value){
 const nodes=[],seen=new Map(),memo=new WeakMap(),active=new WeakSet();let uniqueBytes=0,visits=0;
 const visit=(v,depth=0)=>{
  check(depth<=DEPTH&&++visits<=WORK,'DEPTH_OR_WORK');let row;
  if(v===null||['boolean','number','string'].includes(typeof v)){check(typeof v!=='number'||Number.isFinite(v),'NUMBER');row=['scalar',v];}
  else{
   check(v&&typeof v==='object','OBJECT');check(!types.isProxy(v),'PROXY');if(memo.has(v))return memo.get(v);check(!active.has(v),'CYCLE');active.add(v);
   const array=Array.isArray(v),d=descriptors(v,array);
   if(array){check(d.length.value<=NODES,'ARRAY');row=['array',Array.from({length:d.length.value},(_,i)=>visit(d[String(i)].value,depth+1))];}
   else if(d.type?.value==='Buffer'&&Object.keys(d).length===2&&Object.hasOwn(d,'data')){
    const data=d.data.value,a=descriptors(data,true),n=a.length.value;check(n<=STORED,'BUFFER');const b=Buffer.alloc(n);
    for(let i=0;i<n;i++){const x=a[String(i)].value;check(Number.isInteger(x)&&x>=0&&x<=255,'BUFFER');b[i]=x;}
    row=['node-buffer',b.toString('base64')];
   }else row=['object',Object.keys(d).map(k=>[k,visit(d[k].value,depth+1)])];
   active.delete(v);
  }
  const text=JSON.stringify(row),id=hash(Buffer.from(text));
  if(!seen.has(id)){check(nodes.length<NODES,'NODE_CAP');uniqueBytes+=Buffer.byteLength(text);check(uniqueBytes<=STORED,'UNIQUE_BUDGET');seen.set(id,true);nodes.push([id,row]);}
  if(v&&typeof v==='object')memo.set(v,id);return id;
 };
 const root=visit(value),plain=Buffer.from(JSON.stringify({format:'pgcpu1-evidence-dag-v2',root,nodes})+'\n');check(plain.length<=STORED*2,'DAG_BUDGET');
 const compressed=gzipSync(plain,{level:6}),out=Buffer.from(JSON.stringify({format:'pgcpu1-evidence-dag-gzip-v2',plainBytes:plain.length,plainSha256:hash(plain),chunks:compressed.toString('base64').match(/.{1,4096}/g)??[]})+'\n');check(out.length<=STORED,'STORED_BUDGET');
 decodeEvidenceDagV2(out);return out;
}

export function decodeEvidenceDagV2(buffer){
 check(Buffer.isBuffer(buffer)&&buffer.length>0&&buffer.length<=STORED,'STORED_BUDGET');let p=JSON.parse(buffer);
 check(p&&typeof p==='object'&&!Array.isArray(p),'FORMAT');
 if(p.format==='pgcpu1-evidence-dag-gzip-v2'){
  exact(p,['format','plainBytes','plainSha256','chunks']);
  check(Number.isSafeInteger(p.plainBytes)&&p.plainBytes>0&&p.plainBytes<=STORED*2&&typeof p.plainSha256==='string'&&/^[a-f0-9]{64}$/.test(p.plainSha256)&&Array.isArray(p.chunks)&&p.chunks.length>0&&p.chunks.length<=8192&&p.chunks.every(x=>typeof x==='string'&&x.length>0&&x.length<=4096),'GZIP_HEADER');
  const text=p.chunks.join(''),compressed=Buffer.from(text,'base64');check(compressed.toString('base64')===text,'BASE64');
  const plain=gunzipSync(compressed,{maxOutputLength:STORED*2});check(plain.length===p.plainBytes&&hash(plain)===p.plainSha256,'GZIP_HASH');p=JSON.parse(plain);
 }
 exact(p,['format','root','nodes']);check(p.format==='pgcpu1-evidence-dag-v2'&&typeof p.root==='string'&&/^[a-f0-9]{64}$/.test(p.root)&&Array.isArray(p.nodes)&&p.nodes.length>0&&p.nodes.length<=NODES,'FORMAT');
 const table=new Map();let uniqueBytes=0;
 for(const entry of p.nodes){
  check(Array.isArray(entry)&&entry.length===2,'NODE');const [id,row]=entry;
  check(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)&&!table.has(id)&&Array.isArray(row)&&row.length===2,'NODE_HASH');
  const [shapeKind,shapeData]=row;
  if(shapeKind==='scalar')check(shapeData===null||['string','boolean','number'].includes(typeof shapeData),'SCALAR_SHAPE');
  else if(shapeKind==='node-buffer')check(typeof shapeData==='string','BUFFER_SHAPE');
  else if(shapeKind==='array')check(Array.isArray(shapeData)&&shapeData.length<=NODES&&shapeData.every(x=>typeof x==='string'),'ARRAY_SHAPE');
  else check(shapeKind==='object'&&Array.isArray(shapeData)&&shapeData.length<=8192&&shapeData.every(x=>Array.isArray(x)&&x.length===2&&x.every(v=>typeof v==='string')),'OBJECT_SHAPE');
  const wire=Buffer.from(JSON.stringify(row));uniqueBytes+=wire.length;check(uniqueBytes<=STORED,'UNIQUE_BUDGET');check(hash(wire)===id,'NODE_HASH');
  const [kind,data]=row;let value,size,depth=0,refs=[];
  const child=ref=>{check(typeof ref==='string','REF');const c=table.get(ref);check(c,'FORWARD_OR_MISSING_REF');refs.push(ref);return c;};
  if(kind==='scalar'){check(data===null||['string','boolean','number'].includes(typeof data)&&!(typeof data==='number'&&!Number.isFinite(data)),'SCALAR');value=data;size=bytes(data);}
  else if(kind==='node-buffer'){
   check(typeof data==='string'&&data.length<=Math.ceil(STORED/3)*4,'BUFFER_CAP');const b=Buffer.from(data,'base64');check(b.toString('base64')===data,'BASE64');
   size=bytes({type:'Buffer',data:[]})+Math.max(0,b.length-1);for(const x of b)size+=x<10?1:x<100?2:3;check(size<=EXPANDED,'EXPANSION');value={type:'Buffer',data:[...b]};
  }else if(kind==='array'){
   check(Array.isArray(data)&&data.length<=NODES,'ARRAY');const rows=data.map(child);depth=rows.length?1+rows.reduce((n,c)=>Math.max(n,c.depth),0):1;
   size=2+Math.max(0,rows.length-1)+rows.reduce((n,c)=>n+c.size,0);check(depth<=DEPTH,'DEPTH');check(size<=EXPANDED,'EXPANSION');value=rows.map(c=>c.value);
  }else{
   check(kind==='object'&&Array.isArray(data)&&data.length<=8192,'OBJECT');value={};size=2;const used=new Set();depth=1;
   for(const pair of data){check(Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&!forbidden(pair[0])&&!used.has(pair[0]),'KEY');used.add(pair[0]);const c=child(pair[1]);depth=Math.max(depth,c.depth+1);check(depth<=DEPTH,'DEPTH');size+=bytes(pair[0])+1+c.size+(used.size>1?1:0);check(size<=EXPANDED,'EXPANSION');value[pair[0]]=c.value;}
  }
  check(size<=EXPANDED&&depth<=DEPTH,'EXPANSION_OR_DEPTH');if(value&&typeof value==='object'){if(kind==='node-buffer')Object.freeze(value.data);Object.freeze(value);immutableJson.add(value);}table.set(id,{value,size,depth,refs});
 }
 const root=table.get(p.root);check(root,'ROOT');const reachable=new Set(),pending=[p.root];
 while(pending.length){const id=pending.pop();if(reachable.has(id))continue;reachable.add(id);for(const ref of table.get(id).refs)pending.push(ref);}
 check(reachable.size===table.size,'ORPHAN_NODES');return root.value;
}

export function evidenceJsonRecipeV2(buffer){
 check(Buffer.isBuffer(buffer)&&buffer.length<=STORED,'SOURCE_BUDGET');const value=freezeParsedJson(JSON.parse(buffer));check(Buffer.from(JSON.stringify(value)+'\n').equals(buffer),'SOURCE_SERIALIZATION');
 return {format:'pgcpu1-json-source-recipe-v2',sha256:hash(buffer),bytes:buffer.length,value};
}
export function verifyEvidenceJsonRecipeV2(recipe){
 const d=descriptors(recipe);check(d.format?.value==='pgcpu1-json-source-recipe-v2'&&Number.isSafeInteger(d.bytes?.value)&&d.bytes.value>0&&d.bytes.value<=STORED&&d.value,'RECIPE');
 check(!d.value.value||typeof d.value.value!=='object'||immutableJson.has(d.value.value),'UNVERIFIED_RECIPE_VALUE');
 const b=Buffer.from(JSON.stringify(d.value.value)+'\n');check(b.length===d.bytes.value&&hash(b)===d.sha256?.value,'SOURCE_HASH');return b;
}
