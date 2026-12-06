/** Runs the reviewed fault definitions with separate output and stronger checks.
 * Target implementation/tests are never edited. Native variants are TEXT only. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=new URL('../../../../',import.meta.url),toolURL=new URL('calibration/region-lab/tools/check-pgcpu1-typed-host-v2.mjs',root),out=fileURLToPath(new URL('./faults/',import.meta.url));
mkdirSync(out,{recursive:true});let source=readFileSync(toolURL,'utf8');const originalSha256=createHash('sha256').update(source).digest('hex');
assert.equal(originalSha256,'56270830b7d26bc1dfaf127b3d23f8231c2fa0e567497c0efc3bc7b289b4cdd8');
const one=(from,to)=>{assert.equal(source.split(from).length,2,'Unique adapter anchor');source=source.replace(from,to);};
one("const AUDIT_DIR=join(ROOT,'docs','audit','region-lab-calibration-2026-11-28','pgcpu1-typed-host-20261206');",'const AUDIT_DIR='+JSON.stringify(out)+';');
one("  const run=spawnSync(process.execPath,['--test',TEST_FILE,REVIEW_TEST_FILE],{encoding:'utf8',env,timeout:30000});",`  const parse=fault.native?null:spawnSync(process.execPath,['--check',join(tmpLib,fault.file)],{encoding:'utf8',timeout:10000,windowsHide:true});
  const run=spawnSync(process.execPath,['--test','--test-reporter=tap',TEST_FILE,REVIEW_TEST_FILE],{encoding:'utf8',env,timeout:30000,windowsHide:true});`);
one("  const syntaxValid=!/SyntaxError/.test(combined);","  const syntaxValid=(fault.native||parse?.status===0)&&!/SyntaxError/.test(combined);");
one('  const detected=failed&&!timedOut&&!cancelled&&syntaxValid;',`  writeFileSync(join(AUDIT_DIR,fault.id+'.txt'),combined,'utf8');
  const testBodyFailed=/failureType: 'testCodeFailure'/.test(combined)&&/# tests 31\\r?\\n/.test(combined);
  const detected=failed&&!timedOut&&!cancelled&&syntaxValid&&testBodyFailed&&!/ERR_MODULE_NOT_FOUND|ERR_UNKNOWN_FILE_EXTENSION|ERR_UNSUPPORTED_DIR_IMPORT|testTimeoutFailure|unhandledRejection/.test(combined);`);
one('syntaxValid});','syntaxValid,independentJsParse:parse?.status??null,nativeTextOnly:Boolean(fault.native),testBodyFailed});');
one('  rmSync(dir,{recursive:true,force:true});',"  if(!resolve(dir).startsWith(join(resolve(tmpdir()),'sf-typed-host-fault-')))throw Error('Unexpected temporary fault directory');\n  rmSync(dir,{recursive:true,force:true});");
// Preserve repository-relative resolution without writing the reviewed tool.
source=source.replaceAll('import.meta.url',JSON.stringify(toolURL.href));
writeFileSync(out+'/adapter-provenance.json',JSON.stringify({originalToolSha256:originalSha256,adaptedToolSha256:createHash('sha256').update(source).digest('hex'),changes:['separate audit destination','explicit TAP output and per-fault logs','node --check for each JavaScript mutant','require all 31 tests to load and test-body failure','exclude import errors/timeouts/unhandled rejection','temporary directory cleanup guard'],nativeCompilation:false},null,2)+'\n');
await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
