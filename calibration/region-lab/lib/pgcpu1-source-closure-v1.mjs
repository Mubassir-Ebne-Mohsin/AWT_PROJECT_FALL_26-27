import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_SOURCE_CLOSURE_${c}`);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const name=x=>typeof x==='string'&&x.length>0&&x.length<=1024&&!/[\0\r\n]/.test(x)&&!/(^|[\\/])\.env(?:[.\\/]|$)/i.test(x);
const bindings=new WeakSet();
/** The extractor/resolver is explicitly injected and must itself be pinned in
 * a future physical packet. This verifies a supplied graph against its output;
 * it is not a JavaScript sandbox or a claim of runtime dependency discovery. */
export function bindPgCpu1SourceClosure({manifestBytes,expectedSha256,readBytes,extractDependencies,runtime}){
  check((Buffer.isBuffer(manifestBytes)||typeof manifestBytes==='string')&&Buffer.byteLength(manifestBytes)<=1024*1024&&hash(expectedSha256)&&pgCpu1Hash(manifestBytes)===expectedSha256&&typeof readBytes==='function'&&typeof extractDependencies==='function','MANIFEST');
  const m=JSON.parse(manifestBytes.toString());check(m.format==='pgcpu1-source-closure-v1'&&m.runtime&&runtime&&Object.keys(m.runtime).length===5&&hash(m.runtime.nodeSha256)&&hash(m.runtime.helperSha256)&&['version','platform','arch'].every(k=>typeof m.runtime[k]==='string'&&m.runtime[k].length>0)&&Object.keys(m.runtime).every(k=>m.runtime[k]===runtime[k])&&Object.keys(runtime).length===5&&Array.isArray(m.files)&&m.files.length>0&&m.files.length<=512&&Array.isArray(m.roots)&&m.roots.length>=8&&m.roots.length<=16&&new Set(m.roots).size===m.roots.length,'SCHEMA');
  const byName=new Map();let total=0;
  for(const f of m.files){check(f&&name(f.path)&&!byName.has(f.path)&&hash(f.sha256)&&['source','binary'].includes(f.kind)&&Array.isArray(f.dependencies)&&new Set(f.dependencies).size===f.dependencies.length&&f.dependencies.every(name),'FILE');const bytes=readBytes(f.path);check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=128*1024*1024,'READ');total+=bytes.length;check(total<=512*1024*1024&&pgCpu1Hash(bytes)===f.sha256,'BYTES');
    const edges=f.kind==='source'?extractDependencies(f.path,bytes):[];check(Array.isArray(edges)&&edges.every(name)&&JSON.stringify([...new Set(edges)].sort())===JSON.stringify([...f.dependencies].sort()),'EDGES');byName.set(f.path,f);}
  const seen=new Set(),pending=[...m.roots];while(pending.length){const p=pending.pop();check(byName.has(p),'MISSING_DEPENDENCY');if(seen.has(p))continue;seen.add(p);pending.push(...byName.get(p).dependencies);}check(seen.size===m.files.length,'UNREACHABLE_FILE');
  const binding=Object.freeze({manifestSha256:expectedSha256,runtime:Object.freeze({...runtime}),files:Object.freeze(m.files.map(f=>Object.freeze({path:f.path,sha256:f.sha256,kind:f.kind,dependencies:Object.freeze([...f.dependencies])}))),roots:Object.freeze([...m.roots]),physicalExecutionAuthorized:false});bindings.add(binding);return binding;
}
export function isPgCpu1SourceClosure(binding){return bindings.has(binding);}
