import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, validateFit, validatePlan } from '../service-variability-r2/contract.mjs';
import { CELL_ORDER, makePlan } from '../service-variability-r2/plan.mjs';
import {
  collectPhysicalCell,
  fitPhysicalService,
  evaluatePhysicalCampaign,
} from './campaign-evaluator.mjs';

function parseArgs(argv) {
  const out = { mode: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (['make-plan', 'collect-cell', 'freeze-fits', 'evaluate'].includes(k)) {
        out.mode = k;
      } else {
        out[k] = argv[++i];
      }
    }
  }
  return out;
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
}

function writeJson(p, value) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8' });
}

function readNdjson(p) {
  const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

function safeName(cellId) {
  return cellId.replace(/\//g, '_');
}

export function runCli(argv) {
  const args = parseArgs(argv);
  if (args.mode === 'make-plan') {
    check(args.cell && args.out && args.token, 'MAKE_PLAN_ARGS_REQUIRED');
    check(/^[a-f0-9]{64}$/.test(args.token), 'PHYSICAL_TOKEN_INVALID');
    const fit = args.fit ? validateFit(readJson(args.fit)) : null;
    const plan = makePlan(args.cell, fit);
    const parentOriginNs = args['origin-ns'] ?? '0';
    const payload = {
      plan,
      handshake: { parentOriginNs, handshakeStartParentNs: parentOriginNs },
      physicalEvidenceToken: args.token,
    };
    writeJson(args.out, payload);
    return { cellId: plan.cellId, planHash: plan.planHash, arrivals: plan.arrivals.length };
  }

  if (args.mode === 'collect-cell') {
    check(args.plan && args.stdout && args.monitor && args.host && args.out, 'COLLECT_CELL_ARGS_REQUIRED');
    const payload = readJson(args.plan);
    const plan = validatePlan(payload.plan ?? payload);
    const stdoutLines = readNdjson(args.stdout);
    const hsAck = stdoutLines.find(l => l.type === 'handshake_ack');
    const capture = stdoutLines.find(l => l.type === 'capture');
    check(hsAck && capture, 'WORKER_OUTPUT_INCOMPLETE');
    const monitoring = readNdjson(args.monitor);
    const hostMeta = readJson(args.host);
    const startNs = BigInt(hostMeta.handshakeStartParentNs);
    const endNs = BigInt(hostMeta.handshakeEndParentNs);
    const rttMs = Number(endNs - startNs) / 1e6;
    const hostProvenance = {
      v6DllSha256: hostMeta.v6DllSha256,
      limitsFlags: hostMeta.limits.flags,
      jobCommitBytes: hostMeta.limits.jobCommitBytes,
      processCommitBytes: hostMeta.limits.processCommitBytes,
      activeProcessLimit: hostMeta.limits.activeProcessLimit,
      activeAfter: hostMeta.activeAfter,
      pidsAfter: hostMeta.pidsAfter,
      acStatus: hostMeta.acStatus,
      logicalCpus: hostMeta.logicalCpus,
      handshakeRttMs: rttMs,
      physicalEvidenceToken: hostMeta.physicalEvidenceToken,
      exitCode: hostMeta.exitCode,
      timedOut: hostMeta.timedOut,
      tempRemoved: hostMeta.tempRemoved,
    };
    const collection = collectPhysicalCell(plan, capture, monitoring, hostProvenance);
    writeJson(args.out, collection);
    return { cellId: plan.cellId, captureHash: collection.captureHash, failures: collection.failures };
  }

  if (args.mode === 'freeze-fits') {
    check(args['fit-c-plan'] && args['fit-c-col'] && args['fit-v-plan'] && args['fit-v-col'] && args['out-dir'], 'FREEZE_FITS_ARGS_REQUIRED');
    const planC = validatePlan(readJson(args['fit-c-plan']).plan);
    const colC = readJson(args['fit-c-col']);
    const planV = validatePlan(readJson(args['fit-v-plan']).plan);
    const colV = readJson(args['fit-v-col']);
    const fitC = fitPhysicalService(planC, colC);
    const fitV = fitPhysicalService(planV, colV);
    writeJson(path.join(args['out-dir'], 'fit-C.json'), fitC);
    writeJson(path.join(args['out-dir'], 'fit-V.json'), fitV);
    return { fitCHash: fitC.fitHash, fitVHash: fitV.fitHash };
  }

  if (args.mode === 'evaluate') {
    check(args['run-dir'] && args.out, 'EVALUATE_ARGS_REQUIRED');
    const runDir = args['run-dir'];
    const cells = CELL_ORDER.map(cellId => {
      const dir = path.join(runDir, safeName(cellId));
      const plan = validatePlan(readJson(path.join(dir, 'plan.json')).plan);
      const collection = readJson(path.join(dir, 'collection.json'));
      return { cellId, plan, collection };
    });
    const fitC = readJson(path.join(runDir, 'fit-C.json'));
    const fitV = readJson(path.join(runDir, 'fit-V.json'));
    const report = evaluatePhysicalCampaign({ cells, fitC, fitV });
    writeJson(args.out, report);
    return {
      engineeringValid: report.engineeringValid,
      numericalAccepted: report.numericalAccepted,
      valueDecision: report.valueDecision,
      productionCalibrated: report.productionCalibrated,
      reportHash: report.reportHash,
    };
  }

  throw new Error('UNKNOWN_CLI_MODE:' + String(args.mode));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const result = runCli(process.argv.slice(2));
  process.stdout.write(JSON.stringify(result) + '\n');
}
