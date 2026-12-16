const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { consumed, root, rawHash } = require('./registry.cjs'); const { snapshot, imageSourceHash } = require('./source-manifest.cjs'); const { command, dockerEnvironment } = require('./process-runner.cjs');
function buildPlan(source, runId) { const context = { api: 'nest-boilerplate/nest-boilerplate', web: 'web', proxy: 'deploy/caddy' }; return ['api','web','proxy'].map(name => ({ name, tag: 'stressforge-s9-m7-' + name + ':' + runId, args: ['build', '--label', 'sf.stage9.run=' + runId, ...(name === 'web' ? ['--build-arg','NEXT_PUBLIC_API_URL=https://localhost:15443/v1'] : []), ...(name === 'proxy' ? [] : ['--target','production']), '--tag', 'stressforge-s9-m7-' + name + ':' + runId, path.join(source,context[name])] })); }
function assertTagAbsent(code,text) { if(code===0)throw Error('RELEASE_TAG_ALREADY_EXISTS'); if(code!==1 || !/No such image|No such object/i.test(text))throw Error('IMAGE_ABSENCE_UNPROVEN'); }
function loadConsumedInv04(file) { const { packet:p, sha256:packetSha256 } = consumed(file); assert.equal(p.invocationId,'INV-04'); const dir=path.dirname(file), marker=JSON.parse(fs.readFileSync(path.join(dir,'invocation-consumed.json'))); assert.equal(marker.packetSha256,packetSha256); assert.equal(marker.consumed,true); return { p, packetSha256, dir, run:path.join(dir,p.runId), source:path.join(dir,p.runId,'source') }; }
function initBuild(file) {
  const { p, packetSha256, run, source } = loadConsumedInv04(file);
  fs.mkdirSync(run);
  if (p.sourcePolicy === 'CANDIDATE_SOURCE_V2') require('./candidate-manifest.cjs').snapshotCandidate(root, source, p.sourcePins);
  else snapshot(root, source, p.sourcePins);
  return { initialized:true, runId:p.runId, packetSha256, sourcePins:p.sourcePins.length };
}
async function runBuildStep(file, stepName, deps = {}) {
  const { p, run, source } = loadConsumedInv04(file);
  const order = ['api','web','proxy'], idx = order.indexOf(stepName);
  assert.ok(idx >= 0, 'UNKNOWN_BUILD_STEP');
  assert.ok(fs.existsSync(source), 'BUILD_SNAPSHOT_MISSING');
  for (let i = 0; i < idx; i++) assert.ok(fs.existsSync(path.join(run, 'step-' + order[i] + '.json')), 'BUILD_STEP_OUT_OF_ORDER:' + order[i]);
  const step = buildPlan(source, p.runId)[idx];
  const sourceManifestSha256 = imageSourceHash(p.sourcePins);
  const invokeRaw = deps.command ?? command, invoke = (_file, args, options) => invokeRaw(p.docker.path, args, { ...options, env: dockerEnvironment(process.env) });
  const stepTimeoutMs = Math.min(Number(deps.timeoutMs ?? 720000), 900000);
  const absence = path.join(run, 'absence-' + step.name + '.log');
  const absent = await invoke('docker', ['image', 'inspect', step.tag], { cwd: source, log: absence, timeoutMs: 30000, allowedCodes: [0, 1] });
  assertTagAbsent(absent.code, fs.readFileSync(absence, 'utf8'));
  await invoke('docker', step.args, { cwd: source, log: path.join(run, 'build-' + step.name + '.log'), timeoutMs: stepTimeoutMs, allowedCodes: [0] });
  const inspect = path.join(run, 'inspect-' + step.name + '.log');
  await invoke('docker', ['image', 'inspect', '--format', '{{json .}}', step.tag], { cwd: source, log: inspect, timeoutMs: 30000, allowedCodes: [0] });
  const raw = JSON.parse(fs.readFileSync(inspect, 'utf8'));
  assert.match(raw.Id, /^sha256:[a-f0-9]{64}$/);
  assert.equal(raw.Os, 'linux');
  assert.equal(raw.Config.User, step.name === 'proxy' ? '1000:1000' : 'node');
  assert.equal(raw.Config.Labels['sf.stage9.run'], p.runId);
  const entry = { imageId: raw.Id, repoDigests: raw.RepoDigests ?? [], sourceManifestSha256, user: raw.Config.User };
  fs.writeFileSync(path.join(run, 'step-' + step.name + '.json'), JSON.stringify(entry, null, 2) + '\n', { flag: 'wx' });
  return { step: step.name, imageId: entry.imageId, user: entry.user };
}
function finalizeBuild(file) {
  const { p, packetSha256, run } = loadConsumedInv04(file);
  const sourceManifestSha256 = imageSourceHash(p.sourcePins);
  const verificationSourceManifestSha256 = rawHash(Buffer.from(JSON.stringify(p.sourcePins)));
  const images = { sourceManifestSha256, verificationSourceManifestSha256, identityKind: 'LOCAL_IMAGE_CONFIG_ID', packetSha256, productionCalibrated: false, releaseScope: 'ISOLATED_VERIFICATION_ONLY', cleanGitCommitRecorded: false };
  for (const name of ['api','web','proxy']) {
    const entry = JSON.parse(fs.readFileSync(path.join(run, 'step-' + name + '.json'), 'utf8'));
    assert.match(entry.imageId, /^sha256:[a-f0-9]{64}$/);
    assert.equal(entry.sourceManifestSha256, sourceManifestSha256);
    images[name] = entry;
  }
  fs.writeFileSync(path.join(run, 'image-manifest.json'), JSON.stringify(images, null, 2) + '\n', { flag: 'wx' });
  const proof = { format: 'SF_INV04_BUILD_RESULT_V1', buildsPassed: true, sourceManifestSha256, packetSha256, productionCalibrated: false, stage9Complete: false };
  fs.writeFileSync(path.join(run, 'build-result.json'), JSON.stringify(proof, null, 2) + '\n', { flag: 'wx' });
  return proof;
}
async function executeBuild(file, deps = {}) {
  initBuild(file);
  for (const name of ['api','web','proxy']) await runBuildStep(file, name, deps);
  return finalizeBuild(file);
}
if(require.main===module) {
  const [mode,file,arg]=process.argv.slice(2);
  let task;
  if(mode==='--run') task=executeBuild(file);
  else if(mode==='--init') task=Promise.resolve(initBuild(file));
  else if(mode==='--step') task=runBuildStep(file,arg);
  else if(mode==='--finalize') task=Promise.resolve(finalizeBuild(file));
  else throw Error('Explicit --run/--init/--step/--finalize and consumed authority required');
  task.then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error('INV04_BUILD_FAILED_PRESERVE_EVIDENCE_NO_RETRY:'+(e&&e.message?e.message:String(e)));process.exitCode=2;});
}
module.exports={buildPlan,executeBuild,initBuild,runBuildStep,finalizeBuild,assertTagAbsent};
