# Owner-authorized 8-case bounded native qualification of frozen calibration/region-lab/native/inv03-owned-host-tree-v5.dll
$ErrorActionPreference = 'Stop'
$repo = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
$qualDir = Join-Path $repo 'docs\audit\s9-m6-inv03-v5-native-qual-20261213'
$dllPath = Join-Path $repo 'calibration\region-lab\native\inv03-owned-host-tree-v5.dll'
$manifest = Get-Content -LiteralPath (Join-Path $qualDir 'build-manifest.json') -Raw | ConvertFrom-Json
$actualHash = (Get-FileHash -LiteralPath $dllPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualHash -cne $manifest.binarySha256) { throw 'Frozen DLL SHA-256 mismatch before qualification' }

$asm = [Reflection.Assembly]::LoadFile($dllPath)
$treeType = $asm.GetType('StressForge.Inv03.HostV5.OwnedTree', $true)
$nativeType = $asm.GetType('StressForge.Inv03.HostV5.NativeMethods', $true)
$node = (Get-Command node -ErrorAction Stop).Source
$psExe = 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'

$workDir = Join-Path $qualDir ('runs-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$null = New-Item -ItemType Directory -Force -Path $workDir

function Assert-Eq($actual, $expected, [string]$msg) {
  if ($actual -ne $expected) { throw "ASSERT_EQ FAILED ($msg): expected=$expected actual=$actual" }
}
function Assert-True($cond, [string]$msg) {
  if (-not $cond) { throw "ASSERT_TRUE FAILED ($msg)" }
}
function Wait-ProcessDead([int]$targetPid, [int]$timeoutMs = 5000) {
  $end = [DateTime]::UtcNow.AddMilliseconds($timeoutMs)
  while ([DateTime]::UtcNow -lt $end) {
    $p = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($null -eq $p) { return $true }
    Start-Sleep -Milliseconds 50
  }
  return ($null -eq (Get-Process -Id $targetPid -ErrorAction SilentlyContinue))
}

$cases = [ordered]@{}

# === CASE 1: x64 Win32 struct-size ABI verification ===
$acctType = $treeType.GetNestedType('Accounting', [Reflection.BindingFlags]'NonPublic')
$extLimType = $nativeType.GetNestedType('JOBOBJECT_EXTENDED_LIMIT_INFORMATION', [Reflection.BindingFlags]'Public')
$siExType = $nativeType.GetNestedType('STARTUPINFOEX', [Reflection.BindingFlags]'Public')
$saType = $nativeType.GetNestedType('SECURITY_ATTRIBUTES', [Reflection.BindingFlags]'Public')
$piType = $nativeType.GetNestedType('PROCESS_INFORMATION', [Reflection.BindingFlags]'Public')
$sizes = [ordered]@{
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION = [Runtime.InteropServices.Marshal]::SizeOf([Activator]::CreateInstance($extLimType))
  Accounting = [Runtime.InteropServices.Marshal]::SizeOf([Activator]::CreateInstance($acctType))
  STARTUPINFOEX = [Runtime.InteropServices.Marshal]::SizeOf([Activator]::CreateInstance($siExType))
  SECURITY_ATTRIBUTES = [Runtime.InteropServices.Marshal]::SizeOf([Activator]::CreateInstance($saType))
  PROCESS_INFORMATION = [Runtime.InteropServices.Marshal]::SizeOf([Activator]::CreateInstance($piType))
  intPtrSize = [IntPtr]::Size
}
Assert-Eq $sizes.intPtrSize 8 'x64 IntPtr.Size'
Assert-Eq $sizes.JOBOBJECT_EXTENDED_LIMIT_INFORMATION 144 'JOBOBJECT_EXTENDED_LIMIT_INFORMATION'
Assert-Eq $sizes.Accounting 48 'Accounting'
Assert-Eq $sizes.STARTUPINFOEX 112 'STARTUPINFOEX'
Assert-Eq $sizes.SECURITY_ATTRIBUTES 24 'SECURITY_ATTRIBUTES'
Assert-Eq $sizes.PROCESS_INFORMATION 24 'PROCESS_INFORMATION'
$cases['case1_x64_struct_abi'] = @{ passed = $true; sizes = $sizes }

# === CASE 2: Atomic suspended Job assignment before Resume ===
$c2Out = Join-Path $workDir 'c2.out.log'
$c2Err = Join-Path $workDir 'c2.err.log'
$t2 = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, "`"$node`" -e `"console.log('HELLO_V5')`"", $workDir, $c2Out, $c2Err, [DateTime]::UtcNow.AddSeconds(15).Ticks)
try {
  $preId = $t2.Id
  $preActive = $t2.ActiveProcesses
  $preRoot = $t2.RootExited
  $preHas = $t2.HasExited
  $preBytes = (Get-Item -LiteralPath $c2Out).Length
  Assert-True ($preId -gt 0) 'case2 pid > 0'
  Assert-Eq $preActive 1 'case2 ActiveProcesses == 1 while suspended'
  Assert-Eq $preRoot $false 'case2 RootExited == false while suspended'
  Assert-Eq $preHas $false 'case2 HasExited == false while suspended'
  Assert-Eq $preBytes 0 'case2 0 stdout bytes while suspended'
  $t2.Resume()
  Assert-True ($t2.WaitForExit(10000)) 'case2 WaitForExit'
  Assert-Eq $t2.RootExited $true 'case2 RootExited'
  Assert-Eq $t2.ActiveProcesses 0 'case2 ActiveProcesses == 0'
  Assert-Eq $t2.HasExited $true 'case2 HasExited'
  Assert-Eq $t2.ExitCode 0 'case2 ExitCode == 0'
  $t2.CloseVerified()
  $outText = (Get-Content -LiteralPath $c2Out -Raw).Trim()
  Assert-Eq $outText 'HELLO_V5' 'case2 stdout captured'
  $cases['case2_atomic_suspended_assignment'] = @{ passed = $true; pid = $preId; preActive = $preActive; preBytes = $preBytes; exitCode = 0; stdout = $outText }
} finally {
  try { $t2.Dispose() } catch {}
}

# === CASE 3: Failed / expired-before-Resume refusal + input validation ===
$c3Out = Join-Path $workDir 'c3.out.log'
$c3Err = Join-Path $workDir 'c3.err.log'
$t3 = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, "`"$node`" -e `"setInterval(()=>{},1000)`"", $workDir, $c3Out, $c3Err, [DateTime]::UtcNow.AddMilliseconds(120).Ticks)
try {
  Start-Sleep -Milliseconds 250
  $resumeRefused = $false
  try { $t3.Resume() } catch { $resumeRefused = ($_.Exception.InnerException -is [InvalidOperationException] -or $_.Exception -is [InvalidOperationException]) }
  Assert-True $resumeRefused 'case3 Resume refused after cutoff/watchdog'
  $t3.Kill()
  Assert-True ($t3.WaitForExit(5000)) 'case3 WaitForExit after kill'
  Assert-Eq $t3.ActiveProcesses 0 'case3 ActiveProcesses == 0'
  $t3.CloseVerified()
  $argRejects = 0
  foreach ($bad in @(
    { [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, 'x', $workDir, (Join-Path $workDir 'b1.o'), (Join-Path $workDir 'b1.e'), [DateTime]::UtcNow.AddMilliseconds(-5).Ticks) },
    { [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, 'x', $workDir, (Join-Path $workDir 'b2.o'), (Join-Path $workDir 'b2.e'), [DateTime]::UtcNow.AddSeconds(950).Ticks) },
    { [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, 'x', $workDir, 'relative.out', (Join-Path $workDir 'b3.e'), [DateTime]::UtcNow.AddSeconds(5).Ticks) },
    { [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, $null, $workDir, (Join-Path $workDir 'b4.o'), (Join-Path $workDir 'b4.e'), [DateTime]::UtcNow.AddSeconds(5).Ticks) }
  )) {
    try { & $bad } catch { if ($_.Exception.InnerException -is [ArgumentException] -or $_.Exception -is [ArgumentException]) { $argRejects++ } }
  }
  Assert-Eq $argRejects 4 'case3 4 invalid inputs threw ArgumentException'
  $cases['case3_failed_resume_and_validation'] = @{ passed = $true; resumeRefused = $resumeRefused; invalidArgRejections = $argRejects }
} finally {
  try { $t3.Dispose() } catch {}
}

# === CASE 4: Independent native watchdog expiry while caller is idle/not polling ===
$c4Out = Join-Path $workDir 'c4.out.log'
$c4Err = Join-Path $workDir 'c4.err.log'
$t4 = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, "`"$node`" -e `"setInterval(()=>{},1000)`"", $workDir, $c4Out, $c4Err, [DateTime]::UtcNow.AddMilliseconds(400).Ticks)
try {
  $t4.Resume()
  # Caller sleeps passively without polling WaitForExit or calling Kill
  Start-Sleep -Milliseconds 950
  Assert-Eq $t4.TimedOut $true 'case4 TimedOut == true'
  Assert-Eq $t4.RootExited $true 'case4 RootExited == true'
  Assert-Eq $t4.ActiveProcesses 0 'case4 ActiveProcesses == 0'
  Assert-Eq $t4.ExitCode 124 'case4 ExitCode == 124 (watchdog)'
  $t4.CloseVerified()
  $cases['case4_independent_watchdog_idle'] = @{ passed = $true; timedOut = $true; exitCode = 124 }
} finally {
  try { $t4.Dispose() } catch {}
}

# === CASE 5: Multi-level descendant tree (root + detached child + detached grandchild) where root exits early ===
$c5Script = Join-Path $workDir 'c5-tree.cjs'
[IO.File]::WriteAllText($c5Script, @'
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const pidFile = process.argv[2];
const child = spawn(process.execPath, ['-e', `
  const { spawn } = require('node:child_process');
  const fs = require('node:fs');
  const gc = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', detached: true, windowsHide: true });
  gc.unref();
  fs.writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ childPid: process.pid, grandchildPid: gc.pid }));
  setInterval(()=>{},1000);
`], { stdio: 'ignore', detached: true, windowsHide: true });
child.unref();
setTimeout(() => process.exit(0), 250);
'@, (New-Object System.Text.UTF8Encoding($false)))
$c5Pids = Join-Path $workDir 'c5-pids.json'
$c5Out = Join-Path $workDir 'c5.out.log'
$c5Err = Join-Path $workDir 'c5.err.log'
$t5 = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, "`"$node`" `"$c5Script`" `"$c5Pids`"", $workDir, $c5Out, $c5Err, [DateTime]::UtcNow.AddSeconds(20).Ticks)
try {
  $t5.Resume()
  $waitEnd = [DateTime]::UtcNow.AddSeconds(10)
  while ((-not (Test-Path -LiteralPath $c5Pids)) -or (-not $t5.RootExited)) {
    if ([DateTime]::UtcNow -gt $waitEnd) { throw 'case5 timeout waiting for root exit + grandchild pid file' }
    Start-Sleep -Milliseconds 50
  }
  $p5 = Get-Content -LiteralPath $c5Pids -Raw | ConvertFrom-Json
  $activeAfterRootExit = $t5.ActiveProcesses
  $hasExitedAfterRootExit = $t5.HasExited
  Assert-Eq $t5.RootExited $true 'case5 RootExited == true'
  Assert-True ($activeAfterRootExit -ge 2) "case5 ActiveProcesses >= 2 after root exit (got $activeAfterRootExit)"
  Assert-Eq $hasExitedAfterRootExit $false 'case5 HasExited == false while descendants live'
  $closeRefused = $false
  try { $t5.CloseVerified() } catch { $closeRefused = $true }
  Assert-True $closeRefused 'case5 CloseVerified refused while descendants live'
  $t5.Kill()
  Assert-True ($t5.WaitForExit(5000)) 'case5 WaitForExit after Kill'
  Assert-Eq $t5.ActiveProcesses 0 'case5 ActiveProcesses == 0 after Kill'
  Assert-Eq $t5.HasExited $true 'case5 HasExited == true after Kill'
  $t5.CloseVerified()
  Assert-True (Wait-ProcessDead $p5.childPid 3000) 'case5 childPid dead'
  Assert-True (Wait-ProcessDead $p5.grandchildPid 3000) 'case5 grandchildPid dead'
  $cases['case5_multilevel_descendants_early_root_exit'] = @{
    passed = $true; childPid = $p5.childPid; grandchildPid = $p5.grandchildPid;
    activeAfterRootExit = $activeAfterRootExit; closeRefusedWhileLive = $closeRefused;
    descendantsDeadAfterKill = $true
  }
} finally {
  try { $t5.Dispose() } catch {}
}

# === CASE 6: Breakaway refusal (CREATE_BREAKAWAY_FROM_JOB == 0x01000000 denied by Windows kernel) ===
$c6Script = Join-Path $workDir 'c6-breakaway.ps1'
[IO.File]::WriteAllText($c6Script, @"
`$asm = [Reflection.Assembly]::LoadFile('$dllPath')
`$nm = `$asm.GetType('StressForge.Inv03.HostV5.NativeMethods', `$true)
`$siExType = `$nm.GetNestedType('STARTUPINFOEX', [Reflection.BindingFlags]'Public')
`$piType = `$nm.GetNestedType('PROCESS_INFORMATION', [Reflection.BindingFlags]'Public')
`$si = [Activator]::CreateInstance(`$siExType)
`$siInner = `$siExType.GetField('StartupInfo').GetValue(`$si)
`$siInner.cb = [Runtime.InteropServices.Marshal]::SizeOf(`$siInner)
`$siExType.GetField('StartupInfo').SetValue(`$si, `$siInner)
`$pi = [Activator]::CreateInstance(`$piType)
`$m = `$nm.GetMethod('CreateProcessW', [Reflection.BindingFlags]'Public,Static')
`$cmd = [System.Text.StringBuilder]::new('"$node" -e "process.exit(0)"')
`$raw = New-Object 'object[]' 10
`$raw[0] = [string]'$node'
`$raw[1] = `$cmd
`$raw[2] = [IntPtr]::Zero
`$raw[3] = [IntPtr]::Zero
`$raw[4] = `$false
`$raw[5] = [uint32]0x01000000
`$raw[6] = [IntPtr]::Zero
`$raw[7] = [string]'$workDir'
`$raw[8] = `$si
`$raw[9] = `$pi
`$ok = `$m.Invoke(`$null, `$raw)
`$err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
Write-Output ("BREAKAWAY_OK=" + `$ok + ";WIN32=" + `$err)
"@, (New-Object System.Text.UTF8Encoding($false)))
$c6Out = Join-Path $workDir 'c6.out.log'
$c6Err = Join-Path $workDir 'c6.err.log'
$t6 = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($psExe, "`"$psExe`" -NoProfile -File `"$c6Script`"", $workDir, $c6Out, $c6Err, [DateTime]::UtcNow.AddSeconds(20).Ticks)
try {
  $t6.Resume()
  Assert-True ($t6.WaitForExit(15000)) 'case6 WaitForExit'
  Assert-Eq $t6.ExitCode 0 'case6 child exited 0'
  $t6.CloseVerified()
  $c6Text = (Get-Content -LiteralPath $c6Out -Raw).Trim()
  Assert-Eq $c6Text 'BREAKAWAY_OK=False;WIN32=5' "case6 breakaway must fail with ERROR_ACCESS_DENIED (5); got: $c6Text"
  $cases['case6_breakaway_refusal'] = @{ passed = $true; result = $c6Text; errorAccessDenied = $true }
} finally {
  try { $t6.Dispose() } catch {}
}

