import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {verifyBootstrapPacketV9,hashV9} from './bootstrap-permit-v9.mjs';
import {runAuthorizedBootstrapV9,verifyBootstrapRunV9} from './bootstrap-runtime-v9.mjs';
// Verification is byte-reading only. --measure requires a separately ACTIVE exact owner receipt.
if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{
    const [mode,...args]=process.argv.slice(2);let result;
    if(mode==='--verify-packet'&&args.length===1){const b=fs.readFileSync(args[0]);result={packetSha256:hashV9(b),...verifyBootstrapPacketV9(JSON.parse(b))};}
    else if(mode==='--verify-run'&&args.length===1)result=verifyBootstrapRunV9(args[0]);
    else if(mode==='--measure'&&args.length===4){const [packetPath,packetSha256,receiptPath,outputRoot]=args;result=await runAuthorizedBootstrapV9({packetPath,packetSha256,receiptPath,outputRoot});}
    else throw Error('USAGE: --verify-packet PATH | --verify-run DIRECTORY | --measure PACKET SHA256 ACTIVE_RECEIPT EXISTING_OUTPUT_ROOT');
    console.log(JSON.stringify(result));if(result.bootstrapScreenPassed===false)process.exitCode=2;
  }catch(e){console.error(JSON.stringify({error:e.message}));process.exitCode=2;}
}
