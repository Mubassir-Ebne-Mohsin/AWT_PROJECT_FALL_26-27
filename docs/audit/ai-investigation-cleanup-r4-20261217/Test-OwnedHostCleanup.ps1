$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'OwnedHostCleanup.ps1')
$script:results=New-Object Collections.Generic.List[object]
function Check([string]$Name,[scriptblock]$Body){ & $Body; $script:results.Add(@{name=$Name;passed=$true}) }
function Expect-Failure([scriptblock]$Body,[string]$Message){try{& $Body | Out-Null}catch{if($_.Exception.Message -like ('*'+$Message+'*')){return};throw};throw ('EXPECTED_FAILURE:'+ $Message)}
$receipt=[pscustomobject]@{pid=222;parentPid=111;script='C:\fixture\host-r3.cjs';config='C:\fixture\config.json'}
$live=[pscustomobject]@{ProcessId=222;ParentProcessId=111;ExecutablePath='C:\node.exe';CommandLine='"C:\node.exe" "C:\fixture\host-r3.cjs" "C:\fixture\config.json"'}
$script:stops=0
$argsBase=@{Receipts=@($receipt);RunnerId=111;NodeExecutable='C:\node.exe';HostScript=$receipt.script;ConfigFile=$receipt.config;Stop={param($OwnedId) $script:stops++};Wait={param($OwnedId) $true}}
Check 'already-exited validated receipt needs no stop' { $r=Confirm-OwnedHostCleanup @argsBase -Lookup {param($OwnedId) $null};if($r.alreadyExited -ne 1 -or $script:stops -ne 0){throw 'BAD_EXITED_RESULT'} }
Check 'live host uses runner ID and joins exit' { $script:lookups=0;$r=Confirm-OwnedHostCleanup @argsBase -Lookup {param($OwnedId) $script:lookups++;if($script:lookups -eq 1){$live}};if($r.stopped -ne 1 -or $script:stops -ne 1){throw 'BAD_LIVE_RESULT'} }
Check 'wrong receipt script rejected before process lookup' { $wrong=$receipt.PSObject.Copy();$wrong.script='C:\fixture\host.cjs';$a=$argsBase.Clone();$a.Receipts=@($wrong);Expect-Failure {Confirm-OwnedHostCleanup @a -Lookup {throw 'UNEXPECTED_LOOKUP'}} 'HOST_PID_RECEIPT_MISMATCH' }
Check 'wrong receipt parent rejected' { $wrong=$receipt.PSObject.Copy();$wrong.parentPid=333;$a=$argsBase.Clone();$a.Receipts=@($wrong);Expect-Failure {Confirm-OwnedHostCleanup @a -Lookup {throw 'UNEXPECTED_LOOKUP'}} 'HOST_PID_RECEIPT_MISMATCH' }
Check 'wrong receipt config rejected' { $wrong=$receipt.PSObject.Copy();$wrong.config='C:\other.json';$a=$argsBase.Clone();$a.Receipts=@($wrong);Expect-Failure {Confirm-OwnedHostCleanup @a -Lookup {throw 'UNEXPECTED_LOOKUP'}} 'HOST_PID_RECEIPT_MISMATCH' }
foreach($field in @('ProcessId','ParentProcessId','ExecutablePath','CommandLine')) {
 Check ('live identity mismatch '+$field+' is never stopped') { $wrong=$live.PSObject.Copy();if($field -eq 'ProcessId' -or $field -eq 'ParentProcessId'){$wrong.$field=333}else{$wrong.$field='unowned'};$before=$script:stops;Expect-Failure {Confirm-OwnedHostCleanup @argsBase -Lookup {param($OwnedId) $wrong}} 'HOST_PROCESS_IDENTITY_MISMATCH';if($script:stops -ne $before){throw 'UNOWNED_STOP'} }
}
Check 'lookup failure remains unverified' { Expect-Failure {Confirm-OwnedHostCleanup @argsBase -Lookup {throw 'LOOKUP_FAILED'}} 'LOOKUP_FAILED' }
Check 'wait timeout fails explicitly' { $a=$argsBase.Clone();$a.Wait={param($OwnedId) $false};Expect-Failure {Confirm-OwnedHostCleanup @a -Lookup {param($OwnedId) $live}} 'OWNED_HOST_STOP_TIMEOUT' }
Check 'surviving owned process fails verification' { Expect-Failure {Confirm-OwnedHostCleanup @argsBase -Lookup {param($OwnedId) $live}} 'OWNED_HOST_STILL_PRESENT' }
Check 'invalid runner rejected' { $a=$argsBase.Clone();$a.RunnerId=0;Expect-Failure {Confirm-OwnedHostCleanup @a -Lookup {throw 'UNEXPECTED_LOOKUP'}} 'INVALID_RUNNER_ID' }
Check 'stale parent-reference mutation is caught by live regression' {
 $source=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'OwnedHostCleanup.ps1') -Raw
 $broken=$source.Replace('$observed.ParentProcessId -ne $RunnerId','$observed.ParentProcessId -ne $taskRunner.Id')
 if($broken -eq $source){throw 'MUTATION_NOT_APPLIED'}
 Expect-Failure { & { Invoke-Expression $broken;Confirm-OwnedHostCleanup @argsBase -Lookup {param($OwnedId) $live} } } 'taskRunner'
}
$report=@{scope='CLEANUP_ONLY_INJECTED_PROCESSES';passed=$script:results.Count;tests=$script:results;fullIntegrationRerun=$false}
$report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'cleanup-tests.json') -Encoding ASCII
$report | ConvertTo-Json -Depth 5
