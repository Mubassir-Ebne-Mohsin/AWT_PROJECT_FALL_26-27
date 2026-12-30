param([Parameter(Mandatory=$true)][string]$Packet,[switch]$Execute)
$ErrorActionPreference='Stop'
$repository=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
Set-Location -LiteralPath $repository
$packetPath=if([IO.Path]::IsPathRooted($Packet)){[IO.Path]::GetFullPath($Packet)}else{[IO.Path]::GetFullPath((Join-Path $repository $Packet))}
$registry=Join-Path $PSScriptRoot 'registry.cjs'
& node $registry --verify $packetPath
if($LASTEXITCODE -ne 0){throw 'Exact release packet verification failed'}
if(-not $Execute){Write-Output 'Review only; no host check, native loading, Docker or attempt consumption';return}
$receipt=Join-Path (Split-Path -Parent $packetPath) 'approval.active.json'
& node $registry --check-approval $packetPath $receipt
if($LASTEXITCODE -ne 0){throw 'No exact active authority; nothing executed'}
$p=Get-Content -LiteralPath $packetPath -Raw | ConvertFrom-Json
if($p.invocationId -cnotin @('INV-04','INV-05')){throw 'Unknown invocation'}
if($p.invocationId -ceq 'INV-05'){foreach($port in $p.ports){if(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue){throw 'Isolated rehearsal port occupied; attempt unused'}}}
$os=Get-CimInstance Win32_OperatingSystem
$cpu=Get-CimInstance Win32_ComputerSystem
$power=Join-Path $repository $p.power.path
$ac=(& $power | Out-String).Trim()
if($LASTEXITCODE -ne 0 -or $ac -cne 'Online' -or $os.FreePhysicalMemory/1024 -lt $p.host.availableMiB -or $cpu.NumberOfLogicalProcessors -lt $p.host.cpus){throw 'Host eligibility failed before attempt consumption'}
if([IO.Directory]::GetFiles('\\.\pipe\') -notcontains '\\.\pipe\dockerDesktopLinuxEngine'){throw 'Start Docker Desktop Linux engine first; attempt unused'}
. (Join-Path $repository 'docs/audit/s9-m6-inv03-v9-20261215/HostTrees.ps1')
Initialize-HostTreeFactory $p.nativeHostTree
& node $registry --consume $packetPath $receipt
if($LASTEXITCODE -ne 0){throw 'Attempt authority/consumption failed'}
$run=Join-Path (Split-Path -Parent $packetPath) $p.runId
$deadline=[DateTime]::UtcNow.AddMilliseconds($p.wallMs)
$node=(Get-Command node -ErrorAction Stop).Source
$cleanupMode=$false
$cleanupDeadline=$deadline
function Quote-Argument([string]$s){if($s.Length -eq 0){return '""'};if($s -notmatch '[\s"]'){return $s};return '"'+([regex]::Replace([regex]::Replace($s,'(\\*)"','$1$1\"'),'(\\+)$','$1$1'))+'"'}
function Start-FailureCleanup {
 if(-not $script:cleanupMode){$script:cleanupMode=$true;$script:cleanupDeadline=[DateTime]::UtcNow.AddMilliseconds($p.host.cleanupMs)}
}
function Get-BoundedPhaseMs([int]$CapMs){
 $rem=[math]::Floor(($deadline-[DateTime]::UtcNow).TotalMilliseconds)
 if($rem -lt 1 -or $CapMs -lt 1){throw 'Release invocation deadline exhausted'}
 return [int][math]::Min($CapMs,[math]::Min(900000,$rem))
}
$samples=New-Object 'System.Collections.Generic.List[object]'
$samples.Add(@{observedAt=[DateTime]::UtcNow.ToString('o');availableMiB=[math]::Floor($os.FreePhysicalMemory/1024);logicalCpus=$cpu.NumberOfLogicalProcessors;ac=$ac})
$kind=$p.invocationId.ToLowerInvariant().Replace('-','')
$driver=if($p.invocationId -ceq 'INV-04'){'build-release.cjs'}else{'rehearse-release.cjs'}
$nextProbe=[DateTime]::UtcNow
function Invoke-ReleasePhase([string]$Label,[string[]]$DriverArgs,[int]$CapMs){
 $phaseMs=Get-BoundedPhaseMs $CapMs
 $proc=Start-OwnedProcess $node (@('--max-old-space-size=192',(Join-Path $PSScriptRoot $driver))+$DriverArgs) $repository (Join-Path (Split-Path -Parent $packetPath) ($kind+'-'+$Label)) -PhaseMs $phaseMs
 while(-not (Wait-OwnedProcess $proc 250)) {
   if($proc.RootExited -and $proc.ActiveProcesses -gt 0){throw 'Root exited with live descendants'}
   if([DateTime]::UtcNow -ge $deadline){throw 'Release invocation deadline exhausted'}
   if([DateTime]::UtcNow -ge $script:nextProbe){
     $sample=Get-CimInstance Win32_OperatingSystem
     $online=(& $power | Out-String).Trim()
     $samples.Add(@{observedAt=[DateTime]::UtcNow.ToString('o');availableMiB=[math]::Floor($sample.FreePhysicalMemory/1024);ac=$online})
     if($LASTEXITCODE -ne 0 -or $sample.FreePhysicalMemory/1024 -lt $p.host.midRunMinAvailableMiB -or $online -cne 'Online'){throw 'Release host resource gate failed; no retry'}
     $script:nextProbe=[DateTime]::UtcNow.AddSeconds(5)
   }
 }
 if((Join-OwnedProcess $proc) -ne 0){throw "Release phase $Label failed; preserve output, no retry"}
}
$failure=$null
try {
  if($p.invocationId -ceq 'INV-04'){
    Invoke-ReleasePhase 'init' @('--init',$packetPath) 120000
    Invoke-ReleasePhase 'api' @('--step',$packetPath,'api') 720000
    Invoke-ReleasePhase 'web' @('--step',$packetPath,'web') 720000
    Invoke-ReleasePhase 'proxy' @('--step',$packetPath,'proxy') 240000
    Invoke-ReleasePhase 'finalize' @('--finalize',$packetPath) 60000
  } else {
    Invoke-ReleasePhase 'parent' @('--run',$packetPath) $p.wallMs
  }
} catch {$failure=$_.Exception.Message} finally {
  Start-FailureCleanup
  $errors=@(Clear-OwnedHostTrees)
  if($p.invocationId -ceq 'INV-05'){
    try{
      $cutoff=([DateTimeOffset]$cleanupDeadline).ToUnixTimeMilliseconds().ToString([Globalization.CultureInfo]::InvariantCulture)
      $cleanupProcess=Start-OwnedProcess $node @('--max-old-space-size=192',(Join-Path $PSScriptRoot 'rehearse-release.cjs'),'--cleanup',$packetPath,$cutoff) $repository (Join-Path (Split-Path -Parent $packetPath) 'inv05-cleanup') -PhaseMs 120000
      if((Join-OwnedProcess $cleanupProcess) -ne 0){throw 'Rehearsal external cleanup failed'}
    }catch{$errors+='REHEARSAL_EXTERNAL_CLEANUP_FAILED'}
    $errors+=@(Clear-OwnedHostTrees)
  }
  $proof=Get-HostTreeProof
  $saved=@{hostDescendantsVerifiedEmpty=$proof.hostDescendantsVerifiedEmpty;cleanupErrors=$errors;records=$proof.records;failure=$failure;resourceSamples=$samples.ToArray();stage9Complete=$false}
  $json=$saved | ConvertTo-Json -Depth 15
  $bytes=[Text.UTF8Encoding]::new($false).GetBytes($json)
  $stream=[IO.File]::Open((Join-Path (Split-Path -Parent $packetPath) ($kind+'-host-result.json')),[IO.FileMode]::CreateNew)
  try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
  if($errors.Count -gt 0 -or -not $proof.hostDescendantsVerifiedEmpty){throw 'Owned host cleanup incomplete; no retry'}
}
if($failure){throw $failure}
if($p.invocationId -ceq 'INV-04'){Write-Output 'INV-04 builds finished; saved image evidence review required before INV-05.'}else{Write-Output 'INV-05 workload and external cleanup finished; separate saved-evidence review required. Stage 9 is not automatically complete.'}
