/** V21 controlled-extension acceptance CLI (--verify-packet | --verify-run | --measure). */
import {fileURLToPath} from 'node:url';
import {readBoundedBytesV20} from '../integrity-v20/pinned-file.mjs';
import {hashV21, verifyAcceptancePacketV21} from './authority.mjs';
import {runPhysicalAcceptanceV21} from './campaign.mjs';
import {verifyPhysicalAcceptanceRunV21} from './saved-run.mjs';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [mode, ...args] = process.argv.slice(2);
    let result;
    if (mode === '--verify-packet' && args.length === 1) {
      const bytes = readBoundedBytesV20(args[0]);
      result = {packetSha256: hashV21(bytes), ...verifyAcceptancePacketV21(JSON.parse(bytes))};
    } else if (mode === '--verify-run' && args.length === 1) {
      result = verifyPhysicalAcceptanceRunV21(args[0]);
    } else if (mode === '--measure' && args.length === 3) {
      result = await runPhysicalAcceptanceV21({packetPath: args[0], packetSha256: args[1], receiptPath: args[2]});
    } else {
      throw Error('ACCEPTANCE_V21_USAGE');
    }
    console.log(JSON.stringify(result));
    if (result.controlledExtensionAccepted === false && mode !== '--verify-packet') process.exitCode = 2;
  } catch (e) {
    console.error(JSON.stringify({error: e.message, controlledExtensionAccepted: false, acceptance: false, productionCalibrated: false}));
    process.exitCode = 2;
  }
}
