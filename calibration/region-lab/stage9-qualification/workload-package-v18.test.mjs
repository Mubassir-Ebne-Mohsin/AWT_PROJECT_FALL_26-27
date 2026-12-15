/** Reads only the inactive proposal and byte pins. No receipt, Worker, child, listener or native entry. */
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {verifyWorkloadPacketV18,loadWorkloadPermitV18} from './workload-authority-v18.mjs';
const url=new URL('../../../docs/audit/region-lab-stage9-m4-workload-v18-20261212/runtime-qualification.proposed.json',import.meta.url),packet=JSON.parse(fs.readFileSync(url));
test('exact inactive 14-cell packet verifies its byte and import closure',()=>{const r=verifyWorkloadPacketV18(packet);assert.equal(r.verified,true);assert.equal(r.nativeExecuted,false);assert.equal(packet.cells.length,14);assert.equal(packet.maximumSerialCellBudgetMs,408000);});
for(const [name,mutate,reason]of [
 ['rules',p=>{p.rules.generator.p99Ms=6;},/WORKLOAD_PACKET_rules/],
 ['case plan',p=>{p.cells[7].requests=1000;},/WORKLOAD_PACKET_cells/],
 ['dependency omission',p=>{p.profiles[0].dependencies=[];},/WORKLOAD_CHILD_CLOSURE/],
 ['profile nonce',p=>{p.profiles[0].nonce='0'.repeat(32);},/WORKLOAD_PROFILE/],
 ['case-intent path',p=>{p.caseAttemptPaths[0]=p.attemptPath;},/WORKLOAD_PROFILE|WORKLOAD_OUTPUT_PATHS/],
 ['duplicate source pin',p=>{p.pins.push(p.pins[0]);},/WORKLOAD_PACKET_PINS/],
])test('reject proposal drift: '+name,()=>{const p=structuredClone(packet);mutate(p);assert.throws(()=>verifyWorkloadPacketV18(p),reason);});
test('broader runtime proposal has no execution authority or consumed attempt',()=>{assert.equal(fs.existsSync(packet.receiptPath),false);assert.equal(fs.existsSync(packet.outputRoot),false);assert.equal(fs.existsSync(path.join(path.dirname(packet.packetPath),'manual-invocation.json')),false);const inactive=JSON.parse(fs.readFileSync(path.join(path.dirname(packet.packetPath),'approval.inactive.json')));assert.equal(inactive.status,'INACTIVE');assert.equal(inactive.qualificationRulesApproved,false);assert.equal(inactive.ownerAuthorization,null);});
