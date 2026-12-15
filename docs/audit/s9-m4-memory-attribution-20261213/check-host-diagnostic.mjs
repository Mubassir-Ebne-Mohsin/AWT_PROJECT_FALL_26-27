import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const directory=path.dirname(fileURLToPath(import.meta.url)),source=path.join(directory,'Run-HostResourceDiagnostic.ps1'),test=path.join(directory,'Test-HostResourceDiagnostic.ps1');
const run=(s,out)=>spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File',test,'-SourcePath',s,'-TestOutputRoot',out],{cwd:directory,encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:2097152});
const baselineDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'sf-host-baseline-test-')),baseline=run(source,baselineDirectory);fs.writeFileSync(path.join(directory,'tests-final.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0)throw Error('BASELINE_FAILED:'+baseline.stdout+baseline.stderr);
const independentlyVerified=[];for(const folder of fs.readdirSync(baselineDirectory)){const manifestPath=path.join(baselineDirectory,folder,'artifacts.json');if(!fs.existsSync(manifestPath))continue;const manifest=JSON.parse(fs.readFileSync(manifestPath));if(manifest.captureMode!=='INJECTED_TEST')throw Error('TEST_PROVENANCE');for(const file of manifest.files){if(!['summary.json','samples.ndjson'].includes(file.name))throw Error('TEST_ARTIFACT_PATH');const hash=createHash('sha256').update(fs.readFileSync(path.join(baselineDirectory,folder,file.name))).digest('hex');if(hash!==file.sha256)throw Error('INDEPENDENT_HASH_FAILURE');independentlyVerified.push({name:file.name,sha256:hash,verified:true});}}
fs.writeFileSync(path.join(directory,'independent-output-hashes.json'),JSON.stringify({scope:'INJECTED_ONLY',files:independentlyVerified},null,2)+'\n');
const faults=[
 ['top-every-sample','$SnapshotProvider ($true)','$SnapshotProvider ($index -eq 0)'],
 ['process-maxima','$row.maximumObservedWorkingSetMiB=[math]::Max($row.maximumObservedWorkingSetMiB,$ws)','$row.maximumObservedWorkingSetMiB=$ws'],
 ['missing-process-counter',"if($null -eq $ws -or $null -eq $private -or $null -eq $id","if($false -or $null -eq $private -or $null -eq $id"],
 ['missing-is-zero',"if ($null -eq $property -or $null -eq $property.Value -or $property.Value -is [bool]) { return $null }","if ($null -eq $property -or $null -eq $property.Value -or $property.Value -is [bool]) { return 0 }"],
 ['truncated-success',' -and $Samples.Count -eq $ExpectedMaximumSamples',''],
 ['injected-host-label',"if ($CaptureMode -eq 'REAL_HOST' -and",'if ($false -and'],
 ['cpu-validation','$percentCpu -le 100','$true'],
 ['gate-authorization','memoryGateChangeAuthorized=$false','memoryGateChangeAuthorized=$true'],
 ['overwrite-evidence',"$stream = [IO.File]::Open($Path,[IO.FileMode]::CreateNew,","$stream = [IO.File]::Open($Path,[IO.FileMode]::Create,"],
 ['early-clock','if ($observed -ge $TargetMs)','if ($true)'],
 ['discard-runtime-error',"if ($null -ne $captureFailure) {$summary.status='PARTIAL_OR_UNAVAILABLE'}","$captureFailure=$null"],
 ['output-budget',"throw 'DIAGNOSTIC_SAMPLE_BUDGET'",'$null = $line.Length']
];
const rows=[];for(const [id,before,after]of faults){const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-host-diag-fault-'));try{const text=fs.readFileSync(source,'utf8');if(text.split(before).length!==2)throw Error('FAULT_ANCHOR:'+id);const mutant=path.join(temp,'Run-HostResourceDiagnostic.ps1');fs.writeFileSync(mutant,text.replace(before,()=>after));const result=run(mutant,path.join(temp,'injected'));fs.writeFileSync(path.join(directory,'fault-'+id+'.log'),result.stdout+result.stderr);const assertionDetected=result.status!==0&&/REGRESSION_ASSERTION/.test(result.stdout+result.stderr);rows.push({id,exitCode:result.status,assertionDetected});if(!assertionDetected)throw Error('FAULT_ESCAPED:'+id+':'+result.stdout+result.stderr);}finally{if(!path.resolve(temp).startsWith(path.resolve(os.tmpdir())+path.sep+'sf-host-diag-fault-'))throw Error('TEMP_PATH');fs.rmSync(temp,{recursive:true,force:false});}}
console.log(JSON.stringify({scope:'INJECTED_ONLY',baselinePassed:true,baselineChecks:37,faults:rows,total:rows.length,detected:rows.filter(x=>x.assertionDetected).length,hostSampled:false,qualificationAttemptConsumed:false}));
