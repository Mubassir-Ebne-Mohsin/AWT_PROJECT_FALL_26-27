import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  TIMER_DIAG_OUTPUT_REL,
  TIMER_DIAG_PACKET_REL,
  TIMER_DIAG_RECEIPT_REL,
  executeTimerDiagV1,
  verifyTimerDiagPacketV1,
  verifyTimerDiagSavedRunV1,
} from './lib/timing-r2-m3-timer-diag-v1.mjs';

export async function runTimerDiagCliV1(argv = process.argv.slice(2)) {
  const mode = argv[0];
  try {
    if (mode === '--verify-packet') {
      const packetPath = argv[1] || TIMER_DIAG_PACKET_REL;
      const result = verifyTimerDiagPacketV1({ packetPath, requireReceipt: false });
      return { exitCode: 0, output: { exitCode: 0, ...result } };
    }
    if (mode === '--verify-run') {
      const runDir = argv[1] || TIMER_DIAG_OUTPUT_REL;
      const result = verifyTimerDiagSavedRunV1({ runDir });
      return { exitCode: 0, output: { exitCode: 0, ...result } };
    }
    if (mode === '--build-and-run') {
      const packetPath = argv[1] || TIMER_DIAG_PACKET_REL;
      const result = await executeTimerDiagV1({ packetPath, receiptPath: TIMER_DIAG_RECEIPT_REL });
      return { exitCode: 0, output: { exitCode: 0, ...result } };
    }
    return {
      exitCode: 2,
      output: { exitCode: 2, error: 'USAGE: --verify-packet [packet] | --build-and-run [packet] | --verify-run [dir]' },
    };
  } catch (err) {
    return { exitCode: 2, output: { exitCode: 2, error: err?.message || String(err) } };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runTimerDiagCliV1().then(({ exitCode, output }) => {
    console.log(JSON.stringify(output));
    process.exitCode = exitCode;
  });
}
