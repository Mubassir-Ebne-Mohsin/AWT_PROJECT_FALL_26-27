'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const here=__dirname;
const tests=[path.join(here,'browser-temp.test.cjs'),path.join(here,'packet.test.cjs'),path.join(here,'environment-order.test.cjs'),path.join(here,'policy.test.cjs'),path.join(here,'rehearsal-integration.test.cjs')];
const outFile=path.join(here,'../../../../docs/audit/ai-investigation-workspace-w13r8-20261220/packaging-review/fault-results-final.json');

const faults=[
  {name:'envSanitizerCaseSensitive',file:path.join(here,'common.cjs'),find:'retainedEnvironmentNames.has(key.toUpperCase())',replace:'retainedEnvironmentNames.has(key)'},
  {name:'pgDataDirInRepoPath',file:path.join(here,'common.cjs'),find:"const pgClusterRoot=()=>path.join(fs.realpathSync(os.tmpdir()),'stressforge-'+RUN);",replace:"const pgClusterRoot=()=>path.join(audit,'postgres-'+RUN);"},
  {name:'rehearsalFloorLowered',file:path.join(here,'common.cjs'),find:'const REHEARSAL_MINIMUM_MIB=768;',replace:'const REHEARSAL_MINIMUM_MIB=512;'},
  {name:'parentFloorWrong',file:path.join(here,'driver.cjs'),find:'minimumAvailableMiB:S.REHEARSAL_MINIMUM_MIB',replace:'minimumAvailableMiB:1024'},
  {name:'hostFloorWrong',file:path.join(here,'backend.cjs'),find:'minimumAvailableMiB:S.REHEARSAL_MINIMUM_MIB',replace:'minimumAvailableMiB:2048'},
  {name:'hostUsesLegacyMemoryR3',file:path.join(here,'backend.cjs'),find:"require('./memory-parent.cjs')",replace:"require('../investigation-integration/memory-r3.cjs')"},
  {name:'memoryParentAllows512',file:path.join(here,'memory-parent.cjs'),find:'if(![768,1024,2048].includes(requiredAvailableMiB))',replace:'if(![512,768,1024,2048].includes(requiredAvailableMiB))'},
  {name:'nextStartWrongW13Phase',file:path.join(here,'driver.cjs'),find:"SF_W13_PHASE:'build'",replace:"SF_W13_PHASE:'rehearsal'"},
  {name:'buildBindingRemoved',file:path.join(here,'check.cjs'),find:"assert.equal(receipt[key],binding[key],'BUILD_BINDING_MISMATCH');",replace:';'},
  {name:'approvalBypassed',file:path.join(here,'common.cjs'),find:"assert.equal(a.authorized,true,'OWNER_AUTHORIZATION_REQUIRED');",replace:';'},
  {name:'modelPostAllowed',file:path.join(here,'common.cjs'),find:"return {allowed:false,reason:'MODEL_POST'};",replace:'return {allowed:true};'},
  {name:'redisPullAllowed',file:path.join(here,'common.cjs'),find:"'--pull=never'",replace:"'--pull=always'"},
  {name:'liveModelAllowed',file:path.join(here,'common.cjs'),find:'assert.equal(a.liveModelCallsAuthorized,false);',replace:';'},
  {name:'validateMemoryFloorWeakened',file:path.join(here,'check.cjs'),find:"assert.ok(r.availableMiB>=minMiB,'MEMORY_FLOOR');",replace:';'},
  {name:'buildPhaseReenabled',file:path.join(here,'check.cjs'),find:"PHASES=['rehearsal']",replace:"PHASES=['build','rehearsal']"},
  {name:'hostCleanupWeakened',file:path.join(here,'check.cjs'),find:'assert.equal(host.temporaryDataRemoved,true);',replace:';'},
  {name:'pgHostCheckRemoved',file:path.join(here,'driver.cjs'),find:"assert.equal(fs.existsSync(path.join(data,'postmaster.pid')),true,'PG_NOT_STARTED_BY_HOST');",replace:';'},
  {name:'pgStopProofRemoved',file:path.join(here,'check.cjs'),find:"assert.equal(pgStop.pgStopped,true,'PG_STOP_UNVERIFIED');",replace:';'}
];

function runSuite(envExtra={}){
  return spawnSync(process.execPath,['--test','--test-reporter=tap',...tests],{cwd:here,encoding:'utf8',timeout:120000,env:{...process.env,...envExtra}});
}

function checkSyntax(file,find,replace,name){
  const source=fs.readFileSync(file,'utf8');
  assert.ok(source.includes(find),'FAULT_TARGET_NOT_FOUND:'+name);
  const mutated=source.replace(find,replace);
  const tmp=path.join(os.tmpdir(),`sf-w13r8-syn-${name}-${process.pid}.cjs`);
  try{
    fs.writeFileSync(tmp,mutated);
    const r=spawnSync(process.execPath,['--check',tmp],{encoding:'utf8',timeout:15000});
    assert.equal(r.status,0,'MUTATED_SYNTAX_ERROR:'+name+':'+r.stderr);
  }finally{
    if(fs.existsSync(tmp))fs.unlinkSync(tmp);
  }
}

