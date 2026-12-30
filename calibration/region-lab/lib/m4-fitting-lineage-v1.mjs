import { createHash } from 'node:crypto';

// Source-only validation format. Not a collector, fitter, signed registry,
// physical clock mapper, or empirical-profile activation entry point.
const check = (ok, code) => { if (!ok) throw new Error(`M4_LINEAGE_${code}`); };
const ident = x => typeof x === 'string' && x.length > 0 && x.length <= 128;
const time = x => Number.isFinite(x) && x >= 0 && x <= 1e9;
const digest = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const list = (x, max) => Array.isArray(x) && x.length <= max &&
  Array.from({ length: x.length }, (_, i) => Object.hasOwn(x, i)).every(Boolean);
function keys(x, required, optional = []) {
  check(x && typeof x === 'object' && !Array.isArray(x) &&
    required.every(k => Object.hasOwn(x, k)) &&
    Object.keys(x).every(k => required.includes(k) || optional.includes(k)), 'SCHEMA');
}
const contextKeys = ['runId','cellId','seed','protocolSha256','sourceInventorySha256','clockDomain'];
function parse(bytes, expected, name) {
  check((typeof bytes === 'string' || Buffer.isBuffer(bytes)) &&
    Buffer.byteLength(bytes) <= 4 * 1024 * 1024 && digest(expected), 'BYTE_BUDGET');
  check(sha(bytes) === expected, `HASH_${name}`);
  let value;
  try { value = JSON.parse(bytes.toString()); } catch { check(false, 'JSON'); }
  return value;
}
function artifact(value, kind, registration) {
  keys(value, ['format','origin','phase',...contextKeys,'rows']);
  check(value.format === `m4-${kind}-validation-v1` && value.origin === 'synthetic' &&
    value.phase === 'fitting' && contextKeys.every(k => value[k] === registration[k]), 'ARTIFACT_LINEAGE');
  check(list(value.rows, 10000), 'ROWS_BUDGET');
  return value.rows;
}

/** Validate independently pinned byte artifacts against a declared synthetic
 * fitting plan. The caller must supply expected hashes and exposure exclusions
 * from outside these artifacts. This verifies declared lineage, not authenticity
 * or completeness of that external trust registry. Never activates fitting. */
