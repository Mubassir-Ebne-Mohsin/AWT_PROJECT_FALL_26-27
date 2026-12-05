/**
 * Additive postgres-stability-r2 one-shot bounded 18-cell PostgreSQL stability campaign.
 * - Pre-checks host RAM (>= 2048 MiB), CPUs (>= 4), and port 55470 free BEFORE consuming the R2 attempt.
 * - Writes distinct R2 ledger (postgres-stability-r2-attempt-consumed.json), preserving all M3/r1 ledgers untouched.
 * - Uses frozen Helper V2 + Broker V5 + High-Res Pipe Pacer V1 (zero recompilation, zero global OS timer mutations).
 * - Preserves all partial evidence on error/abort and stops only the marked disposable PostgreSQL cluster.
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { PG_STABILITY_SHA, analyze, ensure, hash, loadPacket, plans } from './pg-stability-core.mjs';
import { fileHash, nativeRuntime, portFree, startPgDiagnosticCluster } from './pg-stability-native.mjs';
import { getPgR2Context, PG_R2_NAMESPACE, safePgR2Path } from './pg-stability-r2-binding.mjs';
import {
  abortPgR2Resources,
  collectPgR2Cell,
  hostMemoryPgR2,
  preflightPgR2,
  summarizePgCellR2,
} from './pg-stability-r2-runtime.mjs';

const write = (file, data, cap) => {
  const bytes = Buffer.from(JSON.stringify(data, null, 2) + '\n');
  if (cap) ensure(bytes.length <= cap, 'R2_ARTIFACT_CAP');
  fs.writeFileSync(file, bytes, { flag: 'wx' });
};

export async function runPgDiagnosticR2(binding, { dependencies = null, signal = null } = {}) {
  const c = getPgR2Context(binding);
  ensure(c.testOnly || dependencies === null, 'R2_NO_PHYSICAL_INJECTION');
  const packet = loadPacket();
  const allPlans = plans(packet);

  const d = c.testOnly
    ? dependencies
    : {
        output: c.output,
        runId: c.pkg.runId,
        packageSha: c.packageSha,
        inventory: c.pkg.inventorySha256,
        readHost: hostMemoryPgR2,
        portFree,
        nativeRuntime,
        preflight: (opts) => preflightPgR2(binding, opts),
        startCluster: (runId, receipt) => startPgDiagnosticCluster(runId, receipt),
        collect: (p, opts) => collectPgR2Cell(binding, p, opts),
        abortCleanup: (opts) => abortPgR2Resources(binding, opts),
        sourceStable: () => {
          c.assertPins();
          return true;
        },
        pause: (ms, sig) =>
          new Promise((resolve) => {
            const done = () => {
              clearTimeout(t);
              sig.removeEventListener('abort', done);
              resolve();
            };
            const t = setTimeout(done, ms);
            sig.addEventListener('abort', done, { once: true });
          }),
      };

  ensure(
    d &&
      ['readHost', 'portFree', 'nativeRuntime', 'preflight', 'startCluster', 'collect', 'abortCleanup', 'sourceStable', 'pause'].every(
        (k) => typeof d[k] === 'function',
      ),
    'R2_DEPENDENCIES',
  );
  ensure(!signal?.aborted, 'R2_ABORTED_BEFORE_START');

  // Non-consuming pre-checks before writing R2 ledger or launching PostgreSQL.
  const host = d.readHost();
  if (!Number.isFinite(host.availableMiB) || host.availableMiB < packet.validity.minFreeMemoryMiB || host.logicalCpus < packet.validity.minLogicalCpus) {
    return { classification: 'inconclusive', reason: 'HOST_BEFORE_NATIVE', attemptConsumed: false, started: false, acceptance: false, productionCalibrated: false, stage8Complete: false };
  }
  if (!(await d.portFree())) {
    return { classification: 'inconclusive', reason: 'DIAGNOSTIC_PORT_OCCUPIED', attemptConsumed: false, started: false, acceptance: false, productionCalibrated: false, stage8Complete: false };
  }

  ensure(d.sourceStable() === true, 'R2_SOURCE_DRIFT_BEFORE_START');
  fs.mkdirSync(d.output, { recursive: true });
  ensure(!fs.existsSync(path.join(d.output, PG_R2_NAMESPACE.ledger)), 'R2_ATTEMPT_ALREADY_CONSUMED');
  ensure(/^pg-stability-r2-[a-z0-9-]{1,40}$/.test(d.runId), 'R2_RUN_ID');
  const dir = safePgR2Path(d.output, d.runId, { missing: true });
  ensure(!fs.existsSync(dir), 'R2_RUN_EXISTS');

  fs.mkdirSync(dir);
  fs.mkdirSync(path.join(dir, 'plans'));
  fs.mkdirSync(path.join(dir, 'raw'));

  const runtimeInfo = await d.nativeRuntime();
  const planRefs = [];
  for (const p of allPlans) {
    const rel = 'plans/' + p.cell.cellId + '.json';
    write(path.join(dir, rel), p, packet.transport.maxResultBytes);
    planRefs.push({ cellId: p.cell.cellId, file: rel, sha256: fileHash(path.join(dir, rel)) });
  }

  write(
    path.join(d.output, PG_R2_NAMESPACE.ledger),
    {
      format: 'stressforge-pg-stability-r2-attempt-ledger-v1',
      runId: d.runId,
      packageSha256: d.packageSha,
      inventorySha256: d.inventory,
      startedAtUtc: new Date().toISOString(),
      testOnly: c.testOnly,
    },
    packet.transport.maxResultBytes,
  );
  write(
    path.join(dir, 'registration.json'),
    {
      format: 'stressforge-pg-stability-r2-run-registration-v1',
      parentProposalSha256: PG_STABILITY_SHA,
      runId: d.runId,
      packageSha256: d.packageSha,
      inventorySha256: d.inventory,
      receiptSha256: c.receiptSha ?? null,
      sourcePins: c.pkg?.sourcePins ?? {},
      runtime: c.pkg?.runtime ?? null,
      nativeRuntime: runtimeInfo,
      frozenNativeBinaries: c.pkg?.frozenNativeBinaries ?? null,
      plans: planRefs,
      testOnly: c.testOnly,
      createdAtUtc: new Date().toISOString(),
    },
    packet.transport.maxResultBytes,
  );

  const controller = new AbortController();
  const onOwnerAbort = () => controller.abort(new Error('PG_R2_OWNER_ABORT'));
  signal?.addEventListener('abort', onOwnerAbort, { once: true });
  const startedAt = performance.now();
  const watchdog = setTimeout(() => controller.abort(new Error('PG_R2_DIAGNOSTIC_WATCHDOG')), packet.transport.wallLimits.diagnosticMs);
  watchdog.unref?.();

  let preflight = null;
  let cluster = null;
  let clusterCleanup = { stopped: false, listenerAbsent: false };
  let abortProof = null;
  let reason = null;
  const artifacts = [];
  const summaries = [];

  try {
    preflight = await d.preflight({ signal: controller.signal });
    write(path.join(dir, 'preflight.json'), preflight, packet.transport.maxResultBytes);
    ensure(
      preflight.valid === true &&
        preflight.acPower === true &&
        preflight.availableMiB >= packet.validity.minFreeMemoryMiB &&
        preflight.logicalCpus >= packet.validity.minLogicalCpus &&
        preflight.cleanupComplete === true,
      'R2_PREFLIGHT_INVALID',
    );

    cluster = await d.startCluster(d.runId, c.receipt);

    for (let i = 0; i < allPlans.length; i++) {
      const p = allPlans[i];
      ensure(!controller.signal.aborted, 'R2_ABORTED');
      if (performance.now() - startedAt > packet.transport.wallLimits.diagnosticMs) throw new Error('PG_R2_DIAGNOSTIC_WATCHDOG');
      ensure(d.sourceStable() === true, 'R2_SOURCE_DRIFT');

      const raw = await d.collect(p, {
        runId: d.runId,
        database: cluster.config,
        signal: controller.signal,
        packet,
      });
      ensure(raw.runId === d.runId && raw.cellId === p.cell.cellId, 'R2_RAW_LINEAGE');
      ensure(raw.kind === (c.testOnly ? 'synthetic-pg-stability-r1' : 'physical-pg-stability-r1'), 'R2_RAW_KIND');

      const rel = 'raw/' + p.cell.cellId + '.json';
      write(path.join(dir, rel), raw, packet.transport.maxRawBytesPerCell);
      const entry = { cellId: p.cell.cellId, executed: true, file: rel, sha256: fileHash(path.join(dir, rel)) };
      artifacts.push(entry);

      const summary = summarizePgCellR2(raw, p, packet, { expectedPacerBinarySha256: c.pacerSha ?? null });
      summaries.push(summary);
      entry.valid = summary.validity.valid;
      entry.reasons = summary.validity.reasons;

      ensure(d.sourceStable() === true, 'R2_SOURCE_DRIFT');
      if (!summary.validity.valid) {
        reason = 'PG_R2_INVALID_CELL:' + p.cell.cellId;
        break;
      }
      if (i < allPlans.length - 1) {
        await d.pause(packet.workload.betweenCellsCooldownMs, controller.signal);
      }
    }
  } catch (e) {
    reason ??= e.message;
    const cutoff = performance.timeOrigin + performance.now() + packet.transport.wallLimits.cleanupMs;
    try {
      abortProof = await d.abortCleanup({ cleanupDeadlineEpochMs: cutoff });
    } catch (err) {
      abortProof = { cleanupComplete: false, error: err.message };
    }
  } finally {
    clearTimeout(watchdog);
    signal?.removeEventListener('abort', onOwnerAbort);
    if (cluster) {
      try {
        clusterCleanup = await cluster.stop();
      } catch (err) {
        clusterCleanup = { stopped: false, listenerAbsent: false, error: err.message };
        reason ??= 'PG_R2_CLUSTER_STOP_FAILED';
      }
    } else {
      clusterCleanup = { stopped: true, listenerAbsent: await d.portFree(), neverStarted: true };
    }
  }

  for (const p of allPlans) {
    if (!artifacts.some((a) => a.cellId === p.cell.cellId)) {
      artifacts.push({ cellId: p.cell.cellId, notExecuted: true, valid: false, reasons: [reason ?? 'NOT_EXECUTED'] });
    }
  }

  let sourceStable = false;
  try {
    sourceStable = d.sourceStable() === true;
  } catch {
    sourceStable = false;
  }

  const analysis = analyze(summaries, packet);
  const issues = [...analysis.issues];
  if (reason) issues.push(reason);
  if (clusterCleanup.stopped !== true || clusterCleanup.listenerAbsent !== true) issues.push('PG_R2_CLUSTER_CLEANUP_INCOMPLETE');
  if (!sourceStable) issues.push('PG_R2_SOURCE_DRIFT');

  const classification =
    issues.length > 0
      ? 'inconclusive'
      : c.testOnly && analysis.classification === 'stationary_candidate_only'
        ? 'synthetic_stationary_candidate_only'
        : analysis.classification;

  const report = {
    format: 'stressforge-pg-stability-r2-report-v1',
    parentProposalSha256: PG_STABILITY_SHA,
    runId: d.runId,
    packageSha256: d.packageSha,
    registrationSha256: fileHash(path.join(dir, 'registration.json')),
    attemptConsumed: true,
    started: true,
    testOnly: c.testOnly,
    classification,
    issues,
    flags: analysis.flags,
    contrasts: analysis.contrasts,
    reason,
    preflight,
    clusterCleanup,
    abortProof,
    sourceStable,
    artifacts,
    acceptance: false,
    productionCalibrated: false,
    stage8Complete: false,
  };

  write(path.join(dir, 'summaries.json'), summaries, packet.transport.maxResultBytes);
  write(path.join(dir, 'report.json'), report, packet.transport.maxResultBytes);

  const manifestFiles = [
    'registration.json',
    'summaries.json',
    'report.json',
    ...(fs.existsSync(path.join(dir, 'preflight.json')) ? ['preflight.json'] : []),
    ...planRefs.map((p) => p.file),
    ...artifacts.filter((a) => a.file).map((a) => a.file),
  ];
  write(
    path.join(dir, 'manifest.json'),
    {
      runId: d.runId,
      packageSha256: d.packageSha,
      files: Object.fromEntries(manifestFiles.map((f) => [f, fileHash(path.join(dir, f))])),
    },
    packet.transport.maxResultBytes,
  );

  return { ...report, runDirectory: dir };
}
