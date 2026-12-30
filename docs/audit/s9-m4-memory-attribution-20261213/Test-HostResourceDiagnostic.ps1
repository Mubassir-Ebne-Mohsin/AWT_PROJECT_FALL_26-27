param([string]$SourcePath='',[Parameter(Mandatory=$true)][string]$TestOutputRoot)
$ErrorActionPreference='Stop'
if ([string]::IsNullOrWhiteSpace($SourcePath)) {$SourcePath=Join-Path $PSScriptRoot 'Run-HostResourceDiagnostic.ps1'}
. $SourcePath
function Get-CimInstance {throw 'LIVE_CIM_FORBIDDEN_IN_TESTS'}
function Get-Process {throw 'LIVE_PROCESS_SCAN_FORBIDDEN_IN_TESTS'}
$script:SfChecks=0
function Assert-SfTest {param([bool]$Condition,[string]$Name) if(-not $Condition){throw ('REGRESSION_ASSERTION: '+$Name)};$script:SfChecks++}
function Assert-SfThrows {param([scriptblock]$Action,[string]$Pattern,[string]$Name) $caught=$null;try{& $Action}catch{$caught=$_.Exception.Message};Assert-SfTest ($null -ne $caught -and $caught -match $Pattern) $Name}
function New-SfFakeRaw {
 return [pscustomobject]@{memory=[pscustomobject]@{AvailableBytes=1200MB;CommittedBytes=5GB;CommitLimit=10GB;PagesInputPersec=2;PagesOutputPersec=0;CacheBytes=10MB;PoolNonpagedBytes=20MB};cpu=[pscustomobject]@{PercentProcessorTime=80};self=[pscustomobject]@{WorkingSetBytes=80MB;PrivateBytes=70MB};topProcesses=@();errors=@()}
}
$default=& $SourcePath | ConvertFrom-Json
Assert-SfTest ($default.collectionStarted -eq $false -and $default.qualificationAttemptConsumed -eq $false) 'default invocation never samples host or consumes attempt'
$raw=New-SfFakeRaw
$valid=Convert-SfHostSample $raw 0 0 1 'INJECTED_TEST'
Assert-SfTest ($valid.availableMiB -eq 1200 -and $valid.memoryValid -and $valid.cpuValid) 'low headroom is captured without a qualification gate'
Assert-SfTest ($valid.observerWorkingSetMiB -eq 80 -and $valid.observerPrivateMiB -eq 70) 'observer overhead is separately recorded'
$raw.memory.AvailableBytes=$null
$missing=Convert-SfHostSample $raw 0 0 1 'INJECTED_TEST'
Assert-SfTest ($null -eq $missing.availableMiB -and -not $missing.memoryValid) 'missing memory is null and invalid, never a synthetic zero'
$missingSummary=Get-SfHostSummary @($missing) 'INJECTED_TEST' 1
Assert-SfTest ($missingSummary.status -eq 'PARTIAL_OR_UNAVAILABLE' -and $null -eq $missingSummary.minimumAvailableMiB) 'missing counters cannot produce a successful baseline'
$incomplete=Get-SfHostSummary @($valid) 'INJECTED_TEST' 6
Assert-SfTest ($incomplete.status -eq 'PARTIAL_OR_UNAVAILABLE') 'truncated observation cannot report a full baseline'
$raw=New-SfFakeRaw;$raw.memory.CommittedBytes=11GB
$badCommit=Convert-SfHostSample $raw 0 0 0 'INJECTED_TEST'
Assert-SfTest (-not $badCommit.memoryValid -and $null -eq $badCommit.commitHeadroomMiB) 'impossible commit headroom remains invalid'
foreach($value in @(-1,[double]::NaN,[double]::PositiveInfinity)) {Assert-SfTest ($null -eq (Get-SfFiniteNumber ([pscustomobject]@{x=$value}) 'x')) 'invalid metric is not trusted'}
$raw=New-SfFakeRaw;$raw.cpu.PercentProcessorTime=101
Assert-SfTest (-not (Convert-SfHostSample $raw 0 0 0 'INJECTED_TEST').cpuValid) 'CPU outside its range is not accepted'
Assert-SfThrows {Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -SnapshotProvider {New-SfFakeRaw} -ClockProvider {0} -DelayProvider {param($ms)}} 'INJECTED_PROVIDERS_REQUIRE_TEST_MODE' 'injected providers cannot be labelled REAL_HOST'
Assert-SfThrows {Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 3 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST} 'INTERVAL_MUST_DIVIDE' 'ambiguous duration and interval rejected before collection'
$fake=@{ms=0;calls=0}
$provider={param($top) $fake.calls++;New-SfFakeRaw}.GetNewClosure()
$clock={$fake.ms}.GetNewClosure()
$delay={param($ms) $fake.ms += $ms}.GetNewClosure()
$result=Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider $provider -ClockProvider $clock -DelayProvider $delay
Assert-SfTest ($result.status -eq 'BASELINE_CAPTURED' -and $result.samples -eq 6 -and $fake.calls -eq 6 -and $fake.ms -eq 10000) 'bounded full-duration injected collection completes'
Assert-SfTest ($result.captureMode -eq 'INJECTED_TEST' -and $result.minimumAvailableMiB -eq 1200) 'test provenance and sub-2GiB samples preserved'
Assert-SfTest (-not $result.runtimeQualified -and -not $result.acceptance -and -not $result.productionCalibrated -and -not $result.memoryGateChangeAuthorized -and $result.qualificationAttemptsConsumed -eq 0) 'diagnostic never authorizes qualification or a new gate'
$lines=@(Get-Content -LiteralPath (Join-Path $result.outputDirectory 'samples.ndjson'))
Assert-SfTest ($lines.Count -eq 6) 'incremental NDJSON retains every sample'
$parsed=@($lines | ForEach-Object {$_ | ConvertFrom-Json})
Assert-SfTest (@($parsed | Where-Object {$_.captureMode -ne 'INJECTED_TEST'}).Count -eq 0) 'all saved rows preserve injected provenance'
$manifest=Get-Content -LiteralPath (Join-Path $result.outputDirectory 'artifacts.json') -Raw | ConvertFrom-Json
foreach($item in $manifest.files){Assert-SfTest ((Get-SfFileSha256 (Join-Path $result.outputDirectory $item.name)) -eq $item.sha256) 'saved output hash verifies'}
$summaryPath=Join-Path $result.outputDirectory 'summary.json'
Assert-SfThrows {Write-SfNewJson $summaryPath $result} 'exist' 'existing evidence cannot be overwritten'
Assert-SfTest (@(Get-ChildItem -LiteralPath $result.outputDirectory -File).Count -eq 3) 'no receipt or qualification ledger is created'
$fake.ms=0;$fake.calls=0
$result2=Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider $provider -ClockProvider $clock -DelayProvider $delay
Assert-SfTest ($result.outputDirectory -ne $result2.outputDirectory -and (Test-Path -LiteralPath $summaryPath)) 'separate diagnostic outputs never replace prior evidence'
$fake.ms=0
$stalled=Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider $provider -ClockProvider $clock -DelayProvider {param($ms)}
Assert-SfTest ($stalled.status -eq 'PARTIAL_OR_UNAVAILABLE' -and $stalled.runtimeErrorCode -eq 'DIAGNOSTIC_WAIT_EXHAUSTED' -and $stalled.samples -eq 1) 'nonadvancing clock is bounded and retained as partial evidence'
Assert-SfTest (Test-Path -LiteralPath (Join-Path $stalled.outputDirectory 'artifacts.json')) 'runtime wait failure still saves summary and hashes'
$fake.ms=0
$large=New-SfFakeRaw;$large.topProcesses=@([pscustomobject]@{name=('x'*40000)})
$largeProvider={param($top) $large}.GetNewClosure()
$oversized=Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider $largeProvider -ClockProvider $clock -DelayProvider $delay
Assert-SfTest ($oversized.status -eq 'PARTIAL_OR_UNAVAILABLE' -and $oversized.runtimeErrorCode -eq 'DIAGNOSTIC_SAMPLE_BUDGET' -and $oversized.samples -eq 0) 'oversized observations stop before unlimited output'
$earlyState=@{ms=0.0;waits=0}
$earlyClock={$earlyState.ms}.GetNewClosure()
$earlyDelay={param($ms) $earlyState.waits++;$earlyState.ms += ($ms-0.25)}.GetNewClosure()
$earlyResult=Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider {param($top) New-SfFakeRaw} -ClockProvider $earlyClock -DelayProvider $earlyDelay
Assert-SfTest ($earlyResult.status -eq 'BASELINE_CAPTURED' -and $earlyResult.samples -eq 6 -and $earlyResult.earlyWakeups -gt 0) 'slightly early waits are re-armed and complete the baseline'
$earlyRows=@(Get-Content -LiteralPath (Join-Path $earlyResult.outputDirectory 'samples.ndjson') | ForEach-Object {$_ | ConvertFrom-Json})
Assert-SfTest (@($earlyRows | Where-Object {$_.actualStartMs -lt $_.scheduledMs}).Count -eq 0) 're-armed waits never backdate actual sample starts'
Assert-SfTest ($earlyResult.waitCalls -le 40) 'early recovery is bounded without a spin loop'
$slowState=@{ms=0}
$slowClock={$slowState.ms}.GetNewClosure()
$slowDelay={param($ms) $slowState.ms+=$ms}.GetNewClosure()
$slowProvider={param($top) $slowState.ms+=2250;New-SfFakeRaw}.GetNewClosure()
$slow=Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider $slowProvider -ClockProvider $slowClock -DelayProvider $slowDelay
Assert-SfTest ($slow.status -eq 'PARTIAL_OR_UNAVAILABLE' -and $slow.samples -lt 6 -and $null -eq $slow.runtimeErrorCode) 'slow queries preserve real time and report incomplete coverage'
$clockState=@{calls=0}
$invalidClock={$clockState.calls++;if($clockState.calls -ge 2){[double]::NaN}else{0}}.GetNewClosure()
$invalid=Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider {param($top) New-SfFakeRaw} -ClockProvider $invalidClock -DelayProvider {param($ms)}
Assert-SfTest ($invalid.status -eq 'PARTIAL_OR_UNAVAILABLE' -and $invalid.runtimeErrorCode -eq 'DIAGNOSTIC_CLOCK' -and $invalid.samples -eq 0) 'invalid clocks retain a partial report and never fake valid coverage'

