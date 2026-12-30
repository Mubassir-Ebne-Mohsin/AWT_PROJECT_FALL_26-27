// Deterministic generator for the additive M3 cleanup-proof V2 module set. Writes NEW files only (flag 'wx').
// Each replacement must match at least once so any drift in the frozen V1 sources fails loudly.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab';
const rd=p=>fs.readFileSync(path.join(root,p),'utf8');
function derive(from,to,reps,header){let s=rd(from);for(const [a,b] of reps){assert(s.includes(a),from+' missing '+a);s=s.split(a).join(b);}fs.writeFileSync(path.join(root,to),(header?header+'\n':'')+s,{flag:'wx'});}
const H=f=>`// V2 (additive) derived from frozen ${f}; see docs/REGION-LAB-M3-CLEANUP-PROOF-V2-2026-12-03.md. Only the listed identity/import lines differ.`;
const V2_ENTRIES="export const M3_ENTRIES=Object.freeze(['core','binding-v2','session-v2','proxy','workers','collector','cleanup-proof-v2','runtime-v2','campaign-v2','resource-worker','echo-worker','verifier-v2'].map(n=>'calibration/region-lab/lib/timing-r2-m3-'+n+'.mjs').concat(['calibration/region-lab/timing-feasibility-r2-m3-v2.mjs','calibration/region-lab/test/timing-r2-m3-cleanup-v2.test.mjs']));";
const oldEntries=rd('lib/timing-r2-m3-binding.mjs').split('\n').find(l=>l.startsWith('export const M3_ENTRIES='));assert(oldEntries);
derive('lib/timing-r2-m3-binding.mjs','lib/timing-r2-m3-binding-v2.mjs',[
 [oldEntries,V2_ENTRIES],
 ["'calibration/region-lab/timing-r2-m3-measurement.proposed.json'","'calibration/region-lab/timing-r2-m3-measurement.v2.proposed.json'"],
 ["'calibration/region-lab/approval.timing-r2-m3.json'","'calibration/region-lab/approval.timing-r2-m3-v2.json'"],
 ["'calibration/region-lab/timing-r2-m3-registration.pending.json'","'calibration/region-lab/timing-r2-m3-registration.v2.pending.json'"],
 ["'stressforge-r2-m3-engineering-v1'","'stressforge-r2-m3-engineering-v2'"],
 ["'stressforge-timing-r2-m3-measurement-v1'","'stressforge-timing-r2-m3-measurement-v2'"],
 ["ensure(receipt.m3Integration===true&&","ensure(receipt.m3Integration===true&&receipt.m3CleanupProofV2===true&&"],
],H('lib/timing-r2-m3-binding.mjs'));
derive('lib/timing-r2-m3-session.mjs','lib/timing-r2-m3-session-v2.mjs',[["./timing-r2-m3-binding.mjs","./timing-r2-m3-binding-v2.mjs"]],H('lib/timing-r2-m3-session.mjs'));
derive('lib/timing-r2-m3-runtime.mjs','lib/timing-r2-m3-runtime-v2.mjs',[["./timing-r2-m3-binding.mjs","./timing-r2-m3-binding-v2.mjs"],["./timing-r2-m3-session.mjs","./timing-r2-m3-session-v2.mjs"]],H('lib/timing-r2-m3-runtime.mjs'));
const swapValidator=["import {validateTimingCellV3} from './timing-r2-m3-collector.mjs';","import {validateTimingCellV3CleanupV2 as validateTimingCellV3} from './timing-r2-m3-cleanup-proof-v2.mjs';"];
derive('lib/timing-r2-m3-campaign.mjs','lib/timing-r2-m3-campaign-v2.mjs',[["./timing-r2-m3-binding.mjs","./timing-r2-m3-binding-v2.mjs"],["./timing-r2-m3-runtime.mjs","./timing-r2-m3-runtime-v2.mjs"],swapValidator,["stressforge-r2-m3-run-registration-v1","stressforge-r2-m3-run-registration-v2"]],H('lib/timing-r2-m3-campaign.mjs'));
derive('lib/timing-r2-m3-verifier.mjs','lib/timing-r2-m3-verifier-v2.mjs',[["./timing-r2-m3-binding.mjs","./timing-r2-m3-binding-v2.mjs"],swapValidator,["stressforge-r2-m3-run-registration-v1","stressforge-r2-m3-run-registration-v2"]],H('lib/timing-r2-m3-verifier.mjs'));
derive('timing-feasibility-r2-m3.mjs','timing-feasibility-r2-m3-v2.mjs',[["./lib/timing-r2-m3-binding.mjs","./lib/timing-r2-m3-binding-v2.mjs"],["./lib/timing-r2-m3-verifier.mjs","./lib/timing-r2-m3-verifier-v2.mjs"],["./lib/timing-r2-m3-campaign.mjs","./lib/timing-r2-m3-campaign-v2.mjs"]],H('timing-feasibility-r2-m3.mjs'));
derive('test/timing-r2-m3-integration.test.mjs','test/timing-r2-m3-cleanup-v2.test.mjs',[
 ["../lib/timing-r2-m3-verifier.mjs","../lib/timing-r2-m3-verifier-v2.mjs"],["../lib/timing-r2-m3-binding.mjs","../lib/timing-r2-m3-binding-v2.mjs"],["../lib/timing-r2-m3-session.mjs","../lib/timing-r2-m3-session-v2.mjs"],["../lib/timing-r2-m3-campaign.mjs","../lib/timing-r2-m3-campaign-v2.mjs"],["../timing-feasibility-r2-m3.mjs","../timing-feasibility-r2-m3-v2.mjs"],
 ["import {collectTimingCellV3,validateTimingCellV3} from '../lib/timing-r2-m3-collector.mjs';","import {collectTimingCellV3} from '../lib/timing-r2-m3-collector.mjs';import {validateTimingCellV3CleanupV2 as validateTimingCellV3} from '../lib/timing-r2-m3-cleanup-proof-v2.mjs';"],
 ["timing-r2-m3-campaign.mjs'","timing-r2-m3-campaign-v2.mjs'"],
 ["stressforge-r2-m3-engineering-v1","stressforge-r2-m3-engineering-v2"],["stressforge-timing-r2-m3-measurement-v1","stressforge-timing-r2-m3-measurement-v2"],
],H('test/timing-r2-m3-integration.test.mjs'));
console.log('generated');
