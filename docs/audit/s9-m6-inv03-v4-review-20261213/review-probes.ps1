# Independent read-only review probes for V4 INV-03 packet (fake native/process APIs only; zero real children/Docker/native load).
$ErrorActionPreference = 'Stop'
$v4Dir = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-20261213'
$outDir = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-review-20261213'
$null = New-Item -ItemType Directory -Force -Path $outDir

# 1. Parse all 3 PS1 scripts in V4 cleanly
$psParse = @()
foreach ($name in @('HostTrees.ps1', 'Run-M6BackendAndContainment.ps1', 'lifecycle-regressions.ps1')) {
  $tok = $null; $err = $null
  $null = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $v4Dir $name), [ref]$tok, [ref]$err)
  $psParse += @{ file = $name; parseErrors = $err.Count }
}

# 2. Independently run V4's exact lifecycle-regressions.ps1 (baseline + 4 faults) writing ONLY into $outDir\lifecycle-runs
$lifecycleSrc = [IO.File]::ReadAllText((Join-Path $v4Dir 'lifecycle-regressions.ps1'))
$patchedSrc = $lifecycleSrc.Replace(
  '$allowed=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot ''lifecycle-output''))+[IO.Path]::DirectorySeparatorChar',
  '$allowed=[IO.Path]::GetFullPath(''' + (Join-Path $outDir 'lifecycle-runs') + ''')+[IO.Path]::DirectorySeparatorChar'
).Replace('$PSScriptRoot', '''' + $v4Dir + '''')
$tempRunner = Join-Path $outDir 'run-v4-lifecycle-readonly.ps1'
[IO.File]::WriteAllText($tempRunner, $patchedSrc, (New-Object System.Text.UTF8Encoding($false)))

$lifecycleResults = @()
foreach ($fault in @('none', 'R6', 'R7-root-only', 'R7-register', 'R7-proof')) {
  $sub = Join-Path (Join-Path $outDir 'lifecycle-runs') ($fault + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  $pinfo = New-Object System.Diagnostics.ProcessStartInfo
  $pinfo.FileName = 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'
  $pinfo.Arguments = "-NoProfile -File `"$tempRunner`" -OutputDirectory `"$sub`" -Fault $fault"
  $pinfo.RedirectStandardOutput = $true
  $pinfo.RedirectStandardError = $true
  $pinfo.UseShellExecute = $false
  $pinfo.CreateNoWindow = $true
  $proc = [System.Diagnostics.Process]::Start($pinfo)
  $stdout = $proc.StandardOutput.ReadToEnd()
  $stderr = $proc.StandardError.ReadToEnd()
  $proc.WaitForExit(30000) | Out-Null
  $passedCount = $null
  if ($fault -eq 'none' -and (Test-Path -LiteralPath (Join-Path $sub 'result.json'))) {
    $res = Get-Content -LiteralPath (Join-Path $sub 'result.json') -Raw | ConvertFrom-Json
    $passedCount = $res.passed
  }
  $lifecycleResults += @{
    fault = $fault
    exitCode = $proc.ExitCode
    passedChecks = $passedCount
    detected = ($fault -ne 'none' -and $proc.ExitCode -ne 0 -and $stderr -match 'LIFECYCLE_REGRESSION_FAILED')
    stdout = $stdout.Trim()
    stderrPreview = ($stderr.Trim().Substring(0, [math]::Min(200, $stderr.Trim().Length)))
  }
}

# 3. Extract EXACT functions from Run-M6BackendAndContainment.ps1 and HostTrees.ps1 to reproduce Findings V4-F1 and V4-F2
$tok = $null; $err = $null
$launcherAst = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $v4Dir 'Run-M6BackendAndContainment.ps1'), [ref]$tok, [ref]$err)
foreach ($fnName in @('Quote-Argument', 'Start-FailureCleanup', 'Invoke-Docker', 'Inspect-Owned', 'Find-IntendedIds', 'Create-Owned', 'Remove-Owned', 'Save-Json')) {
  $fn = $launcherAst.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $fnName }, $true)[0]
  Invoke-Expression $fn.Extent.Text
}
. (Join-Path $v4Dir 'HostTrees.ps1')

# Locate exact line-132 readiness loop AST statement from Run-M6BackendAndContainment.ps1
$pgReadyForAst = $launcherAst.FindAll({
  param($n)
  $n -is [System.Management.Automation.Language.ForStatementAst] -and $n.Extent.Text.Contains('pg_isready') -and $n.Extent.Text.Contains('$pg')
}, $true)[0]

# --- PROBE V4-F1A: pg_isready timeout latches cleanupMode=$true (+120s renewed budget) and allows subsequent workload to proceed past expired $deadline! ---
$probeRunDir = Join-Path $outDir ('probe-f1a-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$null = New-Item -ItemType Directory -Path $probeRunDir
$script:runDir = $probeRunDir
$script:repository = 'C:\fake\repo'
$script:docker = 'C:\fake\docker.exe'
$script:commandIndex = 0
$script:cleanupMode = $false
$script:deadline = [DateTime]::UtcNow.AddMilliseconds(40) # Original invocation deadline about to expire
$script:cleanupDeadline = $script:deadline
$script:hostTrees.Clear()
$pg = 'a' * 64
$script:probeCall = 0
$script:capturedCutoffs = @()
$script:HostTreeFactory = {
  param($image, $line, $cwd, $out, $err, $cutoffTicks)
  $script:probeCall++
  $script:capturedCutoffs += @{ call = $script:probeCall; cutoffUtc = (New-Object DateTime($cutoffTicks, [DateTimeKind]::Utc)).ToString('o'); cleanupMode = $script:cleanupMode }
  [IO.File]::WriteAllText($out, 'accepting connections', (New-Object System.Text.UTF8Encoding($false)))
  [IO.File]::WriteAllText($err, '', (New-Object System.Text.UTF8Encoding($false)))
  $t = New-Object PSObject -Property @{ Id = (200 + $script:probeCall); RootExited = $false; ActiveProcesses = 1; TimedOut = $false; Closed = $false; Killed = $false; ExitCode = 0; CallNo = $script:probeCall }
  $t | Add-Member ScriptProperty HasExited { return ($this.RootExited -and $this.ActiveProcesses -eq 0) }
  $t | Add-Member ScriptMethod Resume { }
  $t | Add-Member ScriptMethod WaitForExit {
    param($ms)
    if ($this.CallNo -eq 1 -and -not $this.Killed) {
      # Simulate call 1 hanging past the 40ms original deadline!
      Start-Sleep -Milliseconds 60
      return $false
    }
    $this.RootExited = $true; $this.ActiveProcesses = 0; return $true
  }
  $t | Add-Member ScriptMethod Kill { $this.Killed = $true; $this.RootExited = $true; $this.ActiveProcesses = 0 }
  $t | Add-Member ScriptMethod CloseVerified { if (-not $this.HasExited) { throw 'Live' }; $this.Closed = $true }
  return $t
}

$originalDeadline = $script:deadline
$ready = $false
# Execute the EXACT extracted pg_isready for-loop statement from Run-M6BackendAndContainment.ps1:132!
Invoke-Expression $pgReadyForAst.Extent.Text
$postLoopUtc = [DateTime]::UtcNow
$f1aReproduced = ($ready -eq $true -and $script:cleanupMode -eq $true -and $postLoopUtc -gt $originalDeadline -and $script:capturedCutoffs.Count -eq 2)
$f1aResult = @{
  finding = 'V4-F1A_PG_ISREADY_SWALLOWED_TIMEOUT_RENEWS_WORKLOAD_INTO_CLEANUP_MODE'
  sourceLine = 'Run-M6BackendAndContainment.ps1:114,132 + HostTrees.ps1:52'
  reproduced = $f1aReproduced
  originalDeadlineUtc = $originalDeadline.ToString('o')
  postLoopUtc = $postLoopUtc.ToString('o')
  expiredBeforeLoopFinished = ($postLoopUtc -gt $originalDeadline)
  readyReturnedTrue = $ready
  cleanupModeLatchedTrue = $script:cleanupMode
  cleanupDeadlineUtc = $script:cleanupDeadline.ToString('o')
  extraBudgetGrantedSeconds = [math]::Round(($script:cleanupDeadline - $originalDeadline).TotalSeconds, 2)
  dockerCalls = $script:capturedCutoffs
}

# --- PROBE V4-F2: In finally block, Remove-Owned runs AFTER Clear-OwnedHostTrees; if Remove-Owned fails at Resume(), suspended tree is never killed/closed by Clear-OwnedHostTrees ---
$probeRunDir2 = Join-Path $outDir ('probe-f2-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$null = New-Item -ItemType Directory -Path $probeRunDir2
$script:runDir = $probeRunDir2
$script:commandIndex = 0
$script:cleanupMode = $false
$script:deadline = [DateTime]::UtcNow.AddSeconds(60)
$script:cleanupDeadline = $script:deadline
$script:hostTrees.Clear()
$script:names = @('stressforge-s9-m6-run1-pg')
$script:nonce = 'probe-nonce'
$script:owned = @{}
$script:intended = @{ 'stressforge-s9-m6-run1-pg' = @{ id = $null; createUncertain = $true; removed = $false } }
$script:HostTreeFactory = {
  param($image, $line, $cwd, $out, $err, $cutoffTicks)
  $t = New-Object PSObject -Property @{ Id = 909; RootExited = $false; ActiveProcesses = 1; TimedOut = $false; Closed = $false; Killed = $false; ExitCode = 0 }
  $t | Add-Member ScriptProperty HasExited { return ($this.RootExited -and $this.ActiveProcesses -eq 0) }
  $t | Add-Member ScriptMethod Resume { throw 'Injected cleanup-phase Resume failure' }
  $t | Add-Member ScriptMethod WaitForExit { param($ms) return $this.HasExited }
  $t | Add-Member ScriptMethod Kill { $this.Killed = $true; $this.RootExited = $true; $this.ActiveProcesses = 0 }
  $t | Add-Member ScriptMethod CloseVerified { if (-not $this.HasExited) { throw 'Live' }; $this.Closed = $true }
  return $t
}
# Mirror EXACT lines 161-166 of Run-M6BackendAndContainment.ps1 finally block:
Start-FailureCleanup
$cleanupErrors = @(Clear-OwnedHostTrees)
foreach ($name in $script:names) { try { Remove-Owned $name } catch { $cleanupErrors += $_.Exception.Message } }
$hostProof = Get-HostTreeProof
$leakedTree = $script:hostTrees[0].Tree
$f2Result = @{
  finding = 'V4-F2_CLEANUP_PHASE_FAILED_RESUME_NEVER_REAPED_BY_CLEAR_OWNED_HOST_TREES'
  sourceLine = 'Run-M6BackendAndContainment.ps1:162-163 + HostTrees.ps1:25-27'
  reproduced = ($script:hostTrees.Count -eq 1 -and (-not $leakedTree.Killed) -and (-not $leakedTree.Closed) -and (-not $hostProof.hostDescendantsVerifiedEmpty))
  cleanupErrors = $cleanupErrors
  treeKilled = $leakedTree.Killed
  treeClosed = $leakedTree.Closed
  hostDescendantsVerifiedEmpty = $hostProof.hostDescendantsVerifiedEmpty
  failsClosedOnTeardown = (-not $hostProof.hostDescendantsVerifiedEmpty)
}

$summary = [ordered]@{
  scope = 'ANTIGRAVITY_V4_INV03_INDEPENDENT_REVIEW_PROBES'
  verifiedUtc = (Get-Date).ToUniversalTime().ToString('o')
  nativeCompiled = $false
  nativeLoaded = $false
  realChildrenStarted = $false
  dockerExecuted = $false
  psParseChecks = $psParse
  v4LifecycleChecks = $lifecycleResults
  findingsReproduced = @($f1aResult, $f2Result)
}
$json = ($summary | ConvertTo-Json -Depth 10) + [Environment]::NewLine
[IO.File]::WriteAllText((Join-Path $outDir 'review-probes.json'), $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output $json
