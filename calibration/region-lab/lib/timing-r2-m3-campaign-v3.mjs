// V3 (additive) derived from frozen lib/timing-r2-m3-campaign-v2.mjs.
// Adds one-build-and-freeze of timing-r2-win32-highres-pacer-v1.exe (after RAM pre-check and V3 ledger write)
// and validates every cell with validateTimingCellV3CleanupV3.
/** One-shot R2 M3 V3 campaign; all await boundaries and cleanup share frozen deadlines. */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { getM3ContextV3, M3_V3_NAMESPACE, safeM3PathV3 } from './timing-r2-m3-binding-v3.mjs';
import { preflightM3V3, collectM3CellV3, hostM3V3, abortM3ResourcesV3 } from './timing-r2-m3-runtime-v3.mjs';
import { makePlansR2, packetR2, hashR2, ensureR2 as ensure, classifyCellsR2 } from './timing-r2-core.mjs';
import { validateTimingCellV3CleanupV3 } from './timing-r2-m3-cleanup-proof-v3.mjs';
import { PACER_PROVENANCE_FILENAME } from './timing-r2-m3-highres-timer-v3.mjs';

const write = (file, data, cap) => {
  const bytes = Buffer.from(JSON.stringify(data));
  ensure(bytes.length <= cap, 'M3_V3_ARTIFACT_CAP');
  fs.writeFileSync(file, bytes, { flag: 'wx' });
};

