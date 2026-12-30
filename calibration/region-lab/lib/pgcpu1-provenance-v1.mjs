import { PGCPU1_PROPOSAL_SHA256,pgCpu1Hash,loadPgCpu1Specification } from './pgcpu1-spec-v1.mjs';
const check=(ok,code)=>{if(!ok)throw new Error(`PGCPU1_PROVENANCE_${code}`);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}$/.test(x);
function parse(bytes,pin,cap){check((typeof bytes==='string'||Buffer.isBuffer(bytes))&&Buffer.byteLength(bytes)<=cap&&hash(pin)&&pgCpu1Hash(bytes)===pin,'BYTES');
  try{return JSON.parse(bytes.toString());}catch{throw new Error('PGCPU1_PROVENANCE_JSON');}}
export function verifyPgCpu1SyntheticBundle({proposalBytes,registrationBytes,manifestBytes,artifacts},trust){
  loadPgCpu1Specification(proposalBytes);const proposal=JSON.parse(proposalBytes.toString());
  check(trust&&id(trust.runId)&&hash(trust.sourceInventorySha256)&&Array.isArray(trust.excludedRunIds)&&
    trust.excludedRunIds.every(id)&&Array.isArray(trust.excludedSeeds)&&trust.excludedSeeds.every(Number.isSafeInteger)&&
    Array.isArray(trust.excludedArtifactHashes)&&trust.excludedArtifactHashes.every(hash)&&!trust.excludedRunIds.includes(trust.runId),'TRUST');
  const registration=parse(registrationBytes,trust.registrationSha256,16*1024*1024),manifest=parse(manifestBytes,trust.manifestSha256,65536);
  check(registration?.format==='pgcpu1-synthetic-registration-v1'&&manifest?.format==='pgcpu1-synthetic-manifest-v1'&&
    [registration,manifest].every(x=>x.origin==='synthetic-engineering'&&x.phase==='qualification'&&x.runId===trust.runId&&
      x.proposalSha256===PGCPU1_PROPOSAL_SHA256&&x.sourceInventorySha256===trust.sourceInventorySha256),'CONTEXT');
  check(manifest.registrationSha256===trust.registrationSha256&&Array.isArray(registration.cells)&&registration.cells.length===9&&
    Array.isArray(manifest.files)&&manifest.files.length===9&&artifacts&&typeof artifacts==='object'&&!Array.isArray(artifacts)&&Object.keys(artifacts).length===9,'MANIFEST_COUNT');
  for(const h of [trust.registrationSha256,trust.manifestSha256])check(!trust.excludedArtifactHashes.includes(h),'EXPOSED_HASH');
  const cells=[];let total=0;
  for(let i=0;i<9;i++){
    const expected=proposal.qualification.cells[i],r=registration.cells[i],f=manifest.files[i];
    check(r&&r.cellId===expected.cellId&&r.seed===expected.seed&&r.rps===expected.rps&&!trust.excludedSeeds.includes(r.seed)&&
      typeof r.clockDomain==='string'&&r.clockDomain.length>0&&typeof r.parentClockDomain==='string'&&r.parentClockDomain.length>0&&Array.isArray(r.plan)&&r.plan.length<=50000,'REGISTERED_CELL');
    const name=`cells/${expected.cellId}.json`;
    check(f&&f.name===name&&hash(f.sha256)&&!trust.excludedArtifactHashes.includes(f.sha256)&&Object.hasOwn(artifacts,name),'FILE_IDENTITY');
    const bytes=artifacts[name];check((typeof bytes==='string'||Buffer.isBuffer(bytes))&&f.bytes===Buffer.byteLength(bytes),'FILE_LENGTH');
    total+=f.bytes;check(total<=128*1024*1024,'TOTAL_BYTES');
    const cell=parse(bytes,f.sha256,16*1024*1024);
    check(cell?.origin==='synthetic-engineering'&&cell.runId===trust.runId&&cell.cellId===r.cellId&&cell.seed===r.seed&&cell.rps===r.rps&&
      cell.state?.runId===`${trust.runId}-${r.cellId}`&&cell.state.clockDomain===r.clockDomain&&cell.clockProof?.parentDomain===r.parentClockDomain&&JSON.stringify(cell.state.plan)===JSON.stringify(r.plan),'CELL_PLAN');
    cells.push(cell);
  }
  return {proposal,registration,cells,provenance:{proposalSha256:PGCPU1_PROPOSAL_SHA256,registrationSha256:trust.registrationSha256,
    manifestSha256:trust.manifestSha256,sourceInventorySha256:trust.sourceInventorySha256},physicalExecutionAuthorized:false};
}
export function assertPgCpu1PhysicalStartAllowed(){throw new Error('PGCPU1_PHYSICAL_BINDING_UNAVAILABLE');}
