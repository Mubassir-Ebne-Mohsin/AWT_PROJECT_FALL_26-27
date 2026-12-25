import { createHash } from 'node:crypto';
import path from 'node:path';

export const VERSION = 'RL-SV-OWNED-HOST-V6-SOURCE-1';
export const POLICY = Object.freeze({ version: VERSION, jobCommitBytes: 268435456, processCommitBytes: 268435456,
  maxActiveProcesses: 2, requiredFlags: 0x2308, maxWorkMs: 300000, maxCleanupMs: 30000,
  requireSuspended: true, atomicJobList: true, breakaway: false, inheritedEnvironment: false,
  rssHardCapSupported: false, rssMonitoringRequired: true });
export function check(value, code) { if (!value) throw Error(code); }
function canonical(v) { return Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])) : v; }
export const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const local = s => typeof s === 'string' && /^[a-zA-Z]:[\\/]/.test(s) && !/[\0\r\n]/.test(s);
export function validateRequest(r) {
  const keys=['image','args','cwd','ownedDirectory','output','error','environment','imageSha256','workMs','cleanupMs'];
  check(r && typeof r==='object' && Object.keys(r).length===keys.length && keys.every(k=>Object.hasOwn(r,k)), 'REQUEST_FIELDS');
  for(const k of ['image','cwd','ownedDirectory','output','error'])check(local(r[k]),'LOCAL_ABSOLUTE_PATH');
  check(path.win32.basename(r.image).toLowerCase()==='node.exe', 'NODE_IMAGE_ONLY');
  const dir=path.win32.resolve(r.ownedDirectory).replace(/[\\/]$/,'').toLowerCase();
  const inside = s => path.win32.resolve(s).toLowerCase().startsWith(dir+'\\');
  check(inside(r.output)&&inside(r.error)&&path.win32.resolve(r.output).toLowerCase()!==path.win32.resolve(r.error).toLowerCase(),'OWNED_EXCLUSIVE_OUTPUT');
  check(Array.isArray(r.args)&&r.args.length<=128&&r.args.every(x=>typeof x==='string'&&!x.includes('\0')),'ARGUMENTS');
  check(/^[a-f0-9]{64}$/.test(r.imageSha256),'IMAGE_HASH');
  check(Number.isInteger(r.workMs)&&r.workMs>0&&r.workMs<=POLICY.maxWorkMs&&Number.isInteger(r.cleanupMs)&&r.cleanupMs>0&&r.cleanupMs<=POLICY.maxCleanupMs,'DEADLINE_BOUNDS');
  check(Array.isArray(r.environment)&&r.environment.length===4,'EXPLICIT_ENVIRONMENT');
  const names=new Set();
  let bytes=1;
  for(const entry of r.environment){
    check(typeof entry==='string'&&entry.length<=4096&&!/[\0\r\n]/.test(entry),'ENVIRONMENT_ENTRY');
    const split=entry.indexOf('='),name=entry.slice(0,split).toLowerCase(),value=entry.slice(split+1);
    check(split>0&&['systemroot','windir','temp','tmp'].includes(name)&&!names.has(name)&&local(value),'ENVIRONMENT_NAME_OR_PATH');
    if(['temp','tmp'].includes(name))check(path.win32.resolve(value).toLowerCase()===dir||inside(value),'OWNED_TEMP');
    names.add(name);bytes+=entry.length+1;
  }
  check(bytes<=8192,'ENVIRONMENT_BYTES');
  return structuredClone(r);
}
export function checkLimits(actual) {
  check(actual && actual.flags===POLICY.requiredFlags && actual.jobCommitBytes===POLICY.jobCommitBytes && actual.processCommitBytes===POLICY.processCommitBytes && actual.activeProcessLimit===POLICY.maxActiveProcesses, 'LIMIT_READBACK_MISMATCH');
}
export function quoteWindows(value) {
  check(typeof value==='string'&&!value.includes('\0'),'ARGUMENTS');
  let out='"',slashes=0;
  for(const ch of value){if(ch==='\\'){slashes++;continue;}out+='\\'.repeat(ch==='"'?2*slashes+1:slashes)+ch;slashes=0;}
  return out+'\\'.repeat(2*slashes)+'"';
}
export function assertInactiveBuildPlan(p) {
  check(p?.format==='RL_SV_V6_SOURCE_BUILD_PLAN_1'&&p.contractVersion===VERSION,'BUILD_PLAN_VERSION');
  check(p.buildAuthorized===false&&p.nativeLoadingAuthorized===false&&p.physicalExecutionAuthorized===false&&p.nativeCompiled===false,'SOURCE_ONLY_BOUNDARY');
  check(p.policyHash===hash(POLICY)&&p.sourceSha256?.match(/^[a-f0-9]{64}$/),'BUILD_SOURCE_BINDING');
  check(p.compiler?.architecture==='x64'&&p.compiler?.sha256?.match(/^[a-f0-9]{64}$/)&&p.references?.length===2,'BUILD_TOOLCHAIN');
  check(p.output?.overwriteExisting===false&&p.output?.location==='FRESH_OWNER_APPROVED_TEMP_DIRECTORY','BUILD_OUTPUT_OWNERSHIP');
  check(Array.isArray(p.arguments)&&p.arguments.includes('/platform:x64')&&p.arguments.includes('/target:library')&&p.arguments.includes('/warnaserror+'),'BUILD_ARGUMENTS');
  return true;
}
