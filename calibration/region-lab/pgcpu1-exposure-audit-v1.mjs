/** Read-only inputs. This CLI never writes receipts, runs, fits or snapshots. */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {scanPgCpu1Exposure,verifyPgCpu1ExposureSnapshot} from './lib/pgcpu1-exposure-scan-v1.mjs';
import {readPgCpu1AnalysisFile} from './lib/pgcpu1-analysis-files-v1.mjs';
import {pgCpu1Hash} from './lib/pgcpu1-spec-v1.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const summary=r=>({status:r.status,scope:r.scope,records:r.records,files:r.files.length,jsonBytes:r.totalJsonBytes,inventorySha256:r.inputInventorySha256,collisions:r.collisions.length,ambiguous:r.ambiguous.length,issues:r.issues.length,phaseChecks:r.phaseChecks,fittingAuthorized:false,physicalExecuted:false});
if(process.argv[2]==='--scan-readonly'&&process.argv.length===3){const r=scanPgCpu1Exposure(root);process.stdout.write(JSON.stringify(summary(r),null,2)+'\n');process.exitCode=r.status==='NO_COLLISION_IN_DECLARED_LOCAL_SCOPE'?0:2;}
else if(process.argv[2]==='--verify-snapshot'&&process.argv.length===5){
 const bytes=readPgCpu1AnalysisFile(path.resolve(process.argv[3]),64*1024*1024);if(pgCpu1Hash(bytes)!==process.argv[4])throw Error('PGCPU1_EXPOSURE_SNAPSHOT_HASH');const previous=JSON.parse(bytes);if(previous.origin!=='local-filesystem-audit')throw Error('PGCPU1_EXPOSURE_LOCAL_SNAPSHOT_REQUIRED');const r=verifyPgCpu1ExposureSnapshot(root,previous);process.stdout.write(JSON.stringify(r,null,2)+'\n');process.exitCode=r.stable?0:2;
}else throw Error('PGCPU1_EXPOSURE_READ_ONLY_MODE_REQUIRED');
