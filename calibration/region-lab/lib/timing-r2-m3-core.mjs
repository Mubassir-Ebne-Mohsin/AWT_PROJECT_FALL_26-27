/** R2 protocol facade for versioned collector/worker reuse; no R1 approval bridge. */
import {authorizationR2,ensureR2} from './timing-r2-core.mjs';
export {TIMING_R2_SHA as TIMING_SHA,hashR2 as hash,ensureR2 as ensure,finiteR2 as finite,makePlansR2 as makePlans,requirePlanR2 as requirePlan,summarizeDispatchR2 as summarizeDispatch,classifyCellsR2 as classifyCells} from './timing-r2-core.mjs';
export function authorization(receipt,{physical=false}={}){authorizationR2(receipt,{stage:physical?'stageC':'stageA'});if(physical)ensureR2(receipt.m3Integration===true,'M3_RECEIPT_REQUIRED');return true;}

import {resourceGateR2} from './timing-r2-core.mjs';
export function resourceGate(host,opts){const gate=resourceGateR2(host,opts);if(host?.acPower!==true)return {...gate,allowed:false,reasons:[...gate.reasons,'strict AC Online']};return gate;}

import fs from 'node:fs';
import {packetR2,hashR2} from './timing-r2-core.mjs';
export function packet(){const raw=fs.readFileSync(new URL('../timing-feasibility-r1.proposed.json',import.meta.url));ensureR2(hashR2(raw)==='d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a','M3_INHERITED_SCHEDULER_PIN');return {...packetR2(),scheduler:JSON.parse(raw).scheduler};}
