/** V4 runtime-qualification receipt gate. Loading is read-only; consumption is a separate explicit operation. No process, network or native access. */
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
function inside(root,relative){if(typeof relative!=='string'||!relative||relative.includes('\\')||relative.includes(':')||path.isAbsolute(relative)||relative.split('/').some(s=>!s||s==='.'||s==='..'||s==='.git'||s.startsWith('.env')))throw Error('INVALID_QUALIFICATION_PATH');const target=path.resolve(root,relative);if(!target.toLowerCase().startsWith((root+path.sep).toLowerCase()))throw Error('QUALIFICATION_PATH_ESCAPE');let cursor=root;for(const part of relative.split('/')){cursor=path.join(cursor,part);if(fs.existsSync(cursor)&&fs.lstatSync(cursor).isSymbolicLink())throw Error('QUALIFICATION_REPARSE_PATH');}return target;}
const loaded=new WeakSet(),consumed=new WeakSet();
export function loadQualificationReceipt({repository,packetPath,receiptPath,ledgerDir}){
  const root=fs.realpathSync(repository),packetBytes=fs.readFileSync(inside(root,packetPath)),receiptBytes=fs.readFileSync(inside(root,receiptPath)),packet=JSON.parse(packetBytes),receipt=JSON.parse(receiptBytes),packetSha256=sha(packetBytes);
  if(packet.format!=='stressforge-s9-m4-runtime-qualification-v1'||packet.readyForExecutionReview!==true||packet.scope!=='PHYSICAL_RUNTIME_QUALIFICATION'||!Array.isArray(packet.sourceInventory)||packet.sourceInventory.length<2||packet.sourceInventory.length>512)throw Error('QUALIFICATION_PACKET_NOT_READY');
  if(receipt.status!=='ACTIVE')throw Error('QUALIFICATION_RECEIPT_NOT_ACTIVE');
  if(receipt.authorization!=='owner_exact_packet'||receipt.packetSha256!==packetSha256||receipt.scope!==packet.scope||receipt.attemptsAuthorized!==1||receipt.automaticRetry!==false||!/^[a-z][a-z0-9-]{0,95}$/.test(receipt.runId??''))throw Error('QUALIFICATION_RECEIPT_NOT_AUTHORIZED');
  const seen=new Set();for(const row of packet.sourceInventory){if(!/^[a-f0-9]{64}$/.test(row?.sha256??'')||seen.has(row.path))throw Error('INVALID_QUALIFICATION_INVENTORY');seen.add(row.path);if(sha(fs.readFileSync(inside(root,row.path)))!==row.sha256)throw Error('QUALIFICATION_SOURCE_CHANGED');}
  for(const row of packet.binaryInventory??[])if(row.sha256!==null&&sha(fs.readFileSync(inside(root,row.path)))!==row.sha256)throw Error('QUALIFICATION_BINARY_CHANGED');
  if(!ledgerDir||path.isAbsolute(ledgerDir)===false)throw Error('QUALIFICATION_LEDGER_REQUIRED');
  const verify=()=>{if(sha(fs.readFileSync(inside(root,packetPath)))!==packetSha256||sha(fs.readFileSync(inside(root,receiptPath)))!==sha(receiptBytes)||packet.sourceInventory.some(r=>sha(fs.readFileSync(inside(root,r.path)))!==r.sha256))throw Error('QUALIFICATION_BINDING_CHANGED');};
  const permit=Object.freeze({packetSha256,receiptSha256:sha(receiptBytes),runId:receipt.runId,ledgerFile:path.join(ledgerDir,receipt.runId+'.attempt'),packet,verify,scope:'V4_REVIEW_FIXTURE_ONLY'});loaded.add(permit);return permit;
}
export function consumeQualificationAttempt(permit,now=()=>new Date().toISOString()){
  if(!loaded.has(permit)||typeof permit.ledgerFile!=='string'||consumed.has(permit))throw Error('QUALIFICATION_ATTEMPT_ALREADY_CONSUMED');
  permit.verify();consumed.add(permit);fs.mkdirSync(path.dirname(permit.ledgerFile),{recursive:true});
  let fd;try{fd=fs.openSync(permit.ledgerFile,'wx');}catch(error){throw Error(error?.code==='EEXIST'?'QUALIFICATION_ATTEMPT_ALREADY_CONSUMED':'QUALIFICATION_LEDGER_FAILED:'+error.message);}
  try{fs.writeFileSync(fd,JSON.stringify({runId:permit.runId,packetSha256:permit.packetSha256,receiptSha256:permit.receiptSha256,consumedAt:now(),automaticRetry:false})+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  return Object.freeze({runId:permit.runId,consumed:true});
}
