/** Fixed-memory SHA256 checking. Imports are inert; injection is for offline tests only. */
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
export const integrityPolicyV20=Object.freeze({revision:'S9_M4_INTEGRITY_V20',chunkBytes:65536,maximumParsedBytes:16777216,wholeFileBinaryBuffers:false,perLaunchValidation:true});
export const hashV20=bytes=>createHash('sha256').update(bytes).digest('hex');
export function createPinnedVerifierV20({api=fs,paths=path,allocate=Buffer.allocUnsafe}={}){
 const identity=s=>{if(!['dev','ino','mode'].every(k=>typeof s[k]==='bigint')||s.dev<0n||s.ino<=0n)throw Error('PIN_IDENTITY_UNAVAILABLE');return [s.dev,s.ino,s.mode].map(String).join(':');},metadata=s=>{if(!['size','mtimeNs','ctimeNs','nlink'].every(k=>typeof s[k]==='bigint'))throw Error('PIN_IDENTITY_UNAVAILABLE');return [identity(s),s.size,s.mtimeNs,s.ctimeNs,s.nlink].map(String).join(':');};
 function ancestry(file){const rows=[];for(let name=file;;name=paths.dirname(name)){const stat=api.lstatSync(name,{bigint:true});if(stat.isSymbolicLink())throw Error('PIN_REPARSE');rows.push({name,identity:identity(stat),stat});if(paths.dirname(name)===name)break;}return rows;}
 function perform(pin,collect,maximumBytes,compareHash=true){
  if(!pin||typeof pin.path!=='string'||!paths.isAbsolute(pin.path)||!/^[a-f0-9]{64}$/.test(pin.sha256)||/\.env(?:\.|$)/i.test(paths.basename(pin.path)))throw Error('PIN_SHAPE');
  if((collect||!compareHash)&&(!Number.isSafeInteger(maximumBytes)||maximumBytes<0||maximumBytes>integrityPolicyV20.maximumParsedBytes))throw Error('PIN_READ_LIMIT');
  const before=ancestry(pin.path);if(!before[0].stat.isFile())throw Error('PIN_NOT_FILE');let fd=null,error=null,result;
  try{
   fd=api.openSync(pin.path,api.constants.O_RDONLY|(api.constants.O_NOFOLLOW??0));const start=api.fstatSync(fd,{bigint:true});
   if(!start.isFile()||metadata(start)!==metadata(before[0].stat)||typeof start.size!=='bigint'||start.size<0n||start.size>BigInt(Number.MAX_SAFE_INTEGER))throw Error('PIN_IDENTITY');
   const size=Number(start.size);if((collect||!compareHash)&&size>maximumBytes)throw Error('PIN_READ_LIMIT');const buffer=allocate(integrityPolicyV20.chunkBytes),output=collect?allocate(size):null,digest=createHash('sha256');let position=0;
   while(position<size){const requested=Math.min(buffer.length,size-position),n=api.readSync(fd,buffer,0,requested,position);if(!Number.isSafeInteger(n)||n<=0||n>requested)throw Error('PIN_READ_PROGRESS');digest.update(buffer.subarray(0,n));if(output)buffer.copy(output,position,0,n);position+=n;}
   if(api.readSync(fd,buffer,0,1,position)!==0)throw Error('PIN_LENGTH_CHANGED');const end=api.fstatSync(fd,{bigint:true}),after=ancestry(pin.path);if(metadata(start)!==metadata(end)||after.length!==before.length||after.some((row,i)=>row.name!==before[i].name||row.identity!==before[i].identity)||metadata(after[0].stat)!==metadata(start))throw Error('PIN_IDENTITY_CHANGED');
   const actual=digest.digest('hex');if(compareHash&&actual!==pin.sha256)throw Error('PIN_CHANGED:'+pin.path);result=collect?output:Object.freeze({verified:compareHash,sha256:actual,bytes:position,identity:identity(end)});
  }catch(e){error=e;}finally{if(fd!==null)try{api.closeSync(fd);}catch(e){error??=e;}}if(error)throw error;return result;
 }
 return Object.freeze({verifyPinnedFileV20:pin=>perform(pin,false,0),readPinnedBytesV20:(pin,maximumBytes=integrityPolicyV20.maximumParsedBytes)=>perform(pin,true,maximumBytes),hashFileV20:(file,maximumBytes=integrityPolicyV20.maximumParsedBytes)=>perform({path:file,sha256:'0'.repeat(64)},false,maximumBytes,false).sha256,readBoundedBytesV20:(file,maximumBytes=integrityPolicyV20.maximumParsedBytes)=>perform({path:file,sha256:'0'.repeat(64)},true,maximumBytes,false)});
}
const real=createPinnedVerifierV20();export const verifyPinnedFileV20=real.verifyPinnedFileV20,readPinnedBytesV20=real.readPinnedBytesV20,hashFileV20=real.hashFileV20,readBoundedBytesV20=real.readBoundedBytesV20;