export async function runM3CampaignV3(binding, { dependencies = null, signal = null } = {}) {
  const c = getM3ContextV3(binding);
  ensure(c.testOnly || dependencies === null, 'M3_V3_NO_PHYSICAL_INJECTION');
  const spec = packetR2();
  const plans = makePlansR2();
  const d = c.testOnly
    ? dependencies
    : {
        output: c.output,
        root: c.root,
        runId: c.pkg.runId,
        packageSha: c.packageSha,
        inventory: c.pkg.inventorySha256,
        readHost: hostM3V3,
        now: () => performance.now(),
        timeOrigin: performance.timeOrigin,
        buildPacer: (provPath) => c.buildPacer(provPath),
        preflight: (opts) => preflightM3V3(binding, opts),
        collect: (p, o) => collectM3CellV3(binding, p, o),
        abortCleanup: (opts) => abortM3ResourcesV3(binding, opts),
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
    d && ['collect', 'preflight', 'sourceStable', 'abortCleanup', 'readHost', 'now', 'pause'].every((k) => typeof d[k] === 'function'),
    'M3_V3_DEPENDENCIES',
  );
  ensure(!signal?.aborted, 'M3_V3_ABORTED_BEFORE_CONSUMPTION');

  // Check host RAM & CPUs BEFORE consuming the V3 attempt or compiling the pacer binary.
  const host = d.readHost();
  if (host.availableMiB < 2048 || host.logicalCpus < 4 || !Number.isFinite(host.availableMiB)) {
    return { classification: 'inconclusive', reason: 'HOST_BEFORE_NATIVE', attemptConsumed: false, stage8Complete: false };
  }

  ensure(d.sourceStable() === true, 'M3_V3_SOURCE_DRIFT_BEFORE_START');
  const output = d.output;
  ensure(!fs.existsSync(path.join(output, M3_V3_NAMESPACE.ledger)), 'M3_V3_ATTEMPT_ALREADY_CONSUMED');
  ensure(/^timing-r2-[a-z0-9-]{1,50}$/.test(d.runId), 'M3_V3_RUN_ID');
  const dir = safeM3PathV3(output, d.runId, { missing: true });
  ensure(!fs.existsSync(dir), 'M3_V3_RUN_EXISTS');
  if (!c.testOnly) {
    ensure(!fs.existsSync(safeM3PathV3(c.root, M3_V3_NAMESPACE.pacerBinary, { missing: true })), 'M3_V3_PACER_BINARY_ALREADY_EXISTS');
  }

  fs.mkdirSync(dir);
  fs.mkdirSync(path.join(dir, 'plans'));
  fs.mkdirSync(path.join(dir, 'raw'));
  write(
    path.join(output, M3_V3_NAMESPACE.ledger),
    {
      format: 'stressforge-r2-m3-v3-attempt-ledger-v1',
      runId: d.runId,
      packageSha256: d.packageSha,
      inventorySha256: d.inventory,
      startedAtUtc: new Date().toISOString(),
      testOnly: c.testOnly,
    },
    spec.limits.maxSummaryBytes,
  );
  write(
    path.join(dir, 'registration.json'),
    {
      format: 'stressforge-r2-m3-run-registration-v3',
      runId: d.runId,
      packageSha256: d.packageSha,
      inventorySha256: d.inventory,
      receiptSha256: c.receiptSha ?? null,
      sourcePins: c.pkg?.sourcePins ?? {},
      runtime: c.pkg?.runtime ?? null,
      pacerBuildSpec: c.pkg?.pacerBuildSpec ?? null,
      testOnly: c.testOnly,
    },
    spec.limits.maxSummaryBytes,
  );

  const artifacts = [];
  const cells = [];
  const controller = new AbortController();
  const started = d.now();
  const origin = d.timeOrigin ?? performance.timeOrigin;
  const setTimer = d.setTimer ?? setTimeout;
  const clearTimer = d.clearTimer ?? clearTimeout;
  let pacerBuild = null;
  let preflight = null;
  let reason = null;
  let cutoff = null;
  let active = null;
  let abortProof = null;
  let expire;
  const expired = new Promise((resolve) => (expire = resolve));
  const stop = (why, deadline = origin + d.now() + 5000) => {
    reason ??= why;
    cutoff = cutoff === null ? deadline : Math.min(cutoff, deadline);
    if (!controller.signal.aborted) controller.abort({ cleanupDeadlineEpochMs: cutoff });
    expire({ expired: true });
  };
  const onOwnerAbort = () => stop('M3_V3_OWNER_ABORT');
  signal?.addEventListener('abort', onOwnerAbort, { once: true });
  const timer = setTimer(() => stop('M3_V3_CAMPAIGN_WATCHDOG', origin + started + spec.limits.campaignWatchdogMs + 5000), spec.limits.campaignWatchdogMs);
  const within = () => {
    if (d.now() - started >= spec.limits.campaignWatchdogMs) stop('M3_V3_CAMPAIGN_WATCHDOG', origin + started + spec.limits.campaignWatchdogMs + 5000);
    ensure(!controller.signal.aborted, 'M3_V3_CAMPAIGN_ABORTED');
  };
  const wait = async (kind, fn, plan = null) => {
    within();
    const op = { kind, plan, result: null, settled: false };
    active = op;
    const pending = Promise.resolve()
      .then(() => {
        within();
        return fn();
      })
      .then(
        (value) => {
          op.result = value;
          op.settled = true;
          return { value };
        },
        (error) => {
          op.settled = true;
          return { error };
        },
      );
    const result = await Promise.race([pending, expired]);
    if (result.expired) throw new Error(reason);
    if (result.error) throw result.error;
    within();
    return result.value;
  };
  const saveRaw = (entry, raw) => {
    write(path.join(dir, 'raw', entry.cellId + '.json'), raw, spec.limits.maxRawBytesPerCell);
    Object.assign(entry, {
      executed: true,
      file: 'raw/' + entry.cellId + '.json',
      sha256: hashR2(fs.readFileSync(path.join(dir, 'raw', entry.cellId + '.json'))),
    });
  };

  try {
    if (typeof d.buildPacer === 'function') {
      const built = await wait('build-pacer', () => d.buildPacer(path.join(dir, PACER_PROVENANCE_FILENAME)));
      pacerBuild = {
        binaryFile: built.binaryRel ?? M3_V3_NAMESPACE.pacerBinary,
        binarySha256: built.binarySha256,
        provenanceFile: PACER_PROVENANCE_FILENAME,
        provenanceSha256: built.provenanceSha256,
      };
    }

    preflight = await wait('preflight', () => d.preflight({ signal: controller.signal, cleanupDeadlineEpochMs: () => cutoff }));
    write(path.join(dir, 'preflight.json'), preflight, spec.limits.maxRawBytesPerCell);
    ensure(preflight.valid === true && preflight.acPower === true && preflight.cleanupComplete === true, 'M3_V3_PREFLIGHT_INVALID');

    for (const p of plans) {
      within();
      ensure(d.sourceStable() === true, 'M3_V3_SOURCE_DRIFT');
      write(path.join(dir, 'plans', p.cell.cellId + '.json'), p, spec.limits.maxSummaryBytes);
      const entry = { cellId: p.cell.cellId, executed: true, rawUnavailable: true };
      artifacts.push(entry);
      const raw = await wait('collect', () => d.collect(p, { runId: d.runId, signal: controller.signal, sharedCleanupDeadlineEpochMs: () => cutoff }), p);
      saveRaw(entry, raw);
      delete entry.rawUnavailable;
      let stable = false;
      try {
        stable = d.sourceStable() === true;
      } catch (error) {
        entry.invalidReason = 'SOURCE_CHECK_FAILED:' + error.message;
      }
      ensure(raw.runId === d.runId && raw.cellId === p.cell.cellId, 'M3_V3_RAW_LINEAGE');
      const validation = validateTimingCellV3CleanupV3(p, raw, {
        sourceStable: stable,
        expectedPacerBinarySha256: pacerBuild?.binarySha256 ?? null,
      });
      cells.push(validation);
      entry.operationalValid = validation.operationalValid;
      ensure(stable && validation.operationalValid, 'M3_V3_INVALID_CELL');
      if (p.cell.position < 9) await wait('cooldown', () => d.pause(spec.workload.cooldownMs, controller.signal));
    }
  } catch (e) {
    stop(e.message);
    let cleanupTimer;
    const rem = Math.max(0, cutoff - origin - d.now());
    try {
      const bounded = await Promise.race([
        Promise.resolve()
          .then(() => d.abortCleanup({ cleanupDeadlineEpochMs: cutoff, signal: controller.signal }))
          .then(
            (value) => ({ value }),
            (error) => ({ error }),
          ),
        new Promise((resolve) => {
          cleanupTimer = setTimer(() => resolve({ expired: true }), rem);
        }),
      ]);
      abortProof = bounded.value ?? { cleanupComplete: false, reason: bounded.error?.message ?? 'M3_V3_CLEANUP_DEADLINE', unresolvedUnknown: true };
    } finally {
      clearTimer(cleanupTimer);
    }
    if (active?.kind === 'collect' && active.result) {
      const entry = artifacts.find((x) => x.cellId === active.plan.cell.cellId);
      if (entry && !entry.file) {
        try {
          saveRaw(entry, active.result);
          delete entry.rawUnavailable;
          entry.invalidReason = reason;
        } catch (error) {
          entry.evidenceWriteFailure = error.message;
        }
      }
    }
    if (active?.kind === 'preflight' && active.result && !preflight) {
      preflight = active.result;
      try {
        write(path.join(dir, 'preflight.json'), preflight, spec.limits.maxRawBytesPerCell);
      } catch {}
    }
  } finally {
    clearTimer(timer);
    signal?.removeEventListener('abort', onOwnerAbort);
  }

  for (const p of plans) {
    if (!artifacts.some((x) => x.cellId === p.cell.cellId)) {
      artifacts.push({ cellId: p.cell.cellId, notExecuted: true, reasons: [reason ?? 'NOT_EXECUTED'] });
      cells.push({ dispatch: { cell: p.cell }, notExecuted: true });
    }
  }

  const classified = classifyCellsR2(cells);
  const report = {
    ...classified,
    classification: reason
      ? 'inconclusive'
      : c.testOnly && classified.classification === 'timing_screen_passed_on_this_host_once'
        ? 'synthetic_timing_screen_passed'
        : classified.classification,
    runId: d.runId,
    packageSha256: d.packageSha,
    attemptConsumed: true,
    testOnly: c.testOnly,
    reason,
    pacerBuild,
    preflight,
    abortProof,
    cleanupDeadlineEpochMs: cutoff,
    artifacts,
    acceptance: false,
    productionCalibrated: false,
    stage8Complete: false,
  };
  write(path.join(dir, 'summaries.json'), cells, spec.limits.maxSummaryBytes);
  write(path.join(dir, 'report.json'), report, spec.limits.maxSummaryBytes);
  const files = [
    'registration.json',
    'report.json',
    'summaries.json',
    ...(fs.existsSync(path.join(dir, PACER_PROVENANCE_FILENAME)) ? [PACER_PROVENANCE_FILENAME] : []),
    ...(fs.existsSync(path.join(dir, 'preflight.json')) ? ['preflight.json'] : []),
    ...fs.readdirSync(path.join(dir, 'plans')).map((f) => 'plans/' + f),
    ...fs.readdirSync(path.join(dir, 'raw')).map((f) => 'raw/' + f),
  ];
  write(
    path.join(dir, 'manifest.json'),
    {
      runId: d.runId,
      packageSha256: d.packageSha,
      files: Object.fromEntries(files.map((f) => [f, hashR2(fs.readFileSync(path.join(dir, f)))])),
    },
    spec.limits.maxSummaryBytes,
  );
  return { ...report, runDirectory: dir };
}
