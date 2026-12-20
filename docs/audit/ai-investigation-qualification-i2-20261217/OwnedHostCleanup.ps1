function Confirm-OwnedHostCleanup {
  param(
    [object[]]$Receipts,[int]$RunnerId,[string]$NodeExecutable,[string]$HostScript,[string]$ConfigFile,
    [scriptblock]$Lookup={param([int]$OwnedId) Get-CimInstance Win32_Process -Filter ('ProcessId='+$OwnedId) -ErrorAction Stop},
    [scriptblock]$Stop={param([int]$OwnedId) Stop-Process -Id $OwnedId -Force -ErrorAction Stop},
    [scriptblock]$Wait={param([int]$OwnedId) $remaining=Get-Process -Id $OwnedId -ErrorAction SilentlyContinue; if($remaining){return $remaining.WaitForExit(5000)}; return $true}
  )
  if($RunnerId -lt 1){throw 'INVALID_RUNNER_ID'}
  $summary=@{checked=0;stopped=0;alreadyExited=0}
  foreach($owned in $Receipts){
    if($owned.pid -lt 1 -or $owned.parentPid -ne $RunnerId -or $owned.config -ne $ConfigFile -or $owned.script -ne $HostScript){throw 'HOST_PID_RECEIPT_MISMATCH'}
    $summary.checked++
    $observed=& $Lookup ([int]$owned.pid)
    if(-not $observed){$summary.alreadyExited++;continue}
    $command=if($observed.CommandLine){$observed.CommandLine.Replace('/','\').ToLowerInvariant()}else{''}
    if($observed.ProcessId -ne $owned.pid -or $observed.ParentProcessId -ne $RunnerId -or $observed.ExecutablePath -ne $NodeExecutable -or -not $command.Contains($ConfigFile.Replace('/','\').ToLowerInvariant()) -or -not $command.Contains($HostScript.Replace('/','\').ToLowerInvariant())){throw 'HOST_PROCESS_IDENTITY_MISMATCH'}
    & $Stop ([int]$owned.pid)
    if(-not (& $Wait ([int]$owned.pid))){throw 'OWNED_HOST_STOP_TIMEOUT'}
    $after=& $Lookup ([int]$owned.pid)
    if($after -and $after.ParentProcessId -eq $RunnerId -and $after.ExecutablePath -eq $NodeExecutable -and $after.CommandLine -and $after.CommandLine.Replace('/','\').ToLowerInvariant().Contains($ConfigFile.Replace('/','\').ToLowerInvariant())){throw 'OWNED_HOST_STILL_PRESENT'}
    $summary.stopped++
  }
  return $summary
}
