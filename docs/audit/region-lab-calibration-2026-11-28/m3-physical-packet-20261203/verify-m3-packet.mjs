import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',audit='docs/audit/region-lab-calibration-2026-11-28/m3-physical-packet-20261203';
const b=await import(pathToFileURL(root+'/calibration/region-lab/lib/timing-r2-m3-binding.mjs')),c=await import(pathToFileURL(root+'/calibration/region-lab/lib/timing-r2-core.mjs'));
const read=p=>fs.readFileSync(path.join(root,p)),json=p=>JSON.parse(read(p)),hash=p=>c.hashR2(read(p));
const pkg=json(b.M3_NAMESPACE.packet),plan=json(audit+'/activation-plan.NOT-ACTIVE.json'),live=[b.M3_NAMESPACE.registration,b.M3_NAMESPACE.packet],before=Object.fromEntries(live.map(p=>[p,hash(p)]));
assert.equal(hash(b.M3_NAMESPACE.packet),'93f1231f0d706c18e4e41b1ba4ef858e1e7d05d6258e8ba7bdd55b50f0d61a92');b.validateM3Proposal(pkg);b.verifyM3Engineering(json(pkg.engineeringManifest.file));assert.equal(hash(pkg.engineeringManifest.file),pkg.engineeringManifest.sha256);assert.equal(hash(pkg.engineeringReview.file),pkg.engineeringReview.sha256);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-packet-offline-'));const put=(p,v)=>{const full=path.join(tmp,p);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,Buffer.isBuffer(v)?v:JSON.stringify(v));};
const results=[];let removed=false;
try{
 for(const p of new Set([...Object.keys(pkg.sourcePins),b.V8_PACKET]))put(p,read(p));
 const reset=()=>{put(b.M3_NAMESPACE.packet,read(b.M3_NAMESPACE.packet));put(b.M3_NAMESPACE.receipt,plan.prospectiveWritesAfterApprovalOnly.receipt);put(b.M3_NAMESPACE.registration,plan.prospectiveWritesAfterApprovalOnly.registration);};reset();
 const binding=b.prepareM3PhysicalBinding({root:tmp}),context=b.getM3Context(binding);assert.equal(context.testOnly,false);assert.equal(context.pkg.runId,pkg.runId);assert.equal(context.sessions.size,0);context.assertPins();
 assert.throws(()=>context.assertStart(),/ENOENT|LEDGER/);results.push({id:'positive-draft-binding-no-start',passed:true});
 const ledger=b.M3_NAMESPACE.output+'/'+b.M3_NAMESPACE.ledger;put(ledger,{runId:pkg.runId,packageSha256:hash(b.M3_NAMESPACE.packet),inventorySha256:pkg.inventorySha256,testOnly:false});context.assertStart();results.push({id:'disposable-ledger-start-guard-only',passed:true,nativeStarted:false});
 fs.unlinkSync(path.join(tmp,ledger));
 const reject=(id,mutate)=>{reset();mutate();assert.throws(()=>b.prepareM3PhysicalBinding({root:tmp}),undefined,id);results.push({id,passed:true});};
 const alter=(p,fn)=>{const o=JSON.parse(fs.readFileSync(path.join(tmp,p)));fn(o);put(p,o);};
 for(const [id,fn]of [
 ['pending-registration',()=>alter(b.M3_NAMESPACE.registration,o=>o.state='pending')],
 ['inactive-receipt',()=>alter(b.M3_NAMESPACE.receipt,o=>o.stageCPhysicalMeasurementAuthorized=false)],
 ['wrong-attempt-count',()=>alter(b.M3_NAMESPACE.receipt,o=>o.attemptsAuthorized=2)],
 ['consumed-receipt',()=>alter(b.M3_NAMESPACE.receipt,o=>o.attemptConsumed=true)],
 ['wrong-package-receipt',()=>alter(b.M3_NAMESPACE.receipt,o=>o.packageSha256='0'.repeat(64))],
 ['wrong-owner-run',()=>alter(b.M3_NAMESPACE.receipt,o=>o.approvedRunId='timing-r2-wrong')],
 ['wrong-owner-inventory',()=>alter(b.M3_NAMESPACE.receipt,o=>o.finalSourceInventorySha256='0'.repeat(64))],
 ['wrong-helper',()=>alter(b.M3_NAMESPACE.receipt,o=>o.powerHelperV2Sha256='0'.repeat(64))],
 ['wrong-broker',()=>alter(b.M3_NAMESPACE.receipt,o=>o.brokerV5Sha256='0'.repeat(64))],
 ['wrong-registration-package',()=>alter(b.M3_NAMESPACE.registration,o=>o.packageSha256='0'.repeat(64))],
 ['changed-plan',()=>alter(b.M3_NAMESPACE.packet,o=>o.plans[0].roots[0].scheduledMs+=1)],
 ['changed-limits',()=>alter(b.M3_NAMESPACE.packet,o=>o.limits.maxSendLatenessP99Ms=6)],
 ['changed-namespace',()=>alter(b.M3_NAMESPACE.packet,o=>o.namespace.ledger='other.json')],
 ['missing-source',()=>alter(b.M3_NAMESPACE.packet,o=>{delete o.sourcePins[Object.keys(o.sourcePins)[0]];o.inventorySha256=c.hashR2(o.sourcePins);})],
 ['runtime-drift',()=>{alter(b.M3_NAMESPACE.packet,o=>o.runtime.node='v0.0.0');const h=c.hashR2(fs.readFileSync(path.join(tmp,b.M3_NAMESPACE.packet)));for(const p of [b.M3_NAMESPACE.receipt,b.M3_NAMESPACE.registration])alter(p,o=>o.packageSha256=h);}],
 ['source-drift',()=>fs.appendFileSync(path.join(tmp,'calibration/region-lab/lib/timing-r2-m3-core.mjs'),'\n// drift')]
 ])reject(id,fn);
}finally{const resolved=fs.realpathSync(tmp);assert(resolved.startsWith(fs.realpathSync(os.tmpdir())+path.sep)&&path.basename(resolved).startsWith('sf-m3-packet-offline-'));fs.rmSync(resolved,{recursive:true,force:false});removed=true;}
for(const[p,h]of Object.entries(before))assert.equal(hash(p),h);for(const p of [b.M3_NAMESPACE.receipt,b.M3_NAMESPACE.output+'/'+b.M3_NAMESPACE.ledger,b.M3_NAMESPACE.output+'/'+pkg.runId])assert(!fs.existsSync(path.join(root,p)),p);assert.equal(json(b.M3_NAMESPACE.registration).stageCAuthorized,false);
const result={status:'OFFLINE_PACKET_AND_DRAFT_BINDING_VERIFIED',packageSha256:hash(b.M3_NAMESPACE.packet),sourceInventorySha256:pkg.inventorySha256,sourceCount:Object.keys(pkg.sourcePins).length,results,negativeChecks:16,positiveChecks:2,temporaryRootRemoved:removed,liveControlHashesUnchanged:before,nativeExecuted:false,realReceiptActivated:false,realLedgerCreated:false,physicalExecutionAuthorized:false};fs.writeFileSync(path.join(root,audit,'offline-verification.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:result.status,negativeChecks:16,positiveChecks:2,nativeExecuted:false}));
