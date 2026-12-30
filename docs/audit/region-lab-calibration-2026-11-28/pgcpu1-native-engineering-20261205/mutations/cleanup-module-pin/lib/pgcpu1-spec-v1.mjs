import { createHash } from 'node:crypto';
export const PGCPU1_PROPOSAL_SHA256 = '7b78939a3880986d4b13809f0fc1e7f9001ef22044e75ec5b2e15fa87c04032b';
export const PGCPU1_SQL = 'SELECT sum((g * 48271::bigint) % 2147483647::bigint)::text AS checksum FROM pg_catalog.generate_series(1::bigint, $1::bigint) AS series(g)';
export const PGCPU1_CHECKSUM = '202810434377360';
export const PGCPU1_SETTINGS = Object.freeze({jit:'off',max_parallel_workers_per_gather:'0',work_mem:'16MB',statement_timeout:'2000ms'});
export const pgCpu1Hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function loadPgCpu1Specification(bytes) {
  if (!(typeof bytes==='string'||Buffer.isBuffer(bytes)) || Buffer.byteLength(bytes)>65536 || pgCpu1Hash(bytes)!==PGCPU1_PROPOSAL_SHA256)
    throw new Error('PGCPU1_SPEC_HASH');
  const p=JSON.parse(bytes.toString());
  return Object.freeze({origin:'synthetic-engineering',proposalSha256:PGCPU1_PROPOSAL_SHA256,
    sql:p.workload.sql,parameters:Object.freeze([...p.workload.parameters]),checksum:p.workload.expectedChecksum,
    clients:2,waitingCapacity:128,deadlineMs:1000,maxTransitionMs:.25,maxRoots:50000,
    maxSerializedBytes:64*1024*1024,liveSqlAuthorized:false,physicalExecutionAuthorized:false});
}
export function pgCpu1QueryCommand() {
  return {text:PGCPU1_SQL,values:['200000']}; // Description only: no driver, socket or query execution.
}
export function isPgCpu1QueryResult(result) {
  return !!(result&&Object.keys(result).length===2&&result.rowCount===1&&Array.isArray(result.rows)&&result.rows.length===1&&
    result.rows[0]&&Object.keys(result.rows[0]).length===1&&result.rows[0].checksum===PGCPU1_CHECKSUM);
}
export function verifyPgCpu1SyntheticSetup(clients) {
  if(!Array.isArray(clients)||clients.length!==2||![0,1].every(i=>Object.hasOwn(clients,i))||clients.some((c,i)=>!c||c.id!==`c${i}`||
    !c.settings||Object.keys(c.settings).length!==4||c.settings.jit!=='off'||c.settings.max_parallel_workers_per_gather!=='0'||
    c.settings.work_mem!=='16MB'||!['2000ms','2s'].includes(c.settings.statement_timeout)||!isPgCpu1QueryResult(c.oracleResult)))
    throw new Error('PGCPU1_SETUP');
  return {valid:true,origin:'synthetic-engineering',liveSqlAuthorized:false};
}