export function validateM4FittingEvidence(bytes, trust) {
  keys(bytes, ['registration','roots','admissions','spans']);
  keys(trust, ['expectedSha256','forbiddenRunIds','forbiddenSeeds','forbiddenArtifactSha256']);
  keys(trust.expectedSha256, ['registration','roots','admissions','spans']);
  check(list(trust.forbiddenRunIds,10000) && trust.forbiddenRunIds.every(ident) &&
    list(trust.forbiddenSeeds,10000) && trust.forbiddenSeeds.every(Number.isSafeInteger) &&
    list(trust.forbiddenArtifactSha256,10000) && trust.forbiddenArtifactSha256.every(digest), 'EXPOSURE_REGISTRY');
  for (const expected of Object.values(trust.expectedSha256))
    check(digest(expected) && !trust.forbiddenArtifactSha256.includes(expected), 'EXPOSED_ARTIFACT');
  const reg = parse(bytes.registration, trust.expectedSha256.registration, 'registration');
  keys(reg, ['format','origin','phase',...contextKeys,'windowStartMs','windowEndMs','deadlineMs','rootPlan','resources']);
  check(reg.format === 'm4-fitting-validation-registration-v1' && reg.origin === 'synthetic' &&
    reg.phase === 'fitting' && ident(reg.runId) && ident(reg.cellId) &&
    Number.isSafeInteger(reg.seed) && reg.seed >= 0 && digest(reg.protocolSha256) &&
    digest(reg.sourceInventorySha256) && ident(reg.clockDomain), 'REGISTRATION');
  check(!trust.forbiddenRunIds.includes(reg.runId) && !trust.forbiddenSeeds.includes(reg.seed), 'EXPOSED_IDENTITY');
  check(time(reg.windowStartMs) && time(reg.windowEndMs) && reg.windowEndMs > reg.windowStartMs &&
    Number.isFinite(reg.deadlineMs) && reg.deadlineMs > 0 && reg.deadlineMs <= 60000, 'WINDOW');
  check(list(reg.rootPlan,10000) && reg.rootPlan.length > 0 && list(reg.resources,64) && reg.resources.length > 0, 'PLAN');
  const resources = new Map();
  for (const r of reg.resources) {
    keys(r,['id','kind','role','slots']);
    check(ident(r.id) && !resources.has(r.id) && r.kind === 'worker' &&
      ['foreground','background'].includes(r.role) && list(r.slots,64) && r.slots.length > 0 &&
      r.slots.every(ident) && new Set(r.slots).size === r.slots.length, 'RESOURCE');
    resources.set(r.id,r);
  }
  const rootPlan = new Map(); let previous = -1;
  for (const r of reg.rootPlan) {
    keys(r,['id','scheduledMs']);
    check(ident(r.id) && !rootPlan.has(r.id) && time(r.scheduledMs) &&
      r.scheduledMs >= previous && r.scheduledMs < reg.windowEndMs &&
      time(r.scheduledMs + reg.deadlineMs), 'ROOT_PLAN');
    previous = r.scheduledMs; rootPlan.set(r.id,r);
  }
  const roots = artifact(parse(bytes.roots,trust.expectedSha256.roots,'roots'),'roots',reg);
  const admissions = artifact(parse(bytes.admissions,trust.expectedSha256.admissions,'admissions'),'admissions',reg);
  const spans = artifact(parse(bytes.spans,trust.expectedSha256.spans,'spans'),'spans',reg);
  check(roots.length === reg.rootPlan.length && spans.length === admissions.length, 'COMPLETE_COUNTS');
  const rootById = new Map();
  for (let i=0; i<roots.length; i++) {
    const r=roots[i], planned=reg.rootPlan[i];
    keys(r,['id','scheduledMs','sentMs','terminalMs','status','statusCode','serverBeginMs','serverEndMs']);
    check(r.id === planned.id && r.scheduledMs === planned.scheduledMs && !rootById.has(r.id), 'ROOT_IDENTITY');
    check(time(r.terminalMs) && r.terminalMs >= r.scheduledMs &&
      ['success','error','timeout','not_sent'].includes(r.status), 'ROOT_TERMINAL');
    const deadline=r.scheduledMs+reg.deadlineMs;
    if (r.status==='not_sent') {
      check(r.sentMs===null && r.serverBeginMs===null && r.serverEndMs===null &&
        r.statusCode===null && r.terminalMs===deadline, 'NOT_SENT');
    } else {
      check(time(r.sentMs) && r.sentMs>=r.scheduledMs && r.sentMs<deadline &&
        time(r.serverBeginMs) && time(r.serverEndMs) && r.serverBeginMs>=r.sentMs &&
        r.serverEndMs>=r.serverBeginMs && r.serverEndMs-r.serverBeginMs<=60000, 'SERVER_INTERVAL');
      if(r.status==='timeout') check(r.terminalMs===deadline && r.statusCode===null, 'TIMEOUT');
      else check(r.terminalMs<deadline && r.terminalMs>=r.serverEndMs &&
        Number.isInteger(r.statusCode) && (r.status==='success' ? r.statusCode>=200 && r.statusCode<300 : r.statusCode>=400 && r.statusCode<=599), 'OBSERVED_RESPONSE');
    }
    rootById.set(r.id,r);
  }
  const jobs=new Set(), slots=new Map(), accounted=[]; previous=-1;
  const boundaryKeys=['enqueuedMs','reservedMs','processingStartMs','processingEndMs','completionReceivedMs','slotReleasedMs'];
  for(let i=0; i<admissions.length; i++) {
    const a=admissions[i],s=spans[i];
    keys(a,['rootId','jobId','resourceId','slotId','enqueuedMs']);
    const root=rootById.get(a.rootId),resource=resources.get(a.resourceId);
    check(root && root.status!=='not_sent' && ident(a.jobId) && !jobs.has(a.jobId) &&
      resource && resource.slots.includes(a.slotId) && time(a.enqueuedMs) &&
      a.enqueuedMs>=previous && a.enqueuedMs>=root.serverBeginMs && a.enqueuedMs<=root.serverEndMs, 'ADMISSION');
    previous=a.enqueuedMs;jobs.add(a.jobId);
    keys(s,['rootId','jobId','resourceId','slotId','clockDomain',...boundaryKeys]);
    check(['rootId','jobId','resourceId','slotId','enqueuedMs'].every(k=>s[k]===a[k]) && s.clockDomain===reg.clockDomain, 'SPAN_LINEAGE');
    check(boundaryKeys.every(k=>time(s[k])) && boundaryKeys.every((k,j)=>j===0||s[k]>=s[boundaryKeys[j-1]]) &&
      s.slotReleasedMs-s.reservedMs<=60000, 'SPAN_INTERVAL');
    check(resource.role==='background'||s.slotReleasedMs<=root.serverEndMs, 'FOREGROUND_CONTAINMENT');
    const occupiedMs=s.slotReleasedMs-s.reservedMs;
    const row={...s,role:resource.role,queueWaitMs:s.reservedMs-s.enqueuedMs,occupiedMs,
      processingMs:s.processingEndMs-s.processingStartMs,
      dispatchMs:s.processingStartMs-s.reservedMs,
      completionMessagingMs:s.completionReceivedMs-s.processingEndMs,
      releaseTailMs:s.slotReleasedMs-s.completionReceivedMs};
    const slot=JSON.stringify([a.resourceId,a.slotId]);const group=slots.get(slot)??[];
    group.push(row);slots.set(slot,group);accounted.push(row);
  }
  for(const group of slots.values()) {
    const nonempty=group.filter(s=>s.slotReleasedMs>s.reservedMs).sort((a,b)=>a.reservedMs-b.reservedMs);
    for(let i=1;i<nonempty.length;i++)check(nonempty[i].reservedMs>=nonempty[i-1].slotReleasedMs,'SLOT_OVERLAP');
  }
  const residuals=[], reasons=[];
  for(const root of roots) {
    if(root.scheduledMs<reg.windowStartMs)continue;
    if(root.status!=='success'){reasons.push(`NON_SUCCESS:${root.id}:${root.status}`);continue;}
    const serverMs=root.serverEndMs-root.serverBeginMs;
    const observedMs=root.terminalMs-root.scheduledMs;
    const residualMs=observedMs-serverMs;
    check(Number.isFinite(residualMs)&&residualMs>=0&&residualMs<=60000,'RESIDUAL');
    residuals.push({rootId:root.id,serverMs,observedMs,residualMs});
  }
  if(residuals.length<200||residuals.length>10000)reasons.push('RESIDUAL_SAMPLE_COUNT');
  if(residuals.length>0&&residuals.every(r=>r.residualMs===0))reasons.push('UNRESOLVED_ZERO_CHANNEL');
  const residualEligible=reasons.length===0;
  return {format:'m4-fitting-lineage-validation-report-v1',origin:'synthetic',declaredLineageValid:true,
    activationEligible:false,residualEligible,reasons,
    // No favorable-survivor channel is exposed when any fitting root failed.
    residualCandidates:residualEligible?residuals:[],resourceSpans:accounted,
    counts:{offered:roots.length,sent:roots.filter(r=>r.sentMs!==null).length,
      successful:roots.filter(r=>r.status==='success').length,
      timeouts:roots.filter(r=>r.status==='timeout').length,
      errors:roots.filter(r=>r.status==='error').length,notSent:roots.filter(r=>r.status==='not_sent').length,
      admitted:admissions.length,completeResourceSpans:accounted.length},
    provenance:{...trust.expectedSha256},
    limitations:['Synthetic declared-lineage validation only; not physical authenticity, fresh-data certification or fitted profiles',
      'External expected hashes and exposure-registry completeness remain the caller/reviewer responsibility',
      'All timestamps must already share the declared clock domain; no worker-clock translation is inferred',
      'Complete per-admission manifest required; omitted admissions and spans together cannot be detected without an authoritative collector log',
      'Worker span containment only; no PostgreSQL, proxy mapping, residual sampling or engine integration']};
}
