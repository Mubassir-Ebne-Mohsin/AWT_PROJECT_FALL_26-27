param([string]$OutputDirectory,[ValidateSet('none','R1','R2','R3','R5')][string]$Fault='none')
$ErrorActionPreference='Stop'
if(-not $OutputDirectory){throw 'Fresh bounded evidence directory required'}
$resolved=[IO.Path]::GetFullPath($OutputDirectory);$allowed=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'regression-output'))+[IO.Path]::DirectorySeparatorChar
if(-not $resolved.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath $resolved)){throw 'Output path outside regression scope or reused'}
$null=New-Item -ItemType Directory -Path $resolved
$runDir=$resolved;$repository=$PSScriptRoot;$script:passed=0
function Check($condition,[string]$name){if(-not $condition){throw ('REGRESSION_FAILED:'+ $name)};$script:passed++}
function Must-Throw([scriptblock]$action,[string]$name){$threw=$false;try{& $action}catch{$threw=$true};Check $threw $name}
$tokens=$null;$errors=$null;$ast=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'Run-M6BackendAndContainment.ps1'),[ref]$tokens,[ref]$errors)
Check ($errors.Count -eq 0) 'launcher syntax'
foreach($name in @('Quote-Argument','Start-OwnedProcess','Start-FailureCleanup','Invoke-Docker','Inspect-Owned','Find-IntendedIds','Create-Owned','Remove-Owned','Save-Json')){
 $fn=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)[0];$text=$fn.Extent.Text
 if($Fault -eq 'R1' -and $name -eq 'Quote-Argument'){$text=$text.Replace('if($s.Length -eq 0){return '+"'"+'""'+"'"+'};','')}
 if($Fault -eq 'R2' -and $name -eq 'Start-FailureCleanup'){$text='function Start-FailureCleanup {return}'}
 if($Fault -eq 'R3' -and $name -eq 'Save-Json'){$text='function Save-Json([string]$name,$value){$value | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath (Join-Path $runDir $name) -Encoding UTF8}'}
 if($Fault -eq 'R5' -and $name -eq 'Create-Owned'){$text=$text.Replace('$script:intended[$name]=@{id=$null;createUncertain=$true;removed=$false}','')}
 Invoke-Expression $text
}
$expected=@('redis-server','--save','','--appendonly','no','two words','a"b','C:\dir\','C:\two words\','x\"y')
$node=(Get-Command node).Source;$probe=Join-Path $PSScriptRoot 'argv-json-probe.cjs'
$p=Start-OwnedProcess $node (@($probe)+$expected) $PSScriptRoot (Join-Path $runDir 'argv')
if(-not $p.WaitForExit(10000)){$p.Kill();throw 'Argv probe timeout'};$p.WaitForExit();Check ($p.ExitCode -eq 0) 'argv child exit'
$actual=Get-Content -LiteralPath (Join-Path $runDir 'argv.out.log') -Raw | ConvertFrom-Json
Check ($actual.Count -eq $expected.Count) 'empty argv retained'
for($i=0;$i -lt $expected.Count;$i++){Check ($actual[$i] -ceq $expected[$i]) ('argv '+$i)}
Save-Json 'db-stopped.json' @{stopped=$true};Save-Json 'db-restarted.json' @{ready=$true}
foreach($n in @('db-stopped.json','db-restarted.json')){$bytes=[IO.File]::ReadAllBytes((Join-Path $runDir $n));Check (-not ($bytes[0] -eq 239 -and $bytes[1] -eq 187 -and $bytes[2] -eq 191)) ('BOM-free '+$n)}
$p=Start-OwnedProcess $node @($probe,'--json',(Join-Path $runDir 'db-stopped.json'),(Join-Path $runDir 'db-restarted.json')) $PSScriptRoot (Join-Path $runDir 'json')
if(-not $p.WaitForExit(10000)){$p.Kill();throw 'JSON probe timeout'};$p.WaitForExit();Check ($p.ExitCode -eq 0) 'Node parses both exact PS5 handshake writes'
Must-Throw {Save-Json 'db-stopped.json' @{overwritten=$true}} 'exclusive JSON evidence'
$script:starts=0;$script:commandIndex=0;$script:cleanupMode=$false;$deadline=[DateTime]::UtcNow.AddSeconds(-5);$script:cleanupDeadline=$deadline;$docker='FAKE_ONLY'
function Start-OwnedProcess {param($File,$Arguments,$WorkingDirectory,$Prefix) $script:starts++;[IO.File]::WriteAllText($Prefix+'.out.log','fake-ok');$p=New-Object PSObject -Property @{ExitCode=0;count=0};$p | Add-Member ScriptMethod WaitForExit {if($args.Count -eq 0){return};$this.count++;return ($this.count -ge 2)};$p | Add-Member ScriptMethod Kill {throw 'Unexpected fake client kill'};return $p}
Start-FailureCleanup;$cutoff=$cleanupDeadline;Start-FailureCleanup
Check ($cleanupMode -and $cleanupDeadline -eq $cutoff -and $cleanupDeadline -gt [DateTime]::UtcNow -and $cleanupDeadline -le [DateTime]::UtcNow.AddSeconds(120)) 'bounded cleanup enabled once'
Check ((Invoke-Docker -DockerArgs @('inspect','fake')).Trim() -eq 'fake-ok') 'slow cleanup allowed after workload deadline'
$script:cleanupDeadline=[DateTime]::UtcNow.AddSeconds(-1);$before=$starts
Must-Throw {Invoke-Docker -DockerArgs @('inspect','fake')} 'expired cleanup deadline rejected'
Check ($starts -eq $before) 'no new client after cleanup deadline'
# Ownership/daemon failures are injected functions. No Docker command is reachable below.
$script:owned=@{};$script:intended=@{};$script:daemon=@{};$script:removedIds=@();$nonce='review-nonce';$script:mode='lost';$names=@('offline-lost','offline-absent','offline-mismatch','offline-inventory','offline-normal','offline-replaced')
function Invoke-Docker {param([string[]]$DockerArgs)
 if($DockerArgs[0] -eq 'create'){
  $name=$DockerArgs[2];$id=('a'*64);if($mode -ne 'absent'){$script:daemon[$name]=@{Id=$id;Name='/'+$name;Config=@{Labels=@{'sf.audit'=$(if($mode -eq 'mismatch'){'FOREIGN'}else{$nonce})}}}}
  if($mode -ne 'normal'){throw 'SIMULATED_REPLY_LOST_AFTER_CREATE'};return $id
 }
 if($DockerArgs[0] -eq 'container'){
  if($mode -eq 'inventory'){throw 'SIMULATED_DAEMON_UNAVAILABLE'}
  $name=$DockerArgs[5].Replace('name=^/','').TrimEnd('$');if($daemon.ContainsKey($name)){return $daemon[$name].Id};return ''
 }
 if($DockerArgs[0] -eq 'inspect'){return (@($daemon.Values | Where-Object {$_.Id -eq $DockerArgs[1]})[0] | ConvertTo-Json -Depth 8)}
 if($DockerArgs[0] -eq 'rm'){$script:removedIds+=,$DockerArgs[2];foreach($k in @($daemon.Keys)){if($daemon[$k].Id -eq $DockerArgs[2]){$daemon.Remove($k)}};return ''}
 throw 'Unexpected fake Docker operation'
}
Must-Throw {Create-Owned 'offline-lost' @('image')} 'lost create response'
Check ($intended.ContainsKey('offline-lost') -and $intended['offline-lost'].createUncertain) 'intent precedes create RPC'
Remove-Owned 'offline-lost'
Check ($intended['offline-lost'].removed -and $owned.Count -eq 0 -and $daemon.Count -eq 0 -and $removedIds.Count -eq 1) 'lost reply reconciled and exact-ID cleanup verified'
$mode='absent';Must-Throw {Create-Owned 'offline-absent' @('image')} 'absent create reply'
Must-Throw {Remove-Owned 'offline-absent'} 'ambiguous absence remains unresolved'
Check (-not $intended['offline-absent'].removed) 'unknown not silently zero'
$mode='mismatch';Must-Throw {Create-Owned 'offline-mismatch' @('image')} 'foreign label create reply';$before=$removedIds.Count
Must-Throw {Remove-Owned 'offline-mismatch'} 'foreign label never removed';Check ($removedIds.Count -eq $before) 'foreign deletion count unchanged'
$daemon.Clear();$mode='inventory';Must-Throw {Create-Owned 'offline-inventory' @('image')} 'inventory create reply';Must-Throw {Remove-Owned 'offline-inventory'} 'unknown daemon state rejected'
$daemon.Clear();$mode='normal';$id=Create-Owned 'offline-normal' @('image');Check ($owned['offline-normal'] -ceq $id) 'normal create bound';Remove-Owned 'offline-normal';Check $intended['offline-normal'].removed 'normal removal verified'
$id=Create-Owned 'offline-replaced' @('image');$daemon['offline-replaced'].Id='b'*64;$before=$removedIds.Count
Must-Throw {Remove-Owned 'offline-replaced'} 'immutable ID replacement rejected';Check ($removedIds.Count -eq $before) 'replacement never deleted'
Check ($ast.EndBlock.Statements.Where({$_.Extent.Text -match '(?s)^try\{.*finally\{\s*Start-FailureCleanup'}).Count -gt 0) 'actual finally enables cleanup'
[ordered]@{passed=$script:passed;fault=$Fault;powershellVersion=$PSVersionTable.PSVersion.ToString();liveServicesStarted=$false;realWorkloadsStarted=$false;onlyNativeChild='Node argv/JSON serializer probe';scope='OFFLINE_FUNCTION_REGRESSIONS'} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runDir 'result.json') -Encoding UTF8
Write-Output ('OFFLINE REGRESSIONS PASSED: '+$script:passed)
