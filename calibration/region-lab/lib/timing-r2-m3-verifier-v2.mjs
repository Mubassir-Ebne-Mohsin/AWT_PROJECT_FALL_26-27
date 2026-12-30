// V2 (additive) derived from frozen lib/timing-r2-m3-verifier.mjs; see docs/REGION-LAB-M3-CLEANUP-PROOF-V2-2026-12-03.md. Only the listed identity/import lines differ.
/** Read-only evidence verification. It never invokes a worker, broker, preflight or campaign. */
import fs from 'node:fs';import path from 'node:path';
import {hashR2,ensureR2 as ensure,makePlansR2,classifyCellsR2,packetR2,authorizationR2} from './timing-r2-core.mjs';
import {safeM3Path,ROOT,M3_NAMESPACE,validateM3Proposal} from './timing-r2-m3-binding-v2.mjs';
import {validateTimingCellV3CleanupV2 as validateTimingCellV3} from './timing-r2-m3-cleanup-proof-v2.mjs';
export function assertM3SavedPackageIdentity(pkg,reg,report){ensure(report.runId===pkg.runId&&reg.inventorySha256===pkg.inventorySha256,'M3_SAVED_IDENTITY');return true;}
export function verifyM3SavedRun(directory){
 ensure(!fs.lstatSync(directory).isSymbolicLink(),'M3_VERIFY_SYMLINK');const spec=packetR2(),manifestFile=safeM3Path(directory,'manifest.json');ensure(fs.statSync(manifestFile).size<=spec.limits.maxSummaryBytes,'M3_MANIFEST_CAP');const m=JSON.parse(fs.readFileSync(manifestFile));
 ensure(m.files&&typeof m.files==='object','M3_MANIFEST_SCHEMA');const allowed=new Set(['registration.json','report.json','summaries.json','preflight.json',...makePlansR2().flatMap(p=>['plans/'+p.cell.cellId+'.json','raw/'+p.cell.cellId+'.json'])]);
 for(const[f,h]of Object.entries(m.files)){ensure(allowed.has(f),'M3_MANIFEST_FOREIGN_FILE');const file=safeM3Path(directory,f);ensure(fs.statSync(file).size<=(f.startsWith('raw/')?spec.limits.maxRawBytesPerCell:spec.limits.maxSummaryBytes),'M3_VERIFIER_ARTIFACT_CAP');ensure(hashR2(fs.readFileSync(file))===h,'M3_ARTIFACT_HASH');}
 for(const f of ['registration.json','report.json','summaries.json'])ensure(m.files[f],'M3_REQUIRED_ARTIFACT');
 const read=f=>JSON.parse(fs.readFileSync(safeM3Path(directory,f))),reg=read('registration.json'),report=read('report.json');
 ensure(reg.format==='stressforge-r2-m3-run-registration-v2'&&typeof report.testOnly==='boolean'&&reg.testOnly===report.testOnly,'M3_KIND_PROVENANCE');
 ensure(reg.runId===m.runId&&report.runId===m.runId&&reg.packageSha256===m.packageSha256&&report.packageSha256===m.packageSha256,'M3_SAVED_LINEAGE');
 ensure(report.stage8Complete===false&&report.acceptance===false&&report.productionCalibrated===false,'M3_NO_SIMULATOR_ACCEPTANCE');
 if(report.preflight!==null)ensure(m.files['preflight.json']&&hashR2(read('preflight.json'))===hashR2(report.preflight),'M3_PREFLIGHT_COPY_DISAGREEMENT');else ensure(!m.files['preflight.json'],'M3_PREFLIGHT_COPY_DISAGREEMENT');
 const summaries=read('summaries.json'),values=[];
 for(const p of makePlansR2()){
  const entries=report.artifacts.filter(a=>a.cellId===p.cell.cellId);ensure(entries.length===1,'M3_ARTIFACT_IDENTITY');const a=entries[0];
  if(a.notExecuted){ensure(!a.file&&a.executed!==true,'M3_NOT_EXECUTED_CONTRADICTION');values.push({dispatch:{cell:p.cell},notExecuted:true});continue;}
  if(!a.file){ensure(a.executed===true&&a.rawUnavailable===true&&report.classification==='inconclusive','M3_MISSING_RAW');values.push({dispatch:{cell:p.cell},notExecuted:true});continue;}
  ensure(a.file==='raw/'+p.cell.cellId+'.json'&&m.files[a.file]===a.sha256,'M3_RAW_MANIFEST');const raw=read(a.file);ensure(raw.kind===(report.testOnly?'synthetic-timing-feasibility-r2':'physical-timing-feasibility-r2'),'M3_RAW_KIND_PROVENANCE');ensure(raw.cellId===p.cell.cellId&&raw.runId===report.runId,'M3_RAW_LINEAGE');
  const previous=summaries.find(s=>s.cell?.cellId===p.cell.cellId);const validation=validateTimingCellV3(p,raw,{sourceStable:previous?.sourceStable===true});values.push(validation);if(previous)ensure(hashR2(previous)===hashR2(validation),'M3_SAVED_VALIDATION_DISAGREEMENT');
  ensure(m.files['plans/'+p.cell.cellId+'.json']&&hashR2(read('plans/'+p.cell.cellId+'.json'))===hashR2(p),'M3_SAVED_PLAN');
 }
 const computed=classifyCellsR2(values);if(report.classification!=='inconclusive')ensure((report.testOnly&&computed.classification==='timing_screen_passed_on_this_host_once'?'synthetic_timing_screen_passed':computed.classification)===report.classification,'M3_REPORT_CLASSIFICATION');
 if(!report.testOnly){
  const pkgPath=safeM3Path(ROOT,M3_NAMESPACE.packet),pkg=JSON.parse(fs.readFileSync(pkgPath));validateM3Proposal(pkg);
  const receiptPath=safeM3Path(ROOT,M3_NAMESPACE.receipt),receipt=JSON.parse(fs.readFileSync(receiptPath)),registration=JSON.parse(fs.readFileSync(safeM3Path(ROOT,M3_NAMESPACE.registration))),ledger=JSON.parse(fs.readFileSync(safeM3Path(ROOT,M3_NAMESPACE.output+'/'+M3_NAMESPACE.ledger)));
  assertM3SavedPackageIdentity(pkg,reg,report);
  authorizationR2(receipt,{stage:'stageC'});
  ensure(path.resolve(directory)===safeM3Path(ROOT,M3_NAMESPACE.output+'/'+report.runId),'M3_PHYSICAL_RUN_DIRECTORY');
  ensure(receipt.m3Integration===true&&receipt.approvedRunId===report.runId&&receipt.packageSha256===reg.packageSha256&&receipt.finalSourceInventorySha256===reg.inventorySha256&&hashR2(fs.readFileSync(receiptPath))===reg.receiptSha256,'M3_OWNER_AUTHORIZATION_CHAIN');
  ensure(registration.state==='independently-reviewed'&&registration.packageSha256===reg.packageSha256&&ledger.testOnly===false&&ledger.runId===report.runId&&ledger.packageSha256===reg.packageSha256&&ledger.inventorySha256===reg.inventorySha256,'M3_LEDGER_REGISTRATION_CHAIN');
  ensure(hashR2(fs.readFileSync(pkgPath))===reg.packageSha256&&hashR2(reg.sourcePins)===hashR2(pkg.sourcePins)&&hashR2(reg.runtime)===hashR2(pkg.runtime),'M3_SAVED_PACKAGE_PROVENANCE');
 }
 if(report.classification==='timing_screen_passed_on_this_host_once')ensure(!report.reason&&report.preflight?.valid===true&&report.preflight?.cleanupComplete===true&&report.preflight?.acPower===true&&!report.testOnly,'M3_PHYSICAL_EVIDENCE_REQUIRED');
 return {verified:true,classification:report.classification,testOnly:report.testOnly,files:Object.keys(m.files).length,nativeExecuted:false,stage8Complete:false};
}
