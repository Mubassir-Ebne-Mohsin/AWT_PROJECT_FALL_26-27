// Additive CLI entrypoint for postgres-stability-r2 bounded 18-cell PostgreSQL stability diagnostic.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PG_R2_NAMESPACE,
  ROOT,
  preparePgR2PhysicalBinding,
  safePgR2Path,
  validatePgR2Proposal,
} from './lib/pg-stability-r2v2-binding.mjs';
import { runPgDiagnosticR2 } from './lib/pg-stability-r2v2-campaign.mjs';
import { verifyPgSavedRunR2 } from './lib/pg-stability-r2v2-verifier.mjs';

function readPgR2LedgerState() {
  const ledgerPath = path.resolve(ROOT, PG_R2_NAMESPACE.output, PG_R2_NAMESPACE.ledger);
  return {
    pgR2AttemptConsumed: fs.existsSync(ledgerPath),
    pgR2LedgerFile: PG_R2_NAMESPACE.output + '/' + PG_R2_NAMESPACE.ledger,
  };
}

export async function executePgR2Cli(args) {
  try {
    if (args.length === 2 && args[0] === '--verify-packet') {
      const pkg = JSON.parse(fs.readFileSync(safePgR2Path(ROOT, args[1]), 'utf8'));
      return { exitCode: 0, ...validatePgR2Proposal(pkg, { root: ROOT }), nativeExecuted: false };
    }
    if (args.length === 2 && args[0] === '--verify-run') {
      return { exitCode: 0, ...verifyPgSavedRunR2(safePgR2Path(ROOT, args[1])) };
    }
    if (args.length === 1 && args[0] === '--measure') {
      if (!process.execArgv.includes('--max-old-space-size=192')) {
        throw new Error('PG_STABILITY_R2_PARENT_HEAP_FLAG');
      }
      const binding = preparePgR2PhysicalBinding({ root: ROOT });
      const controller = new AbortController();
      const abort = () => controller.abort();
      process.once('SIGINT', abort);
      process.once('SIGTERM', abort);
      try {
        const result = await runPgDiagnosticR2(binding, { signal: controller.signal });
        return {
          exitCode: result.classification === 'inconclusive' ? 2 : 0,
          ...result,
        };
      } finally {
        process.removeListener('SIGINT', abort);
        process.removeListener('SIGTERM', abort);
      }
    }
    throw new Error('PG_STABILITY_R2_UNSUPPORTED_CLI');
  } catch (e) {
    return {
      exitCode: 2,
      error: e.message,
      stage8Complete: false,
      ...readPgR2LedgerState(),
    };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await executePgR2Cli(process.argv.slice(2));
  console.log(JSON.stringify(r));
  process.exitCode = r.exitCode;
}
