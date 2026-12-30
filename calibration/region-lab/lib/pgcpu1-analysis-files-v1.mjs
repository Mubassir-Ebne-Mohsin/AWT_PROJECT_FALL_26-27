import fs from 'node:fs';
const secret=p=>typeof p!=='string'||/(^|[\\/])\.env(?:[.\\/]|$)/i.test(p);
/** Canonical-name guard must run before stat/read: an innocuous-looking symlink
 * inside the evidence directory must not turn into an environment-file read. */
export function readPgCpu1AnalysisFile(file,cap,io=fs){
 if(secret(file))throw Error('PGCPU1_NINE_SECRET_PATH');
 const canonical=io.realpathSync(file);if(secret(canonical))throw Error('PGCPU1_NINE_SECRET_PATH');
 const stat=io.statSync(canonical);if(!stat.isFile()||!Number.isSafeInteger(cap)||cap<=0||stat.size>cap)throw Error('PGCPU1_NINE_FILE_CAP');
 return io.readFileSync(canonical);
}
