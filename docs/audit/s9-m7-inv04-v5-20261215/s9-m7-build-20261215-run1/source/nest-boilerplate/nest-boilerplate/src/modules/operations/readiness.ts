/** Private operator diagnostics. No public endpoint or owner-specific records. */
export const OPERATIONS_POLICY = Object.freeze({ probeMs: 2500, heartbeatMs: 15000, backupMs: 86400000 });
export type WorkerHeartbeat = { format: 'SF_WORKER_HEARTBEAT_V1'; observedAt: number; dispatchEnabled: boolean; state: 'idle' | 'running' | 'deferred' | 'stopped' | 'quarantined' };
export type BackupReceipt = { format: 'SF_VERIFIED_BACKUP_V1'; verifiedAt: number; dumpSha256: string; restoreVerified: boolean };
export interface OperationsDependencies {
  query(sql: string): Promise<any[]>;
  pendingMigrations(): Promise<boolean>;
  ping(): Promise<unknown>;
  heartbeat(): Promise<unknown>;
  backup(): Promise<unknown>;
}
export async function boundedProbe<T>(fn: () => Promise<T>, timeoutMs: number = OPERATIONS_POLICY.probeMs): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([Promise.resolve().then(fn), new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); })]); }
  catch { return null; } finally { if (timer) clearTimeout(timer); }
}
function fresh(at: unknown, now: number, maximum: number) { return typeof at === 'number' && Number.isFinite(at) && at <= now && now - at <= maximum; }
export async function collectOperations(deps: OperationsDependencies, now = Date.now()) {
  const [database, redis, pending, rows, worker, backup] = await Promise.all([
    boundedProbe(() => deps.query('SELECT 1')),
    boundedProbe(() => deps.ping()),
    boundedProbe(() => deps.pendingMigrations()),
    boundedProbe(() => deps.query("SELECT count(*) FILTER (WHERE status='queued')::int AS queued, count(*) FILTER (WHERE status='running')::int AS running, count(*) FILTER (WHERE status='failed' AND finished_at >= now()-interval '1 hour')::int AS failed_hour FROM region_lab_runs")),
    boundedProbe(() => deps.heartbeat()), boundedProbe(() => deps.backup()),
  ]);
  const h = worker as Partial<WorkerHeartbeat> | null, b = backup as Partial<BackupReceipt> | null;
  const state = h && h.format === 'SF_WORKER_HEARTBEAT_V1' && fresh(h.observedAt, now, OPERATIONS_POLICY.heartbeatMs) && h.dispatchEnabled === true && ['idle', 'running', 'deferred', 'stopped', 'quarantined'].includes(h.state ?? '') ? h.state! : 'unknown';
  const counts = rows?.[0];
  const queueKnown = counts && ['queued', 'running', 'failed_hour'].every(key => Number.isSafeInteger(counts[key]) && counts[key] >= 0);
  const backupFresh = b?.format === 'SF_VERIFIED_BACKUP_V1' && b.restoreVerified === true && /^[a-f0-9]{64}$/.test(b.dumpSha256 ?? '') && fresh(b.verifiedAt, now, OPERATIONS_POLICY.backupMs);
  const report = {
    format: 'SF_OPERATIONS_V1' as const,
    checkedAt: now,
    dependencies: { postgres: database !== null ? 'up' : 'down', redis: redis === 'PONG' ? 'up' : 'down' },
    migrations: pending === false ? 'current' : pending === true ? 'pending' : 'unknown',
    dispatcher: state,
    queue: queueKnown ? { queued: counts.queued as number, running: counts.running as number, failedLastHour: counts.failed_hour as number } : null,
    backup: backupFresh ? 'verified-fresh' : 'unknown-stale-or-unverified',
    ready: database !== null && redis === 'PONG' && pending === false && !!queueKnown && (state === 'idle' || state === 'running') && !!backupFresh,
    productionCalibrated: false as const,
  };
  return report;
}