$tracking=@{ms=0;topCalls=0}
$topClock={$tracking.ms}.GetNewClosure();$topDelay={param($ms) $tracking.ms+=$ms}.GetNewClosure()
$topProvider={param($top) if($top){$tracking.topCalls++};$r=New-SfFakeRaw;$r.topProcesses=@([pscustomobject]@{name='Example';pid=42;workingSetMiB=123;privateMiB=90});return $r}.GetNewClosure()
$tracked=Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider $topProvider -ClockProvider $topClock -DelayProvider $topDelay
Assert-SfTest ($tracking.topCalls -eq 6) 'top process list requested on every sample'
Assert-SfTest ($tracked.scope -eq 'HOST_MEMORY_ATTRIBUTION_ONLY' -and $tracked.largestObservedProcesses.Count -eq 1 -and $tracked.largestObservedProcesses[0].maximumObservedWorkingSetMiB -eq 123 -and $tracked.largestObservedProcesses[0].appearances -eq 6) 'summary reports sampled process maxima, not sums'
$small=[pscustomobject]@{topProcesses=@([pscustomobject]@{name='Example';pid=42;workingSetMiB=100;privateMiB=110})}
$big=[pscustomobject]@{topProcesses=@([pscustomobject]@{name='Example';pid=42;workingSetMiB=120;privateMiB=80})}
$ranking=@(Get-SfLargestObservedProcesses @($big,$small))
Assert-SfTest ($ranking[0].maximumObservedWorkingSetMiB -eq 120 -and $ranking[0].maximumObservedPrivateMiB -eq 110 -and $ranking[0].appearances -eq 2) 'independent per-process sampled high-water values remain separate'
$invalid=[pscustomobject]@{topProcesses=@([pscustomobject]@{name='Example';pid=42;workingSetMiB=$null;privateMiB=2})}
Assert-SfTest (@(Get-SfLargestObservedProcesses @($invalid)).Count -eq 0) 'missing process counters cannot invent a zero ranking'
Assert-SfTest (@($ranking[0].PSObject.Properties.Name | Where-Object {$_ -match 'command|path|user|secret'}).Count -eq 0) 'ranking contains no command line, path or account fields'
$sourceText=Get-Content -LiteralPath $SourcePath -Raw
Assert-SfTest (-not ($sourceText -match '(?i)\b(Stop-Process|Stop-Service|Set-Service|Set-CimInstance|Start-Process|Add-Type)\b')) 'capture has no workload spawn, compilation or destructive OS actions'
[pscustomobject]@{scope='INJECTED_TESTS_ONLY';checks=$script:SfChecks;passed=$true;liveHostSampled=$false;qualificationAttemptsConsumed=0;receiptActivated=$false;nativeWorkloadExecuted=$false} | ConvertTo-Json -Compress
