/** Read-only CLI. No activation/build/run mode exists. */
import path from 'node:path';import {fileURLToPath} from 'node:url';
import {verifyInactiveReviewV3} from './lib/pgcpu1-inactive-review-v3.mjs';
import {readPgCpu1AnalysisFile} from './lib/pgcpu1-analysis-files-v1.mjs';
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==5||process.argv[2]!=='--verify-review')throw Error('PGCPU1_REVIEW3_READ_ONLY_MODE');
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),packet=readPgCpu1AnalysisFile(path.resolve(process.argv[3]),2*1024*1024);
 const result=verifyInactiveReviewV3({packetBytes:packet,expectedSha256:process.argv[4],readBytes:p=>readPgCpu1AnalysisFile(path.resolve(root,p),128*1024*1024)});process.stdout.write(JSON.stringify(result)+'\n');
}
