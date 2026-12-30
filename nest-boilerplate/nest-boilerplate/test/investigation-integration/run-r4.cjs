const S = require('./support-r3.cjs'), fs = require('node:fs'), path = require('node:path');
const assert = require('node:assert/strict'), http = require('node:http'), { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const c = S.load(process.argv[2]);
const { createMemoryRecorder } = require('./memory-r3.cjs');
let child, resourceFailure=false, stopReason=null, lastHostPhase=null;
const startedAt=performance.now();
const stopForMemory=reason=>{resourceFailure=true;stopReason=reason;if(child?.exitCode===null)child.kill('SIGKILL');};
const memory=createMemoryRecorder({directory:c.output,role:'parent',context:()=>({peerPid:child?.pid||null,peerPhase:lastHostPhase}),
  onViolation:()=>stopForMemory('MEMORY_GATE'),onFailure:()=>stopForMemory('MEMORY_OBSERVER_FAILED')});
memory.phase('parent.before_dependencies');
if(resourceFailure){memory.close();throw Error(stopReason);}
S.install(); S.fence(c);
const from = S.from;
const { DataSource } = S.req('typeorm'), { Client } = S.req('pg'), { JwtService } = S.req('@nestjs/jwt');
const { SnakeNamingStrategy } = from('config/database.config.ts');
const { User } = from('modules/users/entities/user.entity.ts');
const { SavedDesign } = from('modules/designs/entities/design.entity.ts');
const { SavedRun } = from('modules/designs/entities/design-run.entity.ts');
const { PostgresInvestigationStore } = from('modules/ai/investigation/investigation.store.ts');
const { calculate } = from('modules/simulation/engine/compute.ts');
const { TRAFFIC_DEFAULTS } = from('common/contracts/phase2/graph.schema.ts');
const { runSchema } = from('common/contracts/phase2/api.schema.ts');
const { investigationRecordSchema } = from('common/contracts/phase3/investigation-lifecycle.schema.ts');
memory.phase('parent.dependencies_loaded');
let db, hostNumber = 0, dispatches = 0, caseNumber=0;
const hostPids = [], events = [], tests = [], observations = [];
const report = status => S.write(c, 'result.json', { scope: 'ISOLATED_INVESTIGATION_SQL_HTTP_INTEGRATION', status,
  tests, dispatches, observations, resourceFailure, testFixturesOnly: true, productionCalibrated: false, featureComplete: false,
  redis: 'EXISTING_IN_MEMORY_TEST_SUBSTITUTE', liveModelRequests: 0, memory:memory.summary(), stopReason, runtime:S.assertCompilerFree(), revision:'R3_COMPILED_RUNTIME' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const wait = async (predicate, ms = 15000) => { const end = Date.now() + ms; while (!predicate()) { if (Date.now() >= end) throw Error('BOUNDED_WAIT_EXPIRED'); if (resourceFailure) throw Error('RESOURCE_GATE'); await sleep(50); } };
function api(method, route, fixture, body, headers = {}) {
  const bytes = body === undefined ? null : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: c.host, port: c.httpPort, method, path: route,
      headers: { ...(fixture ? { Authorization: 'Bearer ' + fixture.token } : {}), ...(bytes ? { 'Content-Type': 'application/json', 'Content-Length': bytes.length } : {}), ...headers } }, res => {
      const chunks = []; let total = 0;
      res.on('data', chunk => { total += chunk.length; if (total > 2 * 1024 * 1024) req.destroy(new Error('HTTP_RESULT_LIMIT')); else chunks.push(chunk); });
      res.on('end', () => { try { resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); } catch (e) { reject(e); } });
    });
    req.setTimeout(35000, () => req.destroy(new Error('HTTP_DEADLINE'))); req.on('error', reject); if (bytes) req.write(bytes); req.end();
  });
}
function expectStatus(response, status) { assert.equal(response.status, status, 'HTTP_STATUS_' + response.status + '_EXPECTED_' + status); return response.body.data; }
const route = id => '/v1/ai/investigations' + (id ? '/' + id : '');
async function check(name, work) {
  memory.phase('parent.case_'+(++caseNumber));
  try { await work(); tests.push({ name, status: 'PASS' }); report('IN_PROGRESS'); }
  catch (error) { tests.push({ name, status: 'FAIL', error: error.code || error.name, message: String(error.message).slice(0, 220) }); report('FAILED'); throw error; }
}
async function startHost() {
  const hostScript = path.join(__dirname, 'host-r3.cjs');
  const number = ++hostNumber, log = fs.openSync(path.join(c.output, 'host-' + number + '.log'), 'a');
  lastHostPhase=null;
  child = spawn(process.execPath, ['--max-old-space-size=384', hostScript, process.argv[2]],
    { cwd: c.output, env: process.env, windowsHide: true, stdio: ['ignore', log, log, 'ipc'] }); fs.closeSync(log);
  hostPids.push({ pid: child.pid, parentPid: process.pid, script: hostScript, config: path.resolve(process.argv[2]) });
  S.write(c, 'host-pids.json', hostPids);
  memory.phase('parent.host_spawned');
  child.on('message', event => { if(event.event==='memory-phase')lastHostPhase=event.phase; events.push({ host: number, ...event }); if (event.event === 'dispatch') dispatches++; });
  child.on('error', error => events.push({ host: number, event: 'spawn-error', name: error.name }));
  child.on('exit', (code, signal) => events.push({ host: number, event: 'exit', code, signal }));
  await wait(() => events.some(e => e.host === number && ['ready', 'host-error', 'spawn-error', 'exit'].includes(e.event)), 30000);
  assert.ok(events.some(e => e.host === number && e.event === 'ready'), 'HOST_BOOTSTRAP_FAILED');
}
async function mode(value) { const start = events.length; child.send({ type: 'mode', mode: value }); await wait(() => events.slice(start).some(e => e.event === 'mode-set' && e.mode === value)); }
async function stopHost(abrupt = false) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const owned = child; if (abrupt) owned.kill('SIGKILL'); else owned.send({ type: 'shutdown' });
  await wait(() => owned.exitCode !== null || owned.signalCode !== null, 8000);
}
async function fixture() {
  const id = randomUUID(), now = new Date();
  await db.getRepository(User).save({ id, email: 'integration-' + id + '@example.test', displayName: 'Integration fixture', passwordHash: null, username: null, role: 'user', accountStatus: 'active', sessionsRevokedAt: null });
  const token = new JwtService({ secret: S.secret }).sign({ typ: 'access', sub: id, email: 'fixture@example.test', role: 'user', jti: randomUUID() }, { expiresIn: 600 });
  const snapshot = { schemaVersion: 1, traffic: { ...TRAFFIC_DEFAULTS, rps: 300 }, graph: {
    nodes: [ { id: 'users', label: 'Users', type: 'client', x: 0, y: 0, props: { region: 'us-east' } },
      { id: 'app', label: 'Application', type: 'app', x: 100, y: 0, props: { replicas: 2, capacity: 600, region: 'eu-west' } },
      { id: 'db', label: 'Database', type: 'db', x: 200, y: 0, props: { capacity: 2000, region: 'us-east' } } ],
    edges: [{ id: 'e1', from: 'users', to: 'app' }, { id: 'e2', from: 'app', to: 'db' }] } };
  const designId = randomUUID(), runId = randomUUID(), result = calculate({ kind: 'simulation', snapshot }); assert.ok(result.output);
  await db.getRepository(SavedDesign).save({ id: designId, ownerId: id, name: 'Isolated Investigation', description: 'Fixture only', source: 'blank', templateId: null, ...snapshot, revision: 1, createdAt: now, updatedAt: now, archivedAt: null });
  const payload = runSchema.parse({ id: runId, designId, requestId: randomUUID(), designRevision: 1, fingerprint: result.fingerprint, engineVersion: result.engineVersion,
    kind: 'simulation', snapshot, createdAt: now.toISOString(), completedAt: now.toISOString(), status: 'completed', result: result.output, failure: null });
  await db.getRepository(SavedRun).save({ id: runId, designId, requestId: payload.requestId, status: 'completed', createdAt: now, completedAt: now, payload });
  return { ownerId: id, token, snapshot, designId, runId, baseline: payload };
}
async function planned(f, kinds = ['replicas', 'capacity', 'rps']) {
  const request = { designId: f.designId, runId: f.runId, expectedRevision: 1, question: 'Why is modeled latency high?', requestId: randomUUID() };
  const record = expectStatus(await api('POST', route(), f, request), 200);
  const candidates = kinds.map(kind => record.packet.candidates.find(candidate => candidate.change.kind === kind)); assert.ok(candidates.every(Boolean));
  const proposal = { status: 'proposed', reason: 'NONE', hypotheses: candidates.map((candidate, i) => ({ id: 'h' + i, statement: 'A bounded hypothesis', evidenceIds: ['fact_p95'], candidateId: candidate.id, expectedSignal: 'uncertain' })) };
  const plan = expectStatus(await api('POST', route(record.id) + '/plan', f, { proposal }), 200);
  const approval = { expectedPlanRevision: 1, planHash: plan.plan.hash, requestId: randomUUID(), candidateIds: candidates.map(candidate => candidate.id) };
  return { record: plan, approval, request, proposal };
}

