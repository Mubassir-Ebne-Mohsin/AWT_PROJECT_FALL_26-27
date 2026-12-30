// V3 (additive) CLI entrypoint for M3 V3 high-res pipe-pacer timing feasibility screen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT,
  M3_V3_NAMESPACE,
  prepareM3PhysicalBindingV3,
  safeM3PathV3,
  validateM3ProposalV3,
  verifyM3EngineeringV3,
} from './lib/timing-r2-m3-binding-v3.mjs';
import { verifyM3SavedRunV3 } from './lib/timing-r2-m3-verifier-v3.mjs';
import { runM3CampaignV3 } from './lib/timing-r2-m3-campaign-v3.mjs';

function readV3LedgerState() {
  const ledgerPath = path.resolve(ROOT, M3_V3_NAMESPACE.output, M3_V3_NAMESPACE.ledger);
  return {
    v3AttemptConsumed: fs.existsSync(ledgerPath),
    v3LedgerFile: M3_V3_NAMESPACE.output + '/' + M3_V3_NAMESPACE.ledger,
  };
}

export async function executeM3CliV3(args) {
  try {
    if (args.length === 2 && args[0] === '--verify-engineering') {
      const m = JSON.parse(fs.readFileSync(safeM3PathV3(ROOT, args[1])));
      return { exitCode: 0, ...verifyM3EngineeringV3(m) };
    }
    if (args.length === 2 && args[0] === '--verify-packet') {
      return {
        exitCode: 0,
        ...validateM3ProposalV3(JSON.parse(fs.readFileSync(safeM3PathV3(ROOT, args[1])))),
        nativeExecuted: false,
      };
    }
    if (args.length === 2 && args[0] === '--verify-run') {
      return { exitCode: 0, ...verifyM3SavedRunV3(safeM3PathV3(ROOT, args[1])) };
    }
    if (args.length === 1 && args[0] === '--build-and-measure') {
      if (!process.execArgv.includes('--max-old-space-size=192')) {
        throw new Error('M3_V3_PARENT_HEAP_FLAG');
      }
      const b = prepareM3PhysicalBindingV3();
      const controller = new AbortController();
      const abort = () => controller.abort();
      process.once('SIGINT', abort);
      process.once('SIGTERM', abort);
      try {
        const result = await runM3CampaignV3(b, { signal: controller.signal });
        return {
          exitCode: result.classification === 'timing_screen_passed_on_this_host_once' ? 0 : 2,
          ...result,
        };
      } finally {
        process.removeListener('SIGINT', abort);
        process.removeListener('SIGTERM', abort);
      }
    }
    throw new Error('M3_V3_UNSUPPORTED_CLI');
  } catch (e) {
    return {
      exitCode: 2,
      error: e.message,
      stage8Complete: false,
      ...readV3LedgerState(),
    };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await executeM3CliV3(process.argv.slice(2));
  console.log(JSON.stringify(r));
  process.exitCode = r.exitCode;
}
