/** Explicit private CLI; never imported by public health or simulation code. */
import { DataSource } from 'typeorm';
import { createClient } from 'redis';
import { dataSourceOptions } from '@/config/database.config';
import { collectOperations } from '@/modules/operations/readiness';
async function boundedJson(file: string) {
  const { open } = await import('node:fs/promises');
  const handle = await open(file, 'r');
  try { if ((await handle.stat()).size > 4096) throw Error('receipt size'); return JSON.parse(await handle.readFile('utf8')); } finally { await handle.close(); }
}
async function main() {
  const ds = new DataSource(dataSourceOptions);
  const redis = createClient({ socket: { host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT ?? 6379), connectTimeout: 2000, reconnectStrategy: false }, password: process.env.REDIS_PASSWORD });
  redis.on('error', () => undefined);
  try {
    await ds.initialize(); await redis.connect();
    const report = await collectOperations({ query: sql => ds.query(sql), pendingMigrations: () => ds.showMigrations(), ping: () => redis.ping(), heartbeat: () => boundedJson('/run/stressforge/worker-health.json'), backup: () => boundedJson('/run/stressforge/verified-backup.json') });
    console.log(JSON.stringify(report)); process.exitCode = report.ready ? 0 : 2;
  } catch { console.error(JSON.stringify({ format: 'SF_OPERATIONS_V1', ready: false, reason: 'OPERATIONAL_DEPENDENCY_UNAVAILABLE' })); process.exitCode = 2; }
  finally { if (redis.isOpen) await redis.disconnect(); if (ds.isInitialized) await ds.destroy(); }
}
main().catch(() => { process.exitCode = 2; });
