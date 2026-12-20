param([switch]$Remove)
$ErrorActionPreference='Stop'
$repo=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$runId='investigation-i1-185db6f471ca494b89a3dfaf46799a75'
$run=Join-Path $repo ('docs\audit\ai-investigation-integration-20261217\runs\'+$runId)
$config=Get-Content -LiteralPath (Join-Path $run 'config.json') -Raw | ConvertFrom-Json
$tempParent=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$expected=Join-Path $tempParent ('stressforge-'+$runId)
$target=[IO.Path]::GetFullPath($config.clusterRoot).TrimEnd('\')
if($target -ne $expected -or [IO.Path]::GetDirectoryName($target) -ne $tempParent -or $config.runId -ne $runId){throw 'TARGET_OUTSIDE_EXACT_TEMP_SCOPE'}
if(-not (Test-Path -LiteralPath $target -PathType Container)){throw 'TARGET_MISSING_REQUIRES_REVIEW'}
$resolved=(Resolve-Path -LiteralPath $target -ErrorAction Stop).ProviderPath.TrimEnd('\')
if($resolved -ne $expected){throw 'RESOLVED_TARGET_MISMATCH'}
$stack=New-Object Collections.Generic.Stack[string];$stack.Push($resolved);$entries=0
while($stack.Count -gt 0){
 $next=$stack.Pop();$item=Get-Item -LiteralPath $next -Force -ErrorAction Stop
 if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'REPARSE_POINT_REFUSED'}
 $entries++
 if($item.PSIsContainer){foreach($entry in @(Get-ChildItem -LiteralPath $item.FullName -Force -ErrorAction Stop)){$stack.Push($entry.FullName)}}
}
$markerFile=Join-Path $resolved 'ownership.json'
if(-not (Test-Path -LiteralPath $markerFile)){$markerFile=Join-Path $resolved 'marker.json'}
$marker=Get-Content -LiteralPath $markerFile -Raw | ConvertFrom-Json
if($marker.runId -ne $runId -or $marker.scope -ne 'AI_INVESTIGATION_INTEGRATION'){throw 'OWNERSHIP_MARKER_MISMATCH'}
$stop=Get-Content -LiteralPath (Join-Path $run 'postgres-stop-fast.process.json') -Raw | ConvertFrom-Json
if($stop.exitCode -ne 0 -or $stop.status -ne 'SUCCEEDED'){throw 'POSTGRES_STOP_NOT_PROVEN'}
if(Test-Path -LiteralPath (Join-Path $resolved 'data\postmaster.pid')){throw 'POSTMASTER_PID_PRESENT'}
$hosts=@(Get-Content -LiteralPath (Join-Path $run 'host-pids.json') -Raw | ConvertFrom-Json)
$all=@(Get-CimInstance Win32_Process -ErrorAction Stop)
foreach($hostReceipt in $hosts){if(@($all | Where-Object {$_.ProcessId -eq $hostReceipt.pid}).Count -ne 0){throw 'RECORDED_HOST_PID_PRESENT'}}
$configPath=Join-Path $run 'config.json'
$owned=@($all | Where-Object {$_.CommandLine -and ($_.CommandLine.IndexOf($resolved,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $_.CommandLine.IndexOf($configPath,[StringComparison]::OrdinalIgnoreCase) -ge 0)})
if($owned.Count -ne 0){throw 'TEST_PROCESS_STILL_PRESENT'}
$report=@{runId=$runId;target=$resolved;markerVerified=$true;entriesChecked=$entries;reparsePoints=0;recordedHostPidsAbsent=@($hosts | ForEach-Object {$_.pid});matchingProcesses=0;postgresStopExitCode=$stop.exitCode;removed=$false;originalRunEvidenceModified=$false}
if($Remove){Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction Stop;if(Test-Path -LiteralPath $resolved){throw 'TARGET_REMAINS'};$report.removed=$true}
$report | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'temporary-directory-resolution.json') -Encoding ASCII
$report | ConvertTo-Json -Depth 4
