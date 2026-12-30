/** Independent syntax-valid source-fault mutation checker for pgcpu1-inactive-review-v4.mjs.
 * Requires an explicit new output directory; never modifies repo sources or overwrites prior audit evidence. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

if(process.argv.length!==3)throw Error('USAGE: node check-pgcpu1-inactive-review-v4.mjs <new-output-dir>');
const outDir=path.resolve(process.argv[2]);
if(fs.existsSync(outDir))throw Error('OUTPUT_DIR_ALREADY_EXISTS: '+outDir);
fs.mkdirSync(outDir,{recursive:true});

const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const libDir=path.join(repoRoot,'calibration/region-lab/lib');
const verifierPath=path.join(libDir,'pgcpu1-inactive-review-v4.mjs');
const testPath=path.join(repoRoot,'calibration/region-lab/test/pgcpu1-inactive-review-v4.test.mjs');
const original=fs.readFileSync(verifierPath,'utf8');

const mutations=[
 {id:'V4-authority-guard',from:"p.compilationAuthorized===false&&",to:"(p.compilationAuthorized===false||true)&&"},
 {id:'V4-method-pin-guard',from:"p.chronologySha256===BOOTSTRAP_CHRONOLOGY_V3_SHA256,",to:"true,"},
 {id:'V4-gates-guard',from:"equal(p.validity,m.unchangedAcceptance.validity)&&",to:"true&&"},
 {id:'V4-input-bytes-guard',from:"check(Buffer.isBuffer(b)&&b.length===f.bytes&&hash(b)===f.sha256,'INPUT_BYTES');",to:"check(Buffer.isBuffer(b),'INPUT_BYTES');"},
 {id:'V4-env-preread-guard',from:"const safe=p=>typeof p==='string'&&p.length>0&&p.length<=2048&&!/[\\0\\r\\n]/.test(p)&&!/(^|[\\\\/])(?:\\.env(?:[.\\\\/]|$)|\\.\\.(?:[\\\\/]|$))/i.test(p);",to:"const safe=p=>typeof p==='string'&&p.length>0;"},
 {id:'V4-discovery-reachability',from:"check(reached.size===nodes.size,'DISCOVERY_UNREACHABLE');",to:"check(reached.size>=0,'DISCOVERY_UNREACHABLE');"},
 {id:'V4-build-target-guard',from:"check(exp&&a.target===exp.target&&a.platform==='x64'&&a.compilationAuthorized===false&&a.binarySha256===null",to:"check(exp&&a.platform==='x64'"},
 {id:'V4-d1-closure-guard',from:"const closureCheck=verifyNativeDescendantClosureV1({inputs:closureInputs,config:hostCfg});",to:"const closureCheck={sourceConsistent:true,compileAuthorized:false,executionAuthorized:false};"},
 {id:'V4-prelude-closure-guard',from:"check(expectedJs.length===preludePaths.length&&expectedJs.every(x=>preludePaths.some(y=>key(y)===key(x))),'PRELUDE_CLOSURE');",to:"check(expectedJs.length>=0,'PRELUDE_CLOSURE');"},
 {id:'V4-tdh-readiness-guard',from:"tdh.qualifiedCatalogAvailable===false&&",to:"true&&"},
 {id:'V4-exposure-stability-guard',from:"exposure.stable===true&&",to:"true&&"},
 {id:'V4-inactive-binding-guard',from:"k=>typeof p.binding[k]==='string'&&p.binding[k].endsWith('.NOT-ACTIVE')",to:"k=>typeof p.binding[k]==='string'"}
];

const results=[];
for(const m of mutations){
 if(!original.includes(m.from))throw Error('ANCHOR_NOT_FOUND: '+m.id);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-review4-fault-'));
 const mutatedFile=path.join(tmp,'pgcpu1-inactive-review-v4.mjs');
 const mutated=original.replace(m.from,m.to).replaceAll("'./pgcpu1-","'"+pathToFileURL(libDir).href+"/pgcpu1-");
 fs.writeFileSync(mutatedFile,mutated,'utf8');
 const syn=spawnSync(process.execPath,['--check',mutatedFile],{encoding:'utf8'});
 if(syn.status!==0)throw Error('MUTATED_SYNTAX_ERROR: '+m.id+'\n'+syn.stderr);
 const run=spawnSync(process.execPath,['--test','--test-reporter=tap',testPath],{
  encoding:'utf8',
  env:{...process.env,PGCPU1_REVIEW4_VERIFIER_URL:pathToFileURL(mutatedFile).href},
  timeout:60000
 });
 const tap=(run.stdout||'')+(run.stderr||'');
 fs.writeFileSync(path.join(outDir,`${m.id}.tap`),tap,'utf8');
 const hasAssertionError=/AssertionError/.test(tap);
 const hasBadError=/SyntaxError|ERR_MODULE_NOT_FOUND|timed out/.test(tap);
 const detected=run.status===1&&hasAssertionError&&!hasBadError;
 const row={id:m.id,kind:'JS-behavioral',detected,status:run.status,signal:run.signal,hasAssertionError,hasSyntaxOrImportOrTimeout:hasBadError};
 results.push(row);
 console.log(JSON.stringify(row));
 fs.rmSync(tmp,{recursive:true,force:true});
}

const summary={total:results.length,detected:results.filter(r=>r.detected).length,jsBehavioral:results.length,nativeTextOnly:0,results};
fs.writeFileSync(path.join(outDir,'source-faults.json'),JSON.stringify(summary,null,2)+'\n','utf8');
if(summary.detected!==summary.total)process.exit(1);
