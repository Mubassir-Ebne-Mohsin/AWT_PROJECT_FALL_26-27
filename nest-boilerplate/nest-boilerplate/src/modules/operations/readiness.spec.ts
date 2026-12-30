import { boundedProbe, collectOperations, OPERATIONS_POLICY, OperationsDependencies } from './readiness';
import { RegionJobs } from '../region-lab/region-jobs.service';
const now = 2000000000000;
function fixture(patch: Partial<OperationsDependencies> = {}): OperationsDependencies { return {
  query: async sql => sql === 'SELECT 1' ? [{ value: 1 }] : [{ queued: 1, running: 0, failed_hour: 2 }],
  pendingMigrations: async () => false, ping: async () => 'PONG',
  heartbeat: async () => ({ format: 'SF_WORKER_HEARTBEAT_V1', observedAt: now, dispatchEnabled: true, state: 'idle' }),
  backup: async () => ({ format: 'SF_VERIFIED_BACKUP_V1', verifiedAt: now, dumpSha256: 'a'.repeat(64), restoreVerified: true }), ...patch,
}; }
describe('private operator readiness', () => {
  it('reports aggregates without credentials or owner data', async () => { const r = await collectOperations(fixture(), now); expect(r.ready).toBe(true); expect(r.queue).toEqual({ queued: 1, running: 0, failedLastHour: 2 }); expect(JSON.stringify(r)).not.toMatch(/password|lease_token|owner_id|email/); });
  it('pending migrations block readiness', async () => { expect((await collectOperations(fixture({ pendingMigrations: async () => true }), now)).ready).toBe(false); });
  it('query failures stay unknown and unready', async () => { const r = await collectOperations(fixture({ query: async () => { throw Error('private credentials'); } }), now); expect(r.ready).toBe(false); expect(r.queue).toBeNull(); expect(JSON.stringify(r)).not.toContain('credentials'); });
  it('wrong Redis response blocks readiness', async () => { expect((await collectOperations(fixture({ ping: async () => 'NOT_PONG' }), now)).ready).toBe(false); });
  for (const state of ['deferred', 'quarantined', 'stopped', 'invented']) it('rejects dispatcher state: ' + state, async () => { expect((await collectOperations(fixture({ heartbeat: async () => ({ format: 'SF_WORKER_HEARTBEAT_V1', observedAt: now, dispatchEnabled: true, state }) }), now)).ready).toBe(false); });
  for (const age of [-1, OPERATIONS_POLICY.heartbeatMs + 1]) it('rejects heartbeat age ' + age, async () => { expect((await collectOperations(fixture({ heartbeat: async () => ({ format: 'SF_WORKER_HEARTBEAT_V1', observedAt: now - age, dispatchEnabled: true, state: 'idle' }) }), now)).ready).toBe(false); });
  it('disabled or missing heartbeat blocks readiness', async () => { for (const h of [null, { format: 'SF_WORKER_HEARTBEAT_V1', observedAt: now, dispatchEnabled: false, state: 'idle' }]) expect((await collectOperations(fixture({ heartbeat: async () => h }), now)).ready).toBe(false); });
  it('backup requires restore proof, digest and fresh nonfuture date', async () => { for (const b of [null, { format: 'SF_VERIFIED_BACKUP_V1', verifiedAt: now, restoreVerified: false, dumpSha256: 'a'.repeat(64) }, { format: 'SF_VERIFIED_BACKUP_V1', verifiedAt: now + 1, restoreVerified: true, dumpSha256: 'a'.repeat(64) }, { format: 'SF_VERIFIED_BACKUP_V1', verifiedAt: now - OPERATIONS_POLICY.backupMs - 1, restoreVerified: true, dumpSha256: 'a'.repeat(64) }]) expect((await collectOperations(fixture({ backup: async () => b }), now)).ready).toBe(false); });
  it('malformed aggregate counts block readiness', async () => { expect((await collectOperations(fixture({ query: async sql => sql === 'SELECT 1' ? [] : [{ queued: -1, running: 0, failed_hour: 0 }] }), now)).ready).toBe(false); });
  it('timeout is bounded and late completion stays timed out', async () => { jest.useFakeTimers(); try { const p = boundedProbe(() => new Promise<boolean>(resolve => setTimeout(() => resolve(true), 100)), 5); await jest.advanceTimersByTimeAsync(5); expect(await p).toBeNull(); await jest.advanceTimersByTimeAsync(200); expect(await p).toBeNull(); } finally { jest.useRealTimers(); } });
  it('observer is read-only and exposes deferred/quarantined/stopped', async () => { const store = { claim: jest.fn(async () => { throw Error('offline'); }) }; let quarantined = false; const jobs = new RegionJobs(store as any, { isQuarantined: () => quarantined } as any); expect(jobs.operationalState()).toBe('idle'); expect(store.claim).not.toHaveBeenCalled(); await jobs.tick(); expect(jobs.operationalState()).toBe('deferred'); quarantined = true; expect(jobs.operationalState()).toBe('quarantined'); await jobs.onModuleDestroy(); expect(jobs.operationalState()).toBe('stopped'); });
});