const extra=[{name:'runtimeEnvBeforeConsumed',file:path.join(here,'backend.cjs'),find:"await require('./check.cjs').assertConsumedPhase('rehearsal');Object.assign(process.env,S.runtimeEnvironment(dir));",replace:"Object.assign(process.env,S.runtimeEnvironment(dir));await require('./check.cjs').assertConsumedPhase('rehearsal');"},{name:'consumedCheckRemoved',file:path.join(here,'backend.cjs'),find:"await require('./check.cjs').assertConsumedPhase('rehearsal');",replace:';'},{name:'offlineGuardRemoved',file:path.join(here,'backend.cjs'),find:'S.enforceOfflineBackend();',replace:';'},{name:'runtimeEnvMissing',file:path.join(here,'backend.cjs'),find:'Object.assign(process.env,S.runtimeEnvironment(dir));',replace:';'}];extra.push({name:'freezeReceiptActivated',file:path.join(here,'check.cjs'),find:"authorized:false,phase:'rehearsal'",replace:"authorized:true,phase:'rehearsal'"},{name:'freezeBuildBindingChanged',file:path.join(here,'check.cjs'),find:'buildManifestSha256:binding.buildManifestSha256',replace:"buildManifestSha256:'0'.repeat(64)"},{name:'freezeSealedProofSkipped',file:path.join(here,'check.cjs'),find:'await S.verify(oldSaved.files);',replace:';'});faults.push(...extra,...[{"name":"parentTempNotScoped","file":"C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE\\nest-boilerplate\\nest-boilerplate\\test\\investigation-workspace-w13r8\\browser-temp.cjs","find":"env.TEMP=directory;","replace":"env.TEMP=env.TEMP;"},{"name":"parentTmpNotScoped","file":"C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE\\nest-boilerplate\\nest-boilerplate\\test\\investigation-workspace-w13r8\\browser-temp.cjs","find":"env.TMP=directory;","replace":"env.TMP=env.TMP;"},{"name":"parentScopeNotAwaited","file":"C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE\\nest-boilerplate\\nest-boilerplate\\test\\investigation-workspace-w13r8\\browser-temp.cjs","find":"return await launch();","replace":"return launch();"},{"name":"parentRestorationSkipped","file":"C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE\\nest-boilerplate\\nest-boilerplate\\test\\investigation-workspace-w13r8\\browser-temp.cjs","find":"if(entry.present)env[entry.key]=entry.value;else delete env[entry.key];","replace":""},{"name":"absentTempRestoredAsUndefined","file":"C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE\\nest-boilerplate\\nest-boilerplate\\test\\investigation-workspace-w13r8\\browser-temp.cjs","find":"else delete env[entry.key];","replace":"else env[entry.key]=undefined;"},{"name":"browserProfileGuardRemoved","file":"C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE\\nest-boilerplate\\nest-boilerplate\\test\\investigation-workspace-w13r8\\browser.cjs","find":"assert.ok(profile&&S.inside(path.join(dir,'browser-temp'),fs.realpathSync(profile)),'OWNED_BROWSER_PROFILE_REQUIRED');","replace":";"},{"name":"concurrentScopeAllowed","file":"C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE\\nest-boilerplate\\nest-boilerplate\\test\\investigation-workspace-w13r8\\browser-temp.cjs","find":"assert.ok(!active.has(env),'CONCURRENT_BROWSER_TEMP_SCOPE');","replace":";"}]);fs.mkdirSync(path.dirname(outFile),{recursive:true});
const baseline=runSuite();fs.writeFileSync(path.join(path.dirname(outFile),'baseline.tap'),baseline.stdout+baseline.stderr,{flag:'wx'});
if(baseline.status!==0){
  console.error('BASELINE_FAILED');
  console.error(baseline.stdout);
  console.error(baseline.stderr);
  process.exit(1);
}

const results=[];
let detected=0;
for(const f of faults){
  checkSyntax(f.file,f.find,f.replace,f.name);
  const r=runSuite({SF_W13R8_FAULT:JSON.stringify(f),NODE_OPTIONS:'--require '+JSON.stringify(path.join(here,'fault-preload.cjs'))});
  const combined=(r.stdout||'')+(r.stderr||'');fs.writeFileSync(path.join(path.dirname(outFile),'fault-'+f.name+'.tap'),combined,{flag:'wx'});
  const validDetection=r.status!==0&&!/FAULT_NOT_APPLIED|SyntaxError/.test(combined)&&/# fail [1-9]/.test(combined);
  if(validDetection)detected++;
  results.push({name:f.name,syntaxValid:true,detected:validDetection,exitCode:r.status});
}

fs.mkdirSync(path.dirname(outFile),{recursive:true});
const report={total:faults.length,detected,allDetected:detected===faults.length,baselineStatus:baseline.status,results};
fs.writeFileSync(outFile,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({total:report.total,detected:report.detected,allDetected:report.allDetected}));
if(!report.allDetected)process.exit(2);