async function main() {
  memory.phase('parent.database_prepare');
  if(resourceFailure)throw Error(stopReason);
  report('IN_PROGRESS');
  const admin = new Client({ host: c.host, port: c.pgPort, user: c.user, password: 'fixture-only', database: 'postgres', connectionTimeoutMillis: 1000, statement_timeout: 2000 });
  await admin.connect(); try { await S.verifyCluster(admin, c); await admin.query('CREATE DATABASE "sf_investigation_i1"'); } finally { await admin.end(); }
  db = new DataSource({ ...S.options(c), namingStrategy: new SnakeNamingStrategy(), entities: [path.join(S.runtime, 'src/modules/**/entities/*.entity.js')], migrations: [path.join(S.runtime, 'src/database/migrations/*.js')] });
  await db.initialize(); await S.verifyCluster(db, c);
  await check('fresh schema plus Investigation migration apply/rollback/reapply', async () => {
    const applied = await db.runMigrations(); assert.equal(applied.at(-1).name, 'AiInvestigations1797500000000');
    assert.equal((await db.query("SELECT to_regclass('public.ai_investigations') AS name"))[0].name, 'ai_investigations');
    await db.undoLastMigration(); assert.equal((await db.query("SELECT to_regclass('public.ai_investigations') AS name"))[0].name, null);
    const reapplied = await db.runMigrations(); assert.equal(reapplied.length, 1); assert.equal(reapplied[0].name, 'AiInvestigations1797500000000');
  });
  await startHost();
  const owner = await fixture(), stranger = await fixture(); let healthy;
  await check('JWT authentication, CSRF, strict inputs and no-store responses', async () => {
    expectStatus(await api('GET', route()), 401);
    expectStatus(await api('GET', route(), { token: 'not-a-signed-token' }), 401);
    expectStatus(await api('POST', route(), owner, {}, { Origin: 'https://untrusted.example' }), 403);
    expectStatus(await api('POST', route(), owner, { designId: owner.designId, runId: owner.runId, expectedRevision: 1, question: 'Why?', requestId: randomUUID(), ownerId: stranger.ownerId }), 422);
    const response = await api('GET', route(), owner); expectStatus(response, 200); assert.match(response.headers['cache-control'], /no-store/);
  });
  await check('create, freeze, reopen and owner-isolate the saved investigation', async () => {
    healthy = await planned(owner); const id = healthy.record.id;
    const reopened = investigationRecordSchema.parse(expectStatus(await api('GET', route(id), owner), 200));
    assert.equal(reopened.plan.hash, healthy.record.plan.hash); assert.equal(reopened.proposalOrigin, 'user_reviewed_not_model_generated');
    for (const [method, suffix, body] of [['GET', '', undefined], ['POST', '/plan', { proposal: healthy.proposal }], ['POST', '/execute', healthy.approval], ['POST', '/cancel', undefined]])
      expectStatus(await api(method, route(id) + suffix, stranger, body), 403);
    const listed = expectStatus(await api('GET', route(), stranger), 200); assert.equal(listed.data.length, 0);
  });
  await check('simultaneous create requests use one persisted owner/request key', async () => {
    const before = (await db.query('SELECT count(*)::int AS n FROM ai_investigations WHERE owner_id=$1', [owner.ownerId]))[0].n;
    const body = { ...healthy.request, requestId: randomUUID() };
    const replies = await Promise.all([api('POST', route(), owner, body), api('POST', route(), owner, body)]);
    assert.equal(expectStatus(replies[0], 200).id, expectStatus(replies[1], 200).id);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ai_investigations WHERE owner_id=$1', [owner.ownerId]))[0].n, before + 1);
    expectStatus(await api('POST', route(), owner, { ...body, question: 'A conflicting request' }), 409);
  });
  await check('real PostgreSQL rollback leaves the saved record unchanged', async () => {
    const store = new PostgresInvestigationStore(db);
    await assert.rejects(store.transaction(owner.ownerId, async tx => { const value = await tx.get(healthy.record.id); value.record.question = 'ROLLBACK_SENTINEL'; await tx.save(value); throw Error('ROLLBACK_SENTINEL'); }), /ROLLBACK_SENTINEL/);
    assert.equal(expectStatus(await api('GET', route(healthy.record.id), owner), 200).question, healthy.record.question);
  });
  await check('stale plans are refused before execution receipt consumption', async () => {
    await db.query('UPDATE designs SET revision=2 WHERE id=$1', [owner.designId]);
    expectStatus(await api('POST', route(healthy.record.id) + '/execute', owner, healthy.approval), 409);
    assert.equal(expectStatus(await api('GET', route(healthy.record.id), owner), 200).approval, null);
    await db.query('UPDATE designs SET revision=1 WHERE id=$1', [owner.designId]);
  });
  await check('real preview workers retain all results and separate RPS sensitivity', async () => {
    await mode('healthy'); const before = dispatches;
    const result = investigationRecordSchema.parse(expectStatus(await api('POST', route(healthy.record.id) + '/execute', owner, healthy.approval), 200));
    assert.equal(result.status, 'completed'); assert.equal(result.outcomes.length, 3); assert.ok(result.outcomes.every(o => o.state === 'completed' && o.summary));
    assert.equal(result.outcomes[2].comparison, 'changed_workload'); assert.equal(result.outcomes[2].deltas, null); assert.equal(dispatches, before + 3);
    const replay = expectStatus(await api('POST', route(healthy.record.id) + '/execute', owner, healthy.approval), 200);
    assert.deepEqual(replay.outcomes, result.outcomes); assert.equal(dispatches, before + 3); observations.push(result);
  });
  await check('PostgreSQL one-running index rejects a second running row atomically', async () => {
    const second = expectStatus(await api('POST', route(), stranger, { designId: stranger.designId, runId: stranger.runId, expectedRevision: 1, question: 'Constraint fixture', requestId: randomUUID() }), 200);
    await assert.rejects(db.transaction(async m => {
      await m.query("UPDATE ai_investigations SET status='running' WHERE id=$1", [healthy.record.id]);
      await m.query("UPDATE ai_investigations SET status='running' WHERE id=$1", [second.id]);
    }), error => (error.driverError?.code || error.code) === '23505');
    assert.equal(expectStatus(await api('GET', route(healthy.record.id), owner), 200).status, 'completed');
  });
  await check('concurrent approval replay and cancellation retain every selected outcome', async () => {
    const f = await fixture(), p = await planned(f); await mode('pause'); const before = dispatches, eventStart = events.length;
    const work = api('POST', route(p.record.id) + '/execute', f, p.approval);
    await wait(() => events.slice(eventStart).some(e => e.event === 'paused'));
    assert.equal(expectStatus(await api('POST', route(p.record.id) + '/execute', f, p.approval), 200).status, 'running');
    expectStatus(await api('POST', route(p.record.id) + '/cancel', f), 200);
    const result = investigationRecordSchema.parse(expectStatus(await work, 200));
    assert.equal(result.status, 'cancelled'); assert.equal(result.outcomes.length, 3); assert.ok(result.outcomes.every(o => o.state === 'cancelled'));
    assert.equal(dispatches, before + 1); expectStatus(await api('POST', route(p.record.id) + '/execute', f, p.approval), 200); assert.equal(dispatches, before + 1); observations.push(result);
  });
  await check('an owned real worker crash is retained while later approved tests complete', async () => {
    const f = await fixture(), p = await planned(f); await mode('crash'); const before = dispatches;
    const result = investigationRecordSchema.parse(expectStatus(await api('POST', route(p.record.id) + '/execute', f, p.approval), 200));
    assert.equal(result.status, 'partial'); assert.deepEqual(result.outcomes.map(o => o.state), ['failed', 'completed', 'completed']);
    assert.equal(dispatches, before + 3); observations.push(result);
  });
  await check('abrupt API-process loss and restart never redispatch a consumed receipt', async () => {
    const f = await fixture(), p = await planned(f); await mode('pause'); const before = dispatches, eventStart = events.length;
    const connection = api('POST', route(p.record.id) + '/execute', f, p.approval).then(value => ({ value }), error => ({ error: error.code || error.name }));
    await wait(() => events.slice(eventStart).some(e => e.event === 'paused'));
    const saved = expectStatus(await api('GET', route(p.record.id), f), 200); assert.ok(saved.approval); assert.equal(saved.outcomes[0].state, 'running');
    await stopHost(true); await connection; await startHost();
    const beforeExpiry = expectStatus(await api('POST', route(p.record.id) + '/execute', f, p.approval), 200);
    assert.ok(['running', 'interrupted'].includes(beforeExpiry.status)); assert.equal(dispatches, before + 1);
    const remaining = Math.max(0, Date.parse(saved.deadlineAt) - Date.now() + 300); assert.ok(remaining <= 31000); await sleep(remaining);
    const after = investigationRecordSchema.parse(expectStatus(await api('GET', route(p.record.id), f), 200));
    assert.equal(after.status, 'interrupted'); assert.ok(after.outcomes.every(o => o.state === 'inconclusive' && o.reason === 'INTERRUPTED'));
    expectStatus(await api('POST', route(p.record.id) + '/execute', f, p.approval), 200); assert.equal(dispatches, before + 1); observations.push(after);
  });
  await check('HTTP throttling rejects excessive requests', async () => {
    let limited = false; for (let i = 0; i < 125; i++) { const response = await api('GET', route(), owner); if (response.status === 429) { limited = true; break; } expectStatus(response, 200); }
    assert.equal(limited, true);
  });
  await stopHost(); memory.phase('parent.completed'); memory.close(); assert.equal(resourceFailure, false, stopReason || 'RESOURCE_GATE'); S.write(c, 'events.json', events); report('INTEGRATION_PASSED');
}
const deadline=setTimeout(()=>{resourceFailure=true;stopReason='RUNNER_DEADLINE';if(child?.exitCode===null)child.kill('SIGKILL');},Math.max(0,180000-(performance.now()-startedAt)));
main().catch(error=>{
  tests.push({name:'runner',status:'FAIL',error:stopReason||error.code||error.name,message:String(error.message).slice(0,220)});
  memory.phase('parent.failed');report('FAILED');process.exitCode=2;
}).finally(async()=>{
  clearTimeout(deadline);
  try{await stopHost();}catch{if(child?.exitCode===null)child.kill('SIGKILL');}
  if(db?.isInitialized)await db.destroy();memory.close();S.write(c,'events.json',events);
  console.log(JSON.stringify({directory:c.output,status:tests.some(t=>t.status==='FAIL')?'FAILED':'INTEGRATION_PASSED',passed:tests.filter(t=>t.status==='PASS').length,stopReason,runtimeQualified:false,featureComplete:false}));
});
