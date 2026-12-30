param(
  [switch]$Execute
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not $Execute) {
  throw 'EXECUTE_SWITCH_REQUIRED: Run only after separate owner authorization and activation of approval.v6-qual.json.'
}

if ([IntPtr]::Size -ne 8) {
  throw 'X64_POWERSHELL_REQUIRED'
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
$packetPath = Join-Path $scriptDir 'packet.json'
$approvalPath = Join-Path $scriptDir 'approval.v6-qual.json'
$attemptPath = Join-Path $scriptDir 'attempt.v6-qual.json'
$monitorPath = Join-Path $scriptDir 'monitor.ndjson'
$resultPath = Join-Path $scriptDir 'qual-result.json'

function Get-FileSha256Lower([string]$FilePath) {
  return (Get-FileHash -Algorithm SHA256 -LiteralPath $FilePath).Hash.ToLowerInvariant()
}

function Assert-NoReparseAncestors([string]$TargetPath) {
  $current = [System.IO.Path]::GetFullPath($TargetPath)
  while (-not [string]::IsNullOrEmpty($current)) {
    if (Test-Path -LiteralPath $current) {
      $attr = [System.IO.File]::GetAttributes($current)
      if (($attr -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw ("REPARSE_ANCESTOR:" + $current)
      }
    }
    $parent = [System.IO.Directory]::GetParent($current)
    if ($null -eq $parent) { break }
    $current = $parent.FullName
  }
}

function Get-AvailableMiB {
  $os = Get-CimInstance -ClassName Win32_OperatingSystem
  return ([double]$os.FreePhysicalMemory) / 1024.0
}

function Get-AcPowerStatus([string]$PowerExe) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $PowerExe
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $proc = [System.Diagnostics.Process]::Start($psi)
  if (-not $proc.WaitForExit(5000)) {
    try { $proc.Kill() } catch {}
    throw 'POWER_PROBE_TIMEOUT'
  }
  $stdout = $proc.StandardOutput.ReadToEnd().Trim()
  if ($proc.ExitCode -ne 0) {
    throw ("POWER_PROBE_EXIT:" + $proc.ExitCode)
  }
  return $stdout
}

# ── PHASE 1: Pre-ledger verification (failures leave attempt UNUSED) ──
if (-not (Test-Path -LiteralPath $packetPath)) { throw 'PACKET_MISSING' }
if (-not (Test-Path -LiteralPath $approvalPath)) { throw 'APPROVAL_MISSING' }
if (Test-Path -LiteralPath $attemptPath) { throw 'ATTEMPT_ALREADY_CONSUMED' }

$packetSha = Get-FileSha256Lower $packetPath
$packet = Get-Content -LiteralPath $packetPath -Raw | ConvertFrom-Json
$approval = Get-Content -LiteralPath $approvalPath -Raw | ConvertFrom-Json

if ($packet.format -ne 'RL_SV_V6_NATIVE_QUAL_1') { throw 'PACKET_FORMAT_INVALID' }
if ($approval.authorized -ne $true) { throw 'APPROVAL_NOT_AUTHORIZED' }
if ($approval.packetSha256 -ne $packetSha) { throw 'APPROVAL_PACKET_MISMATCH' }
if ($approval.attemptsAuthorized -ne 1) { throw 'APPROVAL_ATTEMPTS_MUST_BE_ONE' }
if ($approval.automaticRetry -ne $false) { throw 'APPROVAL_AUTO_RETRY_FORBIDDEN' }
if ($approval.scope.nativeQualification -ne $true) { throw 'APPROVAL_SCOPE_QUAL_REQUIRED' }
if ($approval.scope.v5Overwrite -ne $false) { throw 'APPROVAL_V5_OVERWRITE_FORBIDDEN' }
if ($approval.scope.copyToNativeDir -ne $false) { throw 'APPROVAL_NATIVE_COPY_FORBIDDEN' }

$dllPath = [string]$packet.candidateDll.path
$expectedDllSha = [string]$packet.candidateDll.sha256
$nodePath = [string]$packet.runtime.nodeExe
$expectedNodeSha = [string]$packet.runtime.nodeSha256
$powerExe = [string]$packet.powerHelper.path
$expectedPowerSha = [string]$packet.powerHelper.sha256
$qualDir = [string]$packet.workingDirectory
$expectedSelfSha = [string]$packet.harness.sha256

$actualSelfSha = Get-FileSha256Lower $MyInvocation.MyCommand.Path
if ($actualSelfSha -ne $expectedSelfSha) { throw 'HARNESS_HASH_MISMATCH' }
if (-not (Test-Path -LiteralPath $dllPath)) { throw 'CANDIDATE_DLL_MISSING' }
if ((Get-FileSha256Lower $dllPath) -ne $expectedDllSha) { throw 'CANDIDATE_DLL_HASH_MISMATCH' }
if (-not (Test-Path -LiteralPath $nodePath)) { throw 'NODE_EXE_MISSING' }
if ((Get-FileSha256Lower $nodePath) -ne $expectedNodeSha) { throw 'NODE_EXE_HASH_MISMATCH' }
if (-not (Test-Path -LiteralPath $powerExe)) { throw 'POWER_HELPER_MISSING' }
if ((Get-FileSha256Lower $powerExe) -ne $expectedPowerSha) { throw 'POWER_HELPER_HASH_MISMATCH' }

if (Test-Path -LiteralPath $qualDir) { throw 'QUAL_DIR_ALREADY_EXISTS' }
Assert-NoReparseAncestors $qualDir

$minBeforeMiB = [double]$packet.limits.minAvailableBeforeMiB
$minDuringMiB = [double]$packet.limits.minAvailableDuringMiB
$minCpus = [int]$packet.limits.minCpus
$wallBudgetMs = [int]$packet.limits.totalWallMs
$cleanupBudgetMs = [int]$packet.limits.cleanupMs
$maxArtifactBytes = [long]$packet.limits.maxArtifactBytes

$preRamMiB = Get-AvailableMiB
$logicalCpus = [int][Environment]::ProcessorCount
if ($preRamMiB -lt $minBeforeMiB) { throw ("PRELAUNCH_RAM_BELOW_2048:" + [math]::Round($preRamMiB, 2)) }
if ($logicalCpus -lt $minCpus) { throw ("PRELAUNCH_CPU_BELOW_4:" + $logicalCpus) }
$acStatus = Get-AcPowerStatus $powerExe
if ($acStatus -ne 'Online') { throw ("AC_POWER_NOT_ONLINE:" + $acStatus) }

# ── PHASE 2: Atomic attempt consumption & exclusive temp directory ──
$startedAt = [DateTime]::UtcNow.ToString('o')
$attemptObj = [ordered]@{
  format = 'RL_SV_V6_QUAL_ATTEMPT_1'
  packetSha256 = $packetSha
  candidateDllSha256 = $expectedDllSha
  nodeSha256 = $expectedNodeSha
  startedAt = $startedAt
  workingDirectory = $qualDir
  pid = $PID
  attemptConsumed = $true
  automaticRetry = $false
}
$attemptBytes = [System.Text.Encoding]::UTF8.GetBytes(($attemptObj | ConvertTo-Json -Depth 5) + "`n")
$attemptStream = [System.IO.File]::Open($attemptPath, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
try {
  $attemptStream.Write($attemptBytes, 0, $attemptBytes.Length)
  $attemptStream.Flush()
} finally {
  $attemptStream.Dispose()
}

[System.IO.Directory]::CreateDirectory($qualDir) | Out-Null

# ── PHASE 3: Load pinned DLL & run bounded cases Q1-Q5 ──
$swTotal = [System.Diagnostics.Stopwatch]::StartNew()
$monitorSamples = New-Object System.Collections.Generic.List[object]
$caseResults = New-Object System.Collections.Generic.List[object]
$minDuringObservedMiB = $preRamMiB
$maxArtifactObserved = 0L
$overallFailure = $null
$nativeLoaded = $false

function Record-Sample([string]$Phase) {
  $ram = Get-AvailableMiB
  if ($ram -lt $script:minDuringObservedMiB) { $script:minDuringObservedMiB = $ram }
  $dirBytes = 0L
  if (Test-Path -LiteralPath $qualDir) {
    $files = Get-ChildItem -LiteralPath $qualDir -File -Recurse -ErrorAction SilentlyContinue
    foreach ($f in $files) { $dirBytes += [long]$f.Length }
  }
  if ($dirBytes -gt $script:maxArtifactObserved) { $script:maxArtifactObserved = $dirBytes }
  $sample = [ordered]@{
    phase = $Phase
    at = [DateTime]::UtcNow.ToString('o')
    elapsedMs = [math]::Round($swTotal.Elapsed.TotalMilliseconds, 3)
    availableMiB = [math]::Round($ram, 3)
    artifactBytes = $dirBytes
  }
  $monitorSamples.Add($sample)
  if ($ram -lt $minDuringMiB) { throw ("DURING_RUN_RAM_BELOW_1536:" + [math]::Round($ram, 2)) }
  if ($dirBytes -gt $maxArtifactBytes) { throw ("ARTIFACT_CAP_EXCEEDED:" + $dirBytes) }
  if ($swTotal.ElapsedMilliseconds -gt $wallBudgetMs) { throw ("TOTAL_WALL_TIMEOUT:" + $wallBudgetMs) }
}

function Read-SharedText([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return '' }
  $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
  try {
    $sr = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8)
    return $sr.ReadToEnd()
  } finally {
    $fs.Dispose()
  }
}

function New-CaseEnv([string]$CaseDir) {
  $sysRoot = [Environment]::GetEnvironmentVariable('SystemRoot')
  $winDir = [Environment]::GetEnvironmentVariable('WINDIR')
  return [string[]]@(
    ('SystemRoot=' + $sysRoot),
    ('WINDIR=' + $winDir),
    ('TEMP=' + $CaseDir),
    ('TMP=' + $CaseDir)
  )
}

try {
  Record-Sample 'pre_load'
  $asm = [System.Reflection.Assembly]::LoadFrom($dllPath)
  $nativeLoaded = $true
  $ownedTreeType = $asm.GetType('StressForge.RegionPilot.HostV6.OwnedTree', $true)

  $requiredFlags = [uint32]0x2308
  $requiredJobCommit = [uint64]268435456
  $requiredProcCommit = [uint64]268435456
  $requiredActiveLimit = [uint32]2

  # Q1: Clean exit & suspended limit/membership readback
  $q1Dir = Join-Path $qualDir 'q1'
  [System.IO.Directory]::CreateDirectory($q1Dir) | Out-Null
  $q1Out = Join-Path $q1Dir 'stdout.txt'
  $q1Err = Join-Path $q1Dir 'stderr.txt'
  $q1Tree = $ownedTreeType::CreateSuspended($nodePath, [string[]]@('-e', "process.stdout.write('V6_Q1_OK\n')"), $q1Dir, $q1Dir, $q1Out, $q1Err, (New-CaseEnv $q1Dir), $expectedNodeSha, 10000, 5000)
  try {
    $lim = $q1Tree.GetLimits()
    $pidsBefore = $q1Tree.ProcessIds
    $q1SuspendedOk = ($q1Tree.Id -gt 0) -and (-not $q1Tree.RootExited) -and ($q1Tree.ActiveProcesses -eq 1) -and ($pidsBefore -contains $q1Tree.Id) -and ($lim.Flags -eq $requiredFlags) -and ($lim.ActiveProcessLimit -eq $requiredActiveLimit) -and ($lim.JobCommitBytes -eq $requiredJobCommit) -and ($lim.ProcessCommitBytes -eq $requiredProcCommit)
    if (-not $q1SuspendedOk) { throw 'Q1_SUSPENDED_READBACK_FAILED' }
    $q1Tree.Resume()
    if (-not $q1Tree.WaitForExit(5000)) { throw 'Q1_WAIT_TIMEOUT' }
    $q1Exit = $q1Tree.ExitCode
    $q1TimedOut = $q1Tree.TimedOut
    $q1ActiveAfter = $q1Tree.ActiveProcesses
    $q1PidsAfter = $q1Tree.ProcessIds.Length
    $q1Tree.CloseVerified()
    $q1Stdout = Read-SharedText $q1Out
    $q1Stderr = Read-SharedText $q1Err
    $q1Pass = ($q1Exit -eq 0) -and (-not $q1TimedOut) -and ($q1ActiveAfter -eq 0) -and ($q1PidsAfter -eq 0) -and ($q1Stdout -eq "V6_Q1_OK`n") -and ($q1Stderr.Length -eq 0)
    $caseResults.Add([ordered]@{ case = 'Q1'; pass = $q1Pass; rootId = $q1Tree.Id; flags = ('0x' + $lim.Flags.ToString('x')); jobCommitBytes = $lim.JobCommitBytes; processCommitBytes = $lim.ProcessCommitBytes; activeProcessLimit = $lim.ActiveProcessLimit; peakJobCommitBytes = $lim.PeakJobCommitBytes; peakProcessCommitBytes = $lim.PeakProcessCommitBytes; exitCode = $q1Exit; timedOut = $q1TimedOut; activeAfter = $q1ActiveAfter; pidsAfter = $q1PidsAfter; stdout = $q1Stdout; stderrBytes = $q1Stderr.Length })
    if (-not $q1Pass) { throw 'Q1_ASSERTION_FAILED' }
  } finally {
    $q1Tree.Dispose()
  }
  Record-Sample 'after_q1'

  # Q2: Wall-timeout auto-termination (exit 124)
  $q2Dir = Join-Path $qualDir 'q2'
  [System.IO.Directory]::CreateDirectory($q2Dir) | Out-Null
  $q2Out = Join-Path $q2Dir 'stdout.txt'
  $q2Err = Join-Path $q2Dir 'stderr.txt'
  $q2Tree = $ownedTreeType::CreateSuspended($nodePath, [string[]]@('-e', 'setTimeout(function(){},30000)'), $q2Dir, $q2Dir, $q2Out, $q2Err, (New-CaseEnv $q2Dir), $expectedNodeSha, 400, 5000)
  try {
    $q2Tree.Resume()
    if (-not $q2Tree.WaitForExit(5000)) { throw 'Q2_WAIT_TIMEOUT' }
    $q2Exit = $q2Tree.ExitCode
    $q2TimedOut = $q2Tree.TimedOut
    $q2TermErr = $q2Tree.TerminationError
    $q2ActiveAfter = $q2Tree.ActiveProcesses
    $q2PidsAfter = $q2Tree.ProcessIds.Length
    $q2Tree.CloseVerified()
    $q2Pass = $q2TimedOut -and ($q2Exit -eq 124) -and ($q2TermErr -eq 0) -and ($q2ActiveAfter -eq 0) -and ($q2PidsAfter -eq 0)
    $caseResults.Add([ordered]@{ case = 'Q2'; pass = $q2Pass; exitCode = $q2Exit; timedOut = $q2TimedOut; terminationError = $q2TermErr; activeAfter = $q2ActiveAfter; pidsAfter = $q2PidsAfter })
    if (-not $q2Pass) { throw 'Q2_ASSERTION_FAILED' }
  } finally {
    $q2Tree.Dispose()
  }
  Record-Sample 'after_q2'

  # Q3: Explicit TerminateAndVerify (exit 125)
  $q3Dir = Join-Path $qualDir 'q3'
  [System.IO.Directory]::CreateDirectory($q3Dir) | Out-Null
  $q3Out = Join-Path $q3Dir 'stdout.txt'
  $q3Err = Join-Path $q3Dir 'stderr.txt'
  $q3Tree = $ownedTreeType::CreateSuspended($nodePath, [string[]]@('-e', 'setTimeout(function(){},30000)'), $q3Dir, $q3Dir, $q3Out, $q3Err, (New-CaseEnv $q3Dir), $expectedNodeSha, 15000, 5000)
  try {
    $q3Tree.Resume()
    Start-Sleep -Milliseconds 150
    $q3Tree.TerminateAndVerify(5000)
    $q3TimedOut = $q3Tree.TimedOut
    $q3TermErr = $q3Tree.TerminationError
    $q3Pass = (-not $q3TimedOut) -and ($q3TermErr -eq 0)
    $caseResults.Add([ordered]@{ case = 'Q3'; pass = $q3Pass; timedOut = $q3TimedOut; terminationError = $q3TermErr })
    if (-not $q3Pass) { throw 'Q3_ASSERTION_FAILED' }
  } finally {
    $q3Tree.Dispose()
  }
  Record-Sample 'after_q3'

  # Q4: ActiveProcessLimit=2 enforcement & tree kill
  $q4Dir = Join-Path $qualDir 'q4'
  [System.IO.Directory]::CreateDirectory($q4Dir) | Out-Null
  $q4Out = Join-Path $q4Dir 'stdout.txt'
  $q4Err = Join-Path $q4Dir 'stderr.txt'
  $q4Script = "const {spawn}=require('child_process'); const c1=spawn(process.execPath,['-e','setTimeout(()=>{},20000)'],{stdio:'ignore'}); c1.on('spawn',()=>{ setTimeout(()=>{ try{ const c2=spawn(process.execPath,['-e','setTimeout(()=>{},20000)'],{stdio:'ignore'}); c2.on('error',e=>console.log('SPAWN3_BLOCKED:'+e.code)); c2.on('exit',code=>{ if(code!==0) console.log('SPAWN3_EXIT:'+code); }); }catch(e){ console.log('SPAWN3_BLOCKED:'+e.code); } },100); }); setTimeout(()=>{},20000);"
  $q4Tree = $ownedTreeType::CreateSuspended($nodePath, [string[]]@('-e', $q4Script), $q4Dir, $q4Dir, $q4Out, $q4Err, (New-CaseEnv $q4Dir), $expectedNodeSha, 15000, 5000)
  try {
    $q4Tree.Resume()
    $q4Seen = ''
    $q4ActivePeak = 0
    $deadline = [DateTime]::UtcNow.AddMilliseconds(5000)
    while ([DateTime]::UtcNow -lt $deadline) {
      $act = $q4Tree.ActiveProcesses
      if ($act -gt $q4ActivePeak) { $q4ActivePeak = $act }
      $q4Seen = Read-SharedText $q4Out
      if ($q4Seen -match 'SPAWN3_BLOCKED|SPAWN3_EXIT') { break }
      Start-Sleep -Milliseconds 50
    }
    $q4Tree.TerminateAndVerify(5000)
    $q4Blocked = ($q4Seen -match 'SPAWN3_BLOCKED|SPAWN3_EXIT') -and ($q4ActivePeak -le 2)
    $caseResults.Add([ordered]@{ case = 'Q4'; pass = $q4Blocked; activePeak = $q4ActivePeak; stdout = $q4Seen.Trim(); terminationError = $q4Tree.TerminationError })
    if (-not $q4Blocked) { throw ('Q4_ASSERTION_FAILED:' + $q4Seen.Trim()) }
  } finally {
    $q4Tree.Dispose()
  }
  Record-Sample 'after_q4'

  # Q5: Negative contract rejections
  $q5Dir = Join-Path $qualDir 'q5'
  [System.IO.Directory]::CreateDirectory($q5Dir) | Out-Null
  $q5Out = Join-Path $q5Dir 'stdout.txt'
  $q5Err = Join-Path $q5Dir 'stderr.txt'
  $q5Env = New-CaseEnv $q5Dir
  $q5Checks = [ordered]@{}

  $badHashRejected = $false
  try { $t = $ownedTreeType::CreateSuspended($nodePath, [string[]]@('-v'), $q5Dir, $q5Dir, $q5Out, $q5Err, $q5Env, ('0' * 64), 5000, 5000); $t.Dispose() } catch { $badHashRejected = $true }
  $q5Checks.badImageHashRejected = $badHashRejected

  $badImageRejected = $false
  try { $t = $ownedTreeType::CreateSuspended($powerExe, [string[]]@(), $q5Dir, $q5Dir, $q5Out, $q5Err, $q5Env, $expectedPowerSha, 5000, 5000); $t.Dispose() } catch { $badImageRejected = $true }
  $q5Checks.nonNodeImageRejected = $badImageRejected

  $badEnvRejected = $false
  $envBad = [string[]]@('SystemRoot=C:\Windows', 'WINDIR=C:\Windows', ('TEMP=' + $q5Dir), 'EVIL_VAR=1')
  try { $t = $ownedTreeType::CreateSuspended($nodePath, [string[]]@('-v'), $q5Dir, $q5Dir, $q5Out, $q5Err, $envBad, $expectedNodeSha, 5000, 5000); $t.Dispose() } catch { $badEnvRejected = $true }
  $q5Checks.forbiddenEnvRejected = $badEnvRejected

  $outsideTempRejected = $false
  $envOut = [string[]]@('SystemRoot=C:\Windows', 'WINDIR=C:\Windows', 'TEMP=C:\Windows\Temp', ('TMP=' + $q5Dir))
  try { $t = $ownedTreeType::CreateSuspended($nodePath, [string[]]@('-v'), $q5Dir, $q5Dir, $q5Out, $q5Err, $envOut, $expectedNodeSha, 5000, 5000); $t.Dispose() } catch { $outsideTempRejected = $true }
  $q5Checks.outsideTempRejected = $outsideTempRejected

  $q5Pass = $badHashRejected -and $badImageRejected -and $badEnvRejected -and $outsideTempRejected
  $caseResults.Add([ordered]@{ case = 'Q5'; pass = $q5Pass; checks = $q5Checks })
  if (-not $q5Pass) { throw 'Q5_ASSERTION_FAILED' }
  Record-Sample 'after_q5'
} catch {
  $overallFailure = $_.Exception.Message
} finally {
  $swTotal.Stop()
  $tempCleaned = $false
  try {
    if (Test-Path -LiteralPath $qualDir) {
      Remove-Item -LiteralPath $qualDir -Recurse -Force -ErrorAction Stop
    }
    $tempCleaned = -not (Test-Path -LiteralPath $qualDir)
  } catch {
    $tempCleaned = $false
    if ($null -eq $overallFailure) { $overallFailure = ('TEMP_CLEANUP_FAILED:' + $_.Exception.Message) }
  }

  $lines = @()
  foreach ($s in $monitorSamples) { $lines += ($s | ConvertTo-Json -Compress) }
  [System.IO.File]::WriteAllText($monitorPath, (($lines -join "`n") + "`n"), [System.Text.Encoding]::UTF8)

  $status = if ($null -eq $overallFailure -and $tempCleaned -and $caseResults.Count -eq 5) { 'PASS' } else { 'FAIL' }
  $resultObj = [ordered]@{
    format = 'RL_SV_V6_NATIVE_QUAL_RESULT_1'
    status = $status
    failureReason = $overallFailure
    packetSha256 = $packetSha
    candidateDllSha256 = $expectedDllSha
    nodeSha256 = $expectedNodeSha
    attemptConsumed = $true
    automaticRetry = $false
    nativeLoaded = $nativeLoaded
    nativeQualified = ($status -eq 'PASS')
    v5Overwritten = $false
    copiedToNativeDir = $false
    startedAt = $startedAt
    finishedAt = [DateTime]::UtcNow.ToString('o')
    host = [ordered]@{
      prelaunchAvailableMiB = [math]::Round($preRamMiB, 3)
      minDuringAvailableMiB = [math]::Round($minDuringObservedMiB, 3)
      logicalCpus = $logicalCpus
      acStatus = $acStatus
      maxArtifactBytes = $maxArtifactObserved
      monitorSampleCount = $monitorSamples.Count
    }
    timing = [ordered]@{
      totalDurationMs = [math]::Round($swTotal.Elapsed.TotalMilliseconds, 3)
      totalWallBudgetMs = $wallBudgetMs
      cleanupBudgetMs = $cleanupBudgetMs
    }
    cleanup = [ordered]@{
      tempDirectoryRemoved = $tempCleaned
    }
    cases = $caseResults
  }
  [System.IO.File]::WriteAllText($resultPath, (($resultObj | ConvertTo-Json -Depth 8) + "`n"), [System.Text.Encoding]::UTF8)
  Write-Output ($resultObj | ConvertTo-Json -Depth 8)
  if ($status -ne 'PASS') { exit 1 }
}