# === CASE 7: Non-inherited Job handle + exclusive CREATE_NEW stdio + NUL stdin ===
$c7Script = Join-Path $workDir 'c7-handle.ps1'
$c7JobFile = Join-Path $workDir 'c7-job-handle.txt'
[IO.File]::WriteAllText($c7Script, @"
`$jobVal = [long]((Get-Content -LiteralPath '$c7JobFile' -Raw).Trim())
`$asm = [Reflection.Assembly]::LoadFile('$dllPath')
`$nm = `$asm.GetType('StressForge.Inv03.HostV5.NativeMethods', `$true)
`$m = `$nm.GetMethod('QueryInformationJobObject', [Reflection.BindingFlags]'Public,Static')
`$buf = [Runtime.InteropServices.Marshal]::AllocHGlobal(64)
try {
  `$raw = New-Object 'object[]' 5
  `$raw[0] = [IntPtr]`$jobVal
  `$raw[1] = [int]3
  `$raw[2] = `$buf
  `$raw[3] = [uint32]64
  `$raw[4] = [uint32]0
  try {
    `$ok = `$m.Invoke(`$null, `$raw)
    `$err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
    Write-Output ("JOB_QUERY_OK=" + `$ok + ";WIN32=" + `$err)
  } catch {
    `$inner = if (`$_.Exception.InnerException) { `$_.Exception.InnerException } else { `$_.Exception }
    Write-Output ("JOB_QUERY_EXC=" + `$inner.GetType().Name)
  }
  [Console]::Error.WriteLine('STDERR_CAPTURED_V5')
} finally {
  [Runtime.InteropServices.Marshal]::FreeHGlobal(`$buf)
}
"@, (New-Object System.Text.UTF8Encoding($false)))
$c7Out = Join-Path $workDir 'c7.out.log'
$c7Err = Join-Path $workDir 'c7.err.log'
# First verify CREATE_NEW rejects pre-existing output file AND pre-existing stderr file (ERROR_FILE_EXISTS == 80)
$c7Exist = Join-Path $workDir 'c7-existing.out.log'
[IO.File]::WriteAllText($c7Exist, 'existing')
$createNewOutRejected = $false
try {
  $null = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, "`"$node`" -e `"process.exit(0)`"", $workDir, $c7Exist, (Join-Path $workDir 'c7-ex.err'), [DateTime]::UtcNow.AddSeconds(5).Ticks)
} catch {
  $inner = if ($_.Exception.InnerException) { $_.Exception.InnerException } else { $_.Exception }
  if ($inner -is [System.ComponentModel.Win32Exception]) { $createNewOutRejected = $true }
}
Assert-True $createNewOutRejected 'case7 CREATE_NEW rejects existing stdout file'

$c7ExistErr = Join-Path $workDir 'c7-existing.err.log'
[IO.File]::WriteAllText($c7ExistErr, 'existing-err')
$createNewRejected = $false
$createNewCode = 0
try {
  $null = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($node, "`"$node`" -e `"process.exit(0)`"", $workDir, (Join-Path $workDir 'c7-ex2.out'), $c7ExistErr, [DateTime]::UtcNow.AddSeconds(5).Ticks)
} catch {
  $inner = if ($_.Exception.InnerException) { $_.Exception.InnerException } else { $_.Exception }
  if ($inner -is [System.ComponentModel.Win32Exception]) {
    $createNewRejected = $true
    $createNewCode = $inner.NativeErrorCode
  }
}
Assert-True $createNewRejected 'case7 CREATE_NEW rejects existing stderr file'
Assert-Eq $createNewCode 80 'case7 ERROR_FILE_EXISTS == 80 on stderr'

# Check non-inherited job handle by probing t7's own parent-side Job handle from inside t7
$t7 = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($psExe, "`"$psExe`" -NoProfile -File `"$c7Script`"", $workDir, $c7Out, $c7Err, [DateTime]::UtcNow.AddSeconds(20).Ticks)
try {
  $jobField = $treeType.GetField('job', [Reflection.BindingFlags]'NonPublic,Instance')
  $parentJobPtr = [IntPtr]$jobField.GetValue($t7)
  $parentJobVal = $parentJobPtr.ToInt64()
  Assert-True ($parentJobVal -gt 0) 'case7 parent job handle must be positive'
  # Positive control: parent CAN query its own job handle
  $nmType = $asm.GetType('StressForge.Inv03.HostV5.NativeMethods', $true)
  $qMethod = $nmType.GetMethod('QueryInformationJobObject', [Reflection.BindingFlags]'Public,Static')
  $pBuf = [Runtime.InteropServices.Marshal]::AllocHGlobal(64)
  try {
    $pRaw = New-Object 'object[]' 5
    $pRaw[0] = $parentJobPtr; $pRaw[1] = [int]3; $pRaw[2] = $pBuf; $pRaw[3] = [uint32]64; $pRaw[4] = [uint32]0
    $parentCanQuery = [bool]$qMethod.Invoke($null, $pRaw)
    Assert-True $parentCanQuery 'case7 positive control: parent must query its own job handle'
  } finally {
    [Runtime.InteropServices.Marshal]::FreeHGlobal($pBuf)
  }
  [IO.File]::WriteAllText($c7JobFile, [string]$parentJobVal, (New-Object System.Text.UTF8Encoding($false)))
  $t7.Resume()
  Assert-True ($t7.WaitForExit(15000)) 'case7 WaitForExit'
  Assert-Eq $t7.ExitCode 0 'case7 exit 0'
  $t7.CloseVerified()
  $c7OutText = (Get-Content -LiteralPath $c7Out -Raw).Trim()
  $c7ErrText = (Get-Content -LiteralPath $c7Err -Raw).Trim()
  $childRejected = ($c7OutText -ceq 'JOB_QUERY_OK=False;WIN32=6') -or ($c7OutText -ceq 'JOB_QUERY_EXC=SEHException')
  Assert-True $childRejected "case7 parent job handle must NOT be inherited (expected False/WIN32=6 or StrictHandleCheck SEHException); got: $c7OutText"
  Assert-Eq $c7ErrText 'STDERR_CAPTURED_V5' 'case7 stderr captured'
  $cases['case7_non_inherited_job_and_exclusive_stdio'] = @{
    passed = $true; createNewErrorCode = $createNewCode;
    parentPositiveControlQuery = $true;
    childJobQuery = $c7OutText; stderrCaptured = $c7ErrText
  }
} finally {
  try { $t7.Dispose() } catch {}
}

# === CASE 8: Unexpected parent termination kills owned child via JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE ===
$c8PidFile = Join-Path $workDir 'c8-child.pid'
$c8MidScript = Join-Path $workDir 'c8-mid-parent.ps1'
$c8Out = Join-Path $workDir 'c8.out.log'
$c8Err = Join-Path $workDir 'c8.err.log'
[IO.File]::WriteAllText($c8MidScript, @"
`$null = [Reflection.Assembly]::LoadFile('$dllPath')
`$t = [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended('$node', '"$node" -e "setInterval(()=>{},1000)"', '$workDir', '$c8Out', '$c8Err', [DateTime]::UtcNow.AddSeconds(60).Ticks)
`$t.Resume()
[IO.File]::WriteAllText('$c8PidFile', [string]`$t.Id)
Start-Sleep -Seconds 60
"@, (New-Object System.Text.UTF8Encoding($false)))
$c8MidErr = Join-Path $workDir 'c8-mid.err.log'
$midProc = Start-Process -FilePath $psExe -ArgumentList ("-NoProfile -File `"$c8MidScript`"") -RedirectStandardError $c8MidErr -PassThru -WindowStyle Hidden
try {
  $waitEnd = [DateTime]::UtcNow.AddSeconds(15)
  while (-not (Test-Path -LiteralPath $c8PidFile)) {
    if ($midProc.HasExited) {
      $errTxt = if (Test-Path -LiteralPath $c8MidErr) { Get-Content -LiteralPath $c8MidErr -Raw } else { '' }
      throw "case8 mid parent exited prematurely (code=$($midProc.ExitCode)): $errTxt"
    }
    if ([DateTime]::UtcNow -gt $waitEnd) { throw 'case8 timeout waiting for child pid' }
    Start-Sleep -Milliseconds 50
  }
  $childPid = [int]((Get-Content -LiteralPath $c8PidFile -Raw).Trim())
  $aliveBeforeKill = ($null -ne (Get-Process -Id $childPid -ErrorAction SilentlyContinue))
  Assert-True $aliveBeforeKill 'case8 child must be alive before abrupt parent kill'
  # Abruptly kill mid parent WITHOUT calling Dispose/Kill
  Stop-Process -Id $midProc.Id -Force
  $midProc.WaitForExit(5000) | Out-Null
  $childDead = Wait-ProcessDead $childPid 5000
  Assert-True $childDead 'case8 child must die automatically via KILL_ON_JOB_CLOSE on abrupt parent exit'
  $cases['case8_unexpected_parent_death_kill_on_close'] = @{
    passed = $true; midParentPid = $midProc.Id; childPid = $childPid;
    aliveBeforeParentKill = $aliveBeforeKill; deadAfterParentKill = $childDead
  }
} finally {
  if (-not $midProc.HasExited) { Stop-Process -Id $midProc.Id -Force -ErrorAction SilentlyContinue }
}

$summary = [ordered]@{
  scope = 'INV03_V5_BOUNDED_NATIVE_QUALIFICATION'
  qualifiedUtc = (Get-Date).ToUniversalTime().ToString('o')
  binaryPath = 'calibration/region-lab/native/inv03-owned-host-tree-v5.dll'
  binarySha256 = $actualHash
  sourceSha256 = $manifest.sourceSha256
  compilerSha256 = $manifest.compilerSha256
  casesPassed = $cases.Count
  casesTotal = 8
  allPassed = ($cases.Count -eq 8)
  cases = $cases
}
$json = ($summary | ConvertTo-Json -Depth 10) + [Environment]::NewLine
[IO.File]::WriteAllText((Join-Path $qualDir 'native-qualification.json'), $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output $json
