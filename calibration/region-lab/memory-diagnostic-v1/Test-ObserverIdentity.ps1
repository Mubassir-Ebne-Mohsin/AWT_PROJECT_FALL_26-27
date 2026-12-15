param([Parameter(Mandatory=$true)][string]$SourcePath)
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null;$ast=[System.Management.Automation.Language.Parser]::ParseFile($SourcePath,[ref]$tokens,[ref]$errors)
if(@($errors).Count){throw 'REGRESSION_ASSERTION: observer syntax'}
foreach($name in @('Assert-MemoryBinding','Read-MemoryProcess','Open-MemoryRecord')){
 $definition=$ast.FindAll({param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name},$true) | Select-Object -First 1
 . ([scriptblock]::Create($definition.Extent.Text))
}
$script:checks=0
function Check {param([bool]$Condition,[string]$Name) if(-not $Condition){throw ('REGRESSION_ASSERTION: '+$Name)};$script:checks++}
$date=[datetime]::SpecifyKind([datetime]'2026-12-01T00:00:00',[DateTimeKind]::Utc)
$identity=[pscustomobject]@{pid=42;creationFileTime=[string]$date.ToFileTimeUtc()}
$fake=[pscustomobject]@{Id=42;StartTime=$date;Handle=[intptr]1;HasExited=$false;WorkingSet64=50MB;PrivateMemorySize64=40MB;PeakWorkingSet64=60MB;disposed=$false}
$fake | Add-Member -MemberType ScriptMethod -Name Refresh -Value {}
$fake | Add-Member -MemberType ScriptMethod -Name Dispose -Value {$this.disposed=$true}
Check (Assert-MemoryBinding $identity ([pscustomobject]@{pid=42;creationFileTime=$identity.creationFileTime})) 'exact PID and creation time match'
$failed=$false;try{$null=Assert-MemoryBinding $identity ([pscustomobject]@{pid=42;creationFileTime='999'})}catch{$failed=$true};Check $failed 'PID reuse is rejected'
$record=Open-MemoryRecord 'root' 'http-2000' $identity $fake
$row=Read-MemoryProcess $record
Check ($row.identityMatched -and $row.workingSetMiB -eq 50 -and $row.peakWorkingSetMiB -eq 60) 'held-process memory retains units and peak'
$fake.HasExited=$true;$row=Read-MemoryProcess $record
Check ($row.status -eq 'EXITED_UNSAMPLED' -and $null -eq $row.workingSetMiB -and $null -eq $row.peakWorkingSetMiB) 'exited memory remains unknown, not zero'
$text=Get-Content -LiteralPath $SourcePath -Raw
Check ($text.IndexOf('MEMORY_BOOTSTRAP_LIBRARY') -lt $text.IndexOf('. $memoryPacket.observerLibrary.path')) 'helper hash checked before import'
Check (-not ($text -match '\b(Stop-Process|Stop-Service|Set-Service|Set-CimInstance|Add-Type)\b')) 'no PID sweep, service mutation or compilation'
Check ($text.Contains('Assert-MemoryBinding $record.expected $current;$record.process.Kill()')) 'emergency kill requires held identity verification'
Check ($text.Contains('Where-Object {$_.role -eq ''shim''}') -and $text.Contains('Where-Object {$_.role -eq ''runner''}')) 'only shim and runner are emergency kill targets'
[pscustomobject]@{scope='INJECTED_OBSERVER_TESTS';checks=$script:checks;passed=$true;liveProcessMemoryRead=$false;workloadExecuted=$false} | ConvertTo-Json -Compress
