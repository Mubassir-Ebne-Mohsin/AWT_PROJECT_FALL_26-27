import fs from 'node:fs';import {fileURLToPath} from 'node:url';
import {hashV18,verifyWorkloadPacketV18} from './workload-authority-v18.mjs';import {runPhysicalWorkloadCampaignV18,verifyWorkloadRunV18} from './workload-campaign-v18.mjs';
if(process.argv[1]===fileURLToPath(import.meta.url))try{
  const [mode,...a]=process.argv.slice(2);let result;
  if(mode==='--verify-packet'&&a.length===1){const bytes=fs.readFileSync(a[0]);result={packetSha256:hashV18(bytes),...verifyWorkloadPacketV18(JSON.parse(bytes))};}
  else if(mode==='--verify-run'&&a.length===1)result=verifyWorkloadRunV18(a[0]);
  else if(mode==='--measure'&&a.length===3){const [packetPath,packetSha256,receiptPath]=a;result=await runPhysicalWorkloadCampaignV18({packetPath,packetSha256,receiptPath});}
  else throw Error('USAGE: --verify-packet PATH | --verify-run DIRECTORY | --measure PACKET SHA256 ACTIVE_RECEIPT');
  console.log(JSON.stringify(result));if(result.runtimeQualified===false)process.exitCode=2;
}catch(e){console.error(JSON.stringify({error:e.message}));process.exitCode=2;}
