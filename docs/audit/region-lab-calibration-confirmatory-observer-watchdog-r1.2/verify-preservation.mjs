// Read-only compatibility check. Reuse the reviewed R1 hash-only preservation
// routine and design verifier. Never import or run its campaign driver.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const home = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(home,'../../..');
const HERE = path.resolve(ROOT,'docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/');
const readJSON = f => JSON.parse(fs.readFileSync(path.join(home,f),'utf8'));
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function verifyBaseline() {
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'baseline-manifest.json'), 'utf8'));
  let candidateBad = 0, auditBad = 0, reviewedBad = 0, p12Bad = 0;
  for (const [rel, h] of Object.entries(manifest.p13R11Candidate)) {
    if (sha256File(path.join(ROOT, rel)) !== h) candidateBad++;
  }
  for (const [rel, h] of Object.entries(manifest.p13R11Audit)) {
    if (sha256File(path.join(ROOT, rel)) !== h) auditBad++;
  }
  for (const [rel, h] of Object.entries(manifest.reviewedWatchdogSources)) {
    if (sha256File(path.join(ROOT, rel)) !== h) reviewedBad++;
  }
  const execDir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  for (const [name, h] of Object.entries(manifest.frozenP12)) {
    if (sha256File(path.join(execDir, name)) !== h) p12Bad++;
  }
  const pkt = JSON.parse(fs.readFileSync(path.join(execDir, 'packet.json'), 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(execDir, 'approval.confirmatory.json'), 'utf8'));
  let badPins = 0;
  for (const pin of pkt.pinnedFiles) {
    if (sha256File(path.join(ROOT, pin.path)) !== pin.sha256) badPins++;
  }
  const tplFiles = fs.readdirSync(execDir).filter(f => f.startsWith('continuation.') && f.endsWith('.json'));
  let badTemplates = 0;
  for (const f of tplFiles) {
    const t = JSON.parse(fs.readFileSync(path.join(execDir, f), 'utf8'));
    if (t.templateOnly !== true || t.authorized !== false || t.ownerApproved !== false) badTemplates++;
  }
  const runsAbsent = !fs.existsSync(path.join(execDir, 'runs'));
  const attemptsAbsent = !fs.existsSync(path.join(execDir, 'attempts'));
  const ok =
    candidateBad === 0 && auditBad === 0 && reviewedBad === 0 && p12Bad === 0 &&
    badPins === 0 && badTemplates === 0 &&
    app.authorized === false && app.attemptsAuthorized === 0 &&
    runsAbsent && attemptsAbsent;
  return {
    ok,
    candidateTotal: Object.keys(manifest.p13R11Candidate).length, candidateBad,
    auditTotal: Object.keys(manifest.p13R11Audit).length, auditBad,
    reviewedTotal: Object.keys(manifest.reviewedWatchdogSources).length, reviewedBad,
    p12Bad, pinsTotal: pkt.pinnedFiles.length, badPins,
    templatesCount: tplFiles.length, badTemplates,
    authorized: app.authorized, attemptsAuthorized: app.attemptsAuthorized,
    runsAbsent, attemptsAbsent,
  };
}

function verifyPreservation() {
  const archiveDirs = [
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-initial',
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-v2',
    ...Array.from({ length: 11 }, (_, i) => `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p${i + 1}`),
    'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/archive-p13-r2-baseline',
  ];
  let totalFiles = 0, badArchives = 0;
  for (const rel of archiveDirs) {
    const dir = path.join(ROOT, rel);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const files = manifest.files ?? manifest.entries ?? [];
    for (const f of files) {
      const name = f.archivedFile ?? f.archived ?? f.archivedPath ?? f.path ?? f.file ?? f.name ?? f.relPath;
      const fp = path.join(dir, name);
      if (!fs.existsSync(fp) || sha256File(fp) !== f.sha256) badArchives++;
    }
    totalFiles += files.length;
  }
  const pres = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-design-r1/preservation.json'), 'utf8'));
  let protectedBad = 0;
  for (const f of pres.files) {
    if (!fs.existsSync(path.join(ROOT, f.path)) || sha256File(path.join(ROOT, f.path)) !== f.sha256) protectedBad++;
  }
  const v6Path = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll';
  const v6Sha = fs.existsSync(v6Path) ? sha256File(v6Path) : null;
  const v9Packet = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/packet.json'), 'utf8'));
  let v9Bad = 0;
  for (const pin of v9Packet.pinnedFiles) {
    if (!fs.existsSync(path.join(ROOT, pin.path)) || sha256File(path.join(ROOT, pin.path)) !== pin.sha256) v9Bad++;
  }
  const followupRecordsCount = fs.readdirSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records')).filter(f => f.endsWith('.json')).length;
  const empSha = sha256File(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json'));
  const slot3Exists = fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json'));
  const vd = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=256', path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs')], { encoding: 'utf8', timeout: 60000 }));
  return {
    archivesTotal: archiveDirs.length, archivesFilesTotal: totalFiles, badArchives,
    protectedTotal: pres.files.length, protectedBad,
    v6Sha256: v6Sha, v6Matches: v6Sha === 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a',
    v9PinsTotal: v9Packet.pinnedFiles.length, v9Bad,
    followupRecordsCount, empiricalAnalysisSha256: empSha,
    empiricalAnalysisMatches: empSha === '267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d',
    attemptSlot3Absent: !slot3Exists,
    designVerifier: { designSha256: vd.designSha256, checksPassed: vd.checksPassed, invalidDesignsRejected: vd.invalidDesignsRejected },
  };
}


const hashes = readJSON('baseline.json').baseline;
const changed = Object.keys(hashes).filter(f=> !f.startsWith('docs/') || f.startsWith('docs/audit/') ||
   f.includes('REGION-LAB-CALIBRATION-CONFIRMATORY-ADAPTER')).filter(f=>sha256File(path.resolve(ROOT,f))!==hashes[f]);
assert.deepEqual(changed,[]);
const baseline = verifyBaseline();
assert.equal(baseline.ok,true);
const preservation = verifyPreservation();
const ref = JSON.parse(fs.readFileSync(path.join(HERE,'review-evidence.json'))).preservation;
assert.deepEqual(preservation,ref);
const frozen = path.resolve(ROOT,'docs/audit/region-lab-calibration-confirmatory-exec-r1/');
const packet = JSON.parse(fs.readFileSync(path.join(frozen,'packet.json')));
const receipt = JSON.parse(fs.readFileSync(path.join(frozen,'approval.confirmatory.json')));
const packetSha256 = sha256File(path.join(frozen,'packet.json'));
assert.equal(receipt.packetSha256,packetSha256);
assert(Object.values(packet.authorization).every(x=>x===false || x===0));
assert.equal(receipt.authorized,false);
assert.equal(receipt.attemptsAuthorized,0);
assert.equal(packet.pinnedFiles.length,37);
assert.equal(new Set(packet.pinnedFiles.map(p=>p.path)).size,37);
const templates = fs.readdirSync(frozen).filter(f=>f.startsWith('continuation.') && f.endsWith('.json'));
assert.equal(templates.length,6);
for(const f of templates){
  const t = JSON.parse(fs.readFileSync(path.join(frozen,f)));
  assert.equal(t.packetSha256,packetSha256);
  assert(t.authorized===false && t.ownerApproved===false && t.templateOnly===true);
}
assert(!fs.existsSync(path.join(frozen,'runs'))&&!fs.existsSync(path.join(frozen,'attempts')));
console.log(JSON.stringify({packetSha256,baseline,preservation,changed},null,2));
