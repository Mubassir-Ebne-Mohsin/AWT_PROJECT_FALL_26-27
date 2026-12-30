import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {digest,verifyReceiptLineageV2,verifyPinnedInventory} from './lineage.mjs';
const run=new URL('../../../docs/audit/s9-m4-memory1-screen2-20261213/memory1-20261213-diagnostic2/',import.meta.url),read=n=>fs.readFileSync(new URL(n,run)),reg=JSON.parse(read('registration.json')),attempt=JSON.parse(read('attempt.json')),original=fs.readFileSync(new URL('../approval.active.json',run)),saved=read('receipt.json');
const fixture=()=>({originalReceiptBytes:Buffer.from(original),savedReceiptBytes:Buffer.from(saved),expectedOriginalSha256:'8f309724932dd4d032207119389cf20ce90de07af3fdff382abbfebbcf0429e4',packet:structuredClone(reg.packet),packetSha256:'3383a5e3becb477aed23112e8760f501342dfb66ccb950958977780118562c29',registration:structuredClone(reg),attempt:structuredClone(attempt)});
test('retained evidence reproduces the frozen V1 serialization defect',()=>{const f=fixture();assert.notEqual(digest(saved),f.registration.receiptSha256);assert.equal(digest(original),f.registration.receiptSha256);assert.deepEqual(JSON.parse(saved),JSON.parse(original));});
test('compact saved copy verifies against original authority bytes without hiding byte difference',()=>{const r=verifyReceiptLineageV2(fixture());assert.equal(r.verified,true);assert.equal(r.receiptContentsEqual,true);assert.equal(r.serializationDiffers,true);assert.equal(r.originalReceiptSha256,digest(original));assert.equal(r.savedReceiptSha256,digest(saved));});
for(const [label,serialize]of [['original-format',x=>Buffer.from(original)],['reordered',x=>Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(x).reverse()),null,4)+'\r\n')],['extra-whitespace',x=>Buffer.from(' \n'+JSON.stringify(x)+'\n \t')]])test('derived copy permits data-equivalent '+label,()=>{const f=fixture();f.savedReceiptBytes=serialize(JSON.parse(saved));assert.equal(verifyReceiptLineageV2(f).verified,true);});
for(const [name,mutate,pattern]of [
 ['wrong pinned original hash',x=>x.expectedOriginalSha256='f'.repeat(64),'(?<![A-Z_])ORIGINAL_RECEIPT_HASH'],
 ['changed original bytes',x=>x.originalReceiptBytes=Buffer.concat([x.originalReceiptBytes,Buffer.from(' ')]),'ORIGINAL_RECEIPT_HASH'],
 ['changed copy authorization',x=>{const r=JSON.parse(x.savedReceiptBytes);r.ownerAuthorization+='altered';x.savedReceiptBytes=Buffer.from(JSON.stringify(r));},'SAVED_RECEIPT_CONTENT'],
 ['copy additional field',x=>{const r=JSON.parse(x.savedReceiptBytes);r.extra=true;x.savedReceiptBytes=Buffer.from(JSON.stringify(r));},'SAVED_RECEIPT_CONTENT'],
 ['copy missing field',x=>{const r=JSON.parse(x.savedReceiptBytes);delete r.mode;x.savedReceiptBytes=Buffer.from(JSON.stringify(r));},'SAVED_RECEIPT_CONTENT'],
 ['registration uses copied hash',x=>x.registration.receiptSha256=digest(saved),'REGISTRATION_ORIGINAL'],
 ['attempt uses copied hash',x=>x.attempt.receiptSha256=digest(saved),'ATTEMPT_ORIGINAL'],
 ['missing original trust hash',x=>delete x.expectedOriginalSha256,'TRUST_HASH'],
 ['registration packet substitution',x=>x.registration.packetSha256='f'.repeat(64),'RECEIPT_PACKET'],
 ['attempt packet substitution',x=>x.attempt.packetSha256='e'.repeat(64),'RECEIPT_PACKET'],
 ['attempt wrong run',x=>x.attempt.runId='other-run','ATTEMPT_RUN'],
 ['unconsumed attempt',x=>x.attempt.attemptConsumed=false,'ATTEMPT_CONSUMED'],
 ['second attempt',x=>x.attempt.attempt=2,'ATTEMPT_COUNT'],
 ['oversized copy',x=>x.savedReceiptBytes=Buffer.alloc(65537,32),'RECEIPT_BYTES'],
 ['invalid JSON copy',x=>x.savedReceiptBytes=Buffer.from('{'),'JSON|property|Unexpected|Expected']
])test('reject '+name,()=>{const f=fixture();mutate(f);assert.throws(()=>verifyReceiptLineageV2(f),new RegExp(pattern));});
for(const [key,value,pattern]of [['runId','wrong-run','RECEIPT_RUN'],['status','INACTIVE','RECEIPT_STATUS'],['mode','QUALIFICATION','RECEIPT_MODE'],['engineeringRulesApproved',false,'RECEIPT_OWNER_APPROVAL'],['ownerAuthorization','short','RECEIPT_OWNER_TEXT'],['rulesSha256','a'.repeat(64),'RECEIPT_RULES'],['attemptsAuthorized',2,'RECEIPT_ATTEMPTS'],['automaticRetry',true,'RECEIPT_RETRY'],['rebuild',true,'RECEIPT_REBUILD']])test('reject metadata drift even with a new test authority hash: '+key,()=>{const f=fixture(),r=JSON.parse(original);r[key]=value;f.originalReceiptBytes=Buffer.from(JSON.stringify(r));f.savedReceiptBytes=f.originalReceiptBytes;f.expectedOriginalSha256=digest(f.originalReceiptBytes);f.registration.receiptSha256=f.expectedOriginalSha256;f.attempt.receiptSha256=f.expectedOriginalSha256;assert.throws(()=>verifyReceiptLineageV2(f),new RegExp(pattern));});
function inventory(){const file=Buffer.from('retained-evidence'),inventoryBytes=Buffer.from(JSON.stringify({files:[{path:'evidence.json',sha256:digest(file)}]}));return{inventoryBytes,expectedSha256:digest(inventoryBytes),readFile:()=>file};}
test('external evidence inventory authenticates a saved file',()=>{assert.deepEqual(verifyPinnedInventory(inventory()),{files:1});});
test('inventory trust hash checked before accessing any artifact',()=>{const f=inventory();let reads=0;f.expectedSha256='a'.repeat(64);f.readFile=()=>{reads++;return Buffer.alloc(0);};assert.throws(()=>verifyPinnedInventory(f),/ROOT_HASH/);assert.equal(reads,0);});
test('reject altered saved evidence even with intact inventory',()=>{const f=inventory();f.readFile=()=>Buffer.from('changed');assert.throws(()=>verifyPinnedInventory(f),/FILE_HASH/);});
test('reject changed inventory bytes',()=>{const f=inventory();f.inventoryBytes=Buffer.concat([f.inventoryBytes,Buffer.from(' ')]);assert.throws(()=>verifyPinnedInventory(f),/ROOT_HASH/);});
test('reject duplicate case-insensitive inventory paths',()=>{const f=inventory(),x=JSON.parse(f.inventoryBytes);x.files.push({...x.files[0],path:'EVIDENCE.JSON'});f.inventoryBytes=Buffer.from(JSON.stringify(x));f.expectedSha256=digest(f.inventoryBytes);assert.throws(()=>verifyPinnedInventory(f),/ENTRY/);});
test('reject empty inventory',()=>{const f=inventory();f.inventoryBytes=Buffer.from('{"files":[]}');f.expectedSha256=digest(f.inventoryBytes);assert.throws(()=>verifyPinnedInventory(f),/FILES/);});
