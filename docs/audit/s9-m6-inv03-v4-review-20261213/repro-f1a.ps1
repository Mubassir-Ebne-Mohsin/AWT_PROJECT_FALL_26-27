# Focused offline reproduction for V4-F1A (pg_isready timeout renewing workload budget via $cleanupMode=+120s)
# and V4-F1B (expired deadline sleeping 30s in pg_isready catch loop) using EXACT extracted V4 launcher functions.
$ErrorActionPreference = 'Stop'
$v4Dir = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-20261213'
$outDir = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-review-20261213'

$tok = $null; $err = $null
$launcherAst = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $v4Dir 'Run-M6BackendAndContainment.ps1'), [ref]$tok, [ref]$err)
foreach ($fnName in @('Quote-Argument', 'Start-FailureCleanup', 'Invoke-Docker')) {
  $fn = $launcherAst.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $fnName }, $true)[0]
  Invoke-Expression $fn.Extent.Text
}
. (Join-Path $v4Dir 'HostTrees.ps1')

$pgReadyForAst = $launcherAst.FindAll({
  param($n)
  $n -is [System.Management.Automation.Language.ForStatementAst] -and $n.Extent.Text.Contains('pg_isready') -and $n.Extent.Text.Contains('$pg')
}, $true)[0]

# --- Mode 1A: pg_isready call #1 hangs past original $deadline (200ms); Stop-OwnedProcess latches $cleanupMode=$true (+120s),
#              catch swallows the timeout exception, call #2 succeeds under $cleanupMode=$true AFTER original $deadline! ---
$probeDir = Join-Path $outDir ('repro-f1a-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$null = New-Item -ItemType Directory -Path $probeDir
$runDir = $probeDir
$repository = 'C:\fake\repo'
$docker = 'C:\fake\docker.exe'
$script:commandIndex = 0
$script:cleanupMode = $false
$deadline = [DateTime]::UtcNow.AddMilliseconds(250)
$script:cleanupDeadline = $deadline
$script:hostTrees.Clear()
$pg = 'a' * 64
$script:calls = @()
$script:callNo = 0
$script:HostTreeFactory = {
  param($image, $line, $cwd, $out, $err, $cutoffTicks)
  $script:callNo++
  $cutoffDt = New-Object DateTime($cutoffTicks, [DateTimeKind]::Utc)
  $script:calls += @{
    call = $script:callNo
    cleanupModeAtLaunch = $script:cleanupMode
    cutoffUtc = $cutoffDt.ToString('o')
    msPastOriginalDeadline = [math]::Round(($cutoffDt - $deadline).TotalMilliseconds, 1)
  }
  [IO.File]::WriteAllText($out, 'accepting connections', (New-Object System.Text.UTF8Encoding($false)))
  [IO.File]::WriteAllText($err, '', (New-Object System.Text.UTF8Encoding($false)))
  $t = New-Object PSObject -Property @{ Id = (300 + $script:callNo); RootExited = $false; ActiveProcesses = 1; TimedOut = $false; Closed = $false; Killed = $false; ExitCode = 0; CallNo = $script:callNo }
  $t | Add-Member ScriptProperty HasExited { return ($this.RootExited -and $this.ActiveProcesses -eq 0) }
  $t | Add-Member ScriptMethod Resume { }
  $t | Add-Member ScriptMethod WaitForExit {
    param($ms)
    if ($this.CallNo -eq 1 -and -not $this.Killed) {
      Start-Sleep -Milliseconds 300 # exceeds 250ms original $deadline
      return $false
    }
    $this.RootExited = $true; $this.ActiveProcesses = 0; return $true
  }
  $t | Add-Member ScriptMethod Kill { $this.Killed = $true; $this.RootExited = $true; $this.ActiveProcesses = 0 }
  $t | Add-Member ScriptMethod CloseVerified { if (-not $this.HasExited) { throw 'Live' }; $this.Closed = $true }
  return $t
}

$originalDeadline = $deadline
$ready = $false
# Run EXACT extracted line-132 for-loop!
Invoke-Expression $pgReadyForAst.Extent.Text
$afterLoop = [DateTime]::UtcNow

# Demonstrate subsequent workload phase (compiler launch!) ALSO accepts renewed +120s cleanup budget after original $deadline expired!
$compilerAfterExpiry = Start-OwnedProcess 'C:\fake\node.exe' @('compile-isolated-dist.mjs') $repository (Join-Path $probeDir 'compile-after-expiry') -PhaseMs 240000
$compilerRecord = Find-HostRecord $compilerAfterExpiry
$compilerCode = Join-OwnedProcess $compilerAfterExpiry

$out = [ordered]@{
  finding = 'V4-F1A_SWALLOWED_PG_ISREADY_TIMEOUT_RENEWS_WORKLOAD_INTO_CLEANUP_MODE'
  originalDeadlineUtc = $originalDeadline.ToString('o')
  afterReadyLoopUtc = $afterLoop.ToString('o')
  originalDeadlineAlreadyExpired = ($afterLoop -gt $originalDeadline)
  readyReturnedTrue = $ready
  cleanupModeLatchedTrue = $script:cleanupMode
  cleanupDeadlineUtc = $script:cleanupDeadline.ToString('o')
  extraBudgetGrantedSeconds = [math]::Round(($script:cleanupDeadline - $originalDeadline).TotalSeconds, 2)
  pgIsReadyCalls = $script:calls
  subsequentCompilerAllowedPastOriginalDeadline = ($compilerCode -eq 0 -and $compilerRecord.Cutoff -gt $originalDeadline)
  subsequentCompilerCutoffUtc = $compilerRecord.Cutoff.ToString('o')
  reproduced = ($ready -eq $true -and $script:cleanupMode -eq $true -and ($afterLoop -gt $originalDeadline) -and ($compilerCode -eq 0) -and ($compilerRecord.Cutoff -gt $originalDeadline))
}
$json = ($out | ConvertTo-Json -Depth 10) + [Environment]::NewLine
[IO.File]::WriteAllText((Join-Path $outDir 'repro-f1a.json'), $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output $json
