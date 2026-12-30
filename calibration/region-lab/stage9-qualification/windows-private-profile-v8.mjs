/**
 * Private exact profile/bootstrap bindings for the V8 managed wire shim. Pure data validation: no filesystem access,
 * no receipt/ledger creation, no attempt consumption, no activation. SOURCE ONLY.
 */
import {createHash} from 'node:crypto';
const privateProfiles=new WeakSet();
export function assertPrivateProfileV8(p){if(!privateProfiles.has(p))throw Error('PRIVATE_PROFILE_BRAND_REQUIRED');return true;}
const hex64=/^[a-f0-9]{64}$/;
const sha=b=>createHash('sha256').update(b).digest('hex');
const ascii=(s,max)=>typeof s==='string'&&s.length<=max&&/^[\x20-\x7E]*$/.test(s);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const windowsPath=p=>typeof p==='string'&&/^[A-Za-z]:\\[\x20-\x7E]{1,250}$/.test(p)&&!/\\\\|\.\.|[<>"|?*]/.test(p.slice(2));
const lengthPrefixed=list=>{const parts=[];for(const s of list){const b=Buffer.from(s,'utf8'),n=Buffer.alloc(4);n.writeUInt32BE(b.length);parts.push(n,b);}return Buffer.concat(parts);};
/** Canonical, language-neutral digests (4-byte big-endian length + UTF-8 bytes). C# mirrors these exactly. */
export const argumentsSha256=args=>{if(!Array.isArray(args)||args.length>16||!args.every(a=>ascii(a,256)))throw Error('PROFILE_ARGUMENTS');return sha(lengthPrefixed([String(args.length),...args]));};
export const environmentSha256=env=>{
  if(!env||typeof env!=='object'||Array.isArray(env))throw Error('PROFILE_ENVIRONMENT');const keys=Object.keys(env).sort();
  if(keys.length>32||keys.some(k=>!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k)||/^NODE_/i.test(k)||!ascii(env[k],512)))throw Error('PROFILE_ENVIRONMENT');
  if(new Set(keys.map(k=>k.toUpperCase())).size!==keys.length)throw Error('PROFILE_ENVIRONMENT_DUPLICATE');
  return sha(lengthPrefixed([String(keys.length),...keys.flatMap(k=>[k,env[k]])]));
};
/** The V6 adapter's formula: sha256(JSON of the five profile hashes with sorted keys). */
export const profileDigest=p=>sha(JSON.stringify(Object.fromEntries(Object.entries(p).sort())));
const file=(x,what)=>{if(!exact(x,['path','sha256'])||(!windowsPath(x.path)||x.path.slice(2).includes(':'))||x.sha256!==null&&!hex64.test(x.sha256))throw Error('PROFILE_FILE:'+what);return Object.freeze({...x});};
export function buildPrivateProfileV8(spec){
  if(!exact(spec,['runId','nonce','shim','node','entry','arguments','environment','nativeSources','build','dependencies','protocol']))throw Error('PROFILE_SHAPE');
  if(!/^[a-z][a-z0-9-]{0,95}$/.test(spec.runId)||!/^[a-f0-9]{32}$/.test(spec.nonce))throw Error('PROFILE_CONTEXT');
  const shim=file(spec.shim,'shim'),node=file(spec.node,'node'),entry=file(spec.entry,'entry');
  if(!exact(spec.nativeSources,['kernelSha256','shimSha256'])||Object.values(spec.nativeSources).some(h=>!hex64.test(h)))throw Error('PROFILE_NATIVE_SOURCES');
  if(!exact(spec.build,['compiler','framework','architecture','outputs'])||spec.build.architecture!=='x64'||!ascii(spec.build.compiler,128)||!ascii(spec.build.framework,128)||!Array.isArray(spec.build.outputs)||spec.build.outputs.length>8)throw Error('PROFILE_BUILD');
  if(!Array.isArray(spec.dependencies)||spec.dependencies.length>32)throw Error('PROFILE_DEPENDENCIES');
  const dependencies=spec.dependencies.map(d=>file(d,'dependency'));
  if(!exact(spec.protocol,['wire','held','frameSha256'])||spec.protocol.wire!==8||spec.protocol.held!==6||!hex64.test(spec.protocol.frameSha256))throw Error('PROFILE_PROTOCOL');
  const args=[...spec.arguments],env={...spec.environment};
  const protocolSha256=sha(lengthPrefixed(['stressforge-s9-m4-wire-v8','wire=8','held=6',spec.nativeSources.kernelSha256,spec.nativeSources.shimSha256,spec.protocol.frameSha256]));
  const profile=Object.freeze({nodeExecutableSha256:node.sha256??'0'.repeat(64),entrySha256:entry.sha256??'0'.repeat(64),argumentsSha256:argumentsSha256(args),environmentSha256:environmentSha256(env),protocolSha256});
  const missing=[];for(const [name,f]of [['shim',shim],['node',node],['entry',entry],...dependencies.map((d,i)=>['dependency'+i,d])])if(f.sha256===null)missing.push(name+'.sha256');
  const exactBinding=missing.length===0;
  const result=Object.freeze({
    scope:'PRIVATE_PROFILE_V8_SOURCE_NOT_ACTIVATED',runId:spec.runId,nonce:spec.nonce,profile,profileSha256:profileDigest(profile),shim,node,entry,dependencies:Object.freeze(dependencies),
    build:Object.freeze({...spec.build,outputs:Object.freeze([...spec.build.outputs])}),nativeSources:Object.freeze({...spec.nativeSources}),protocol:Object.freeze({...spec.protocol}),
    arguments:Object.freeze(args),environment:Object.freeze(env),exactBinding,missing:Object.freeze(missing),
    // The only data the shim receives about the workload launch. Hashes are re-derived, not trusted, by the shim.
    bindFrame:Object.freeze({node:Object.freeze({path:node.path}),entry:Object.freeze({path:entry.path}),arguments:args,environment:env,profile}),
    activation:Object.freeze({receiptActivated:false,ledgerCreated:false,attemptsConsumed:0,physicalEntryPointsEnabled:false,physicalQualified:false}),
  });privateProfiles.add(result);return result;
}
export function verifyBindAck(profile,ack){
  if(!exact(ack,['argumentsSha256','environmentSha256','profileSha256'])||ack.argumentsSha256!==profile.profile.argumentsSha256||ack.environmentSha256!==profile.profile.environmentSha256||ack.profileSha256!==profile.profileSha256)throw Error('BOOTSTRAP_PROFILE_MISMATCH');
  return true;
}
