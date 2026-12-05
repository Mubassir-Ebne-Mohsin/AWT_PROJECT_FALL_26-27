/** Read-only saved-evidence analysis. No activation or measurement command. */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {readPgCpu1AnalysisFile} from './lib/pgcpu1-analysis-files-v1.mjs';
import {analyzePgCpu1NineCellQualification} from './lib/pgcpu1-nine-cell-analysis-v1.mjs';
if(process.argv.length!==5||process.argv[2]!=='--analyze-saved')throw Error('PGCPU1_NINE_READ_ONLY_ANALYSIS_REQUIRED');
if(/(^|[\\/])\.env(?:[.\\/]|$)/i.test(process.argv[3]))throw Error('PGCPU1_NINE_SECRET_PATH');
const repository=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),manifestPath=fs.realpathSync(path.resolve(process.argv[3])),base=path.dirname(manifestPath);
const readBounded=readPgCpu1AnalysisFile;
const inside=p=>{const relative=path.relative(base,p);return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);};
const result=analyzePgCpu1NineCellQualification({manifestBytes:readBounded(manifestPath,1024*1024),expectedManifestSha256:process.argv[4],methodBytes:fs.readFileSync(path.join(repository,'calibration/region-lab/m4-postgres-cpu1-method.proposed.json')),readBytes:name=>{if(path.isAbsolute(name))throw Error('PGCPU1_NINE_RELATIVE_ONLY');const p=path.resolve(base,name);if(!inside(p)||!inside(fs.realpathSync(p)))throw Error('PGCPU1_NINE_PATH_ESCAPE');return readBounded(p,128*1024*1024);}});
process.stdout.write(JSON.stringify(result,null,2)+'\n');process.exitCode=result.classification==='candidate_for_fresh_fitting_only'?0:2;
