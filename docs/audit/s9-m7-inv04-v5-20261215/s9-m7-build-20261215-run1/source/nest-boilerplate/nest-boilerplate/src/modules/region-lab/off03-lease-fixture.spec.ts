import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Execute the real E2E test body without starting a Worker, database or service.
const source = readFileSync(resolve(process.cwd(), 'test/region-lab-s9-m6.e2e-spec.ts'), 'utf8').replace(/\r\n/g, '\n');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function leasingBody(text: string) {
  const ast = ts.createSourceFile('e2e.ts', text, ts.ScriptTarget.Latest, true);
  const found: ts.Expression[] = [];
  function visit(n: ts.Node) {
    if (ts.isCallExpression(n) && n.expression.getText(ast) === 'it' && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && n.arguments[0].text.startsWith('M6-G2.1:')) found.push(n.arguments[1]);
    ts.forEachChild(n, visit);
  }
  visit(ast);
  expect(found).toHaveLength(1);
  return found[0].getText(ast);
}
async function exercise(text: string) {
  const ids: string[] = [], token = randomUUID(), runId = randomUUID(), updates: string[] = [], durabilityChecks: string[] = [];
  let status = 'queued', expired = false;
  const checkUuid = (value: string) => { if (!uuid.test(value)) throw new Error('UUID_INPUT_REJECTED:' + value); };
  const store = {
    create: async () => ({ id: randomUUID() }),
    submit: async () => ({ run: { id: runId } }),
    claim: async (id: string) => {
      checkUuid(id); ids.push(id);
      if (status === 'queued') { status = 'running'; return { id: runId, lease_token: token }; }
      if (expired) status = 'failed';
      return null;
    },
    finish: async (id: string, lease: string) => { expect(id).toBe(runId); checkUuid(lease); if (lease === token) status = 'cancelled'; },
    getRun: async () => ({ status }),
  };
  const db = { query: async (sql: string, params?: string[]) => {
    expect(sql).toContain('lease_expires_at');
    if (sql.includes('region_lab_runs')) expect(params).toEqual([runId]);
    else expect(sql).toContain('region_lab_execution_slot');
    updates.push(sql); expired = updates.length === 2;
  } };
  const compiled = ts.transpileModule('const callback = ' + leasingBody(text) + '; callback;', { compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true });
  expect((compiled.diagnostics ?? []).filter(d => d.category === ts.DiagnosticCategory.Error)).toHaveLength(0);
  const callback = runInNewContext(compiled.outputText, { store, db, owner: { id: randomUUID() }, randomUUID, expect, buildAllFiveV2Scenario: () => ({}), durabilityChecks }, { timeout: 1000 });
  await callback();
  expect(ids).toHaveLength(3);
  expect(new Set(ids).size).toBe(3);
  expect(updates).toHaveLength(2);
  expect(status).toBe('failed');
  expect(durabilityChecks).toEqual(['M6-G2.1_PG_SLOT_FENCING_AND_EXPIRED_LEASE_NO_SILENT_RETRY']);
}
function mutateBody(before: string, after: string) {
  const body = leasingBody(source); expect(body.split(before)).toHaveLength(2);
  return source.replace(body, body.replace(before, after));
}
describe('OFF-03 leasing fixture PostgreSQL UUID contract', () => {
  it('migration declares worker and lease identifiers as UUID', () => {
    const migration = readFileSync(resolve(process.cwd(), 'src/database/migrations/1795600000000-RegionLabStorage.ts'), 'utf8');
    expect(migration).toContain('lease_token uuid'); expect(migration).toContain('worker_instance uuid');
  });
  it('actual E2E body uses valid independent identities and exercises fencing and recovery', async () => { await exercise(source); });
  for (const [label, before, after] of [
    ['first claimant', 'store.claim(randomUUID())', 'store.claim("worker-a")'],
    ['second claimant', 'expect(await store.claim(randomUUID())).toBeNull();', 'expect(await store.claim("worker-b")).toBeNull();'],
    ['recovery claimant', 'expect(await store.claim(randomUUID())).toBeNull();\n        const recovered', 'expect(await store.claim("worker-recovery")).toBeNull();\n        const recovered'],
    ['stale token', 'store.finish(claimed!.id, randomUUID(),', 'store.finish(claimed!.id, "forged-stale-token",'],
  ]) it('rejects original invalid ' + label + ' regression', async () => {
    // First and second claimant expressions occur twice; anchor the first explicitly.
    let changed: string;
    if (label === 'first claimant') changed = mutateBody('const claimed = await store.claim(randomUUID());', 'const claimed = await store.claim("worker-a");');
    else if (label === 'second claimant') changed = mutateBody('expect(await store.claim(randomUUID())).toBeNull();\n\n        // Stale', 'expect(await store.claim("worker-b")).toBeNull();\n\n        // Stale');
    else changed = mutateBody(before, after);
    await expect(exercise(changed)).rejects.toThrow('UUID_INPUT_REJECTED:');
  });
  it('valid but current token cannot masquerade as a stale-publisher check', async () => {
    const changed = mutateBody('store.finish(claimed!.id, randomUUID(),', 'store.finish(claimed!.id, claimed!.lease_token,');
    await expect(exercise(changed)).rejects.toThrow();
  });
});
