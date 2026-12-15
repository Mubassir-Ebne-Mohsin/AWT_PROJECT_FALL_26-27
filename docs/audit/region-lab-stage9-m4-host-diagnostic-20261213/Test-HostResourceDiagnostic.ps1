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
Assert-SfThrows {Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider $provider -ClockProvider $clock -DelayProvider {param($ms)}} 'EARLY_OR_INVALID_CLOCK' 'early wait or nonadvancing clock cannot fake elapsed coverage'
$fake.ms=0
$large=New-SfFakeRaw;$large.topProcesses=@([pscustomobject]@{name=('x'*40000)})
$largeProvider={param($top) $large}.GetNewClosure()
Assert-SfThrows {Invoke-SfHostDiagnostic -DurationSeconds 10 -IntervalSeconds 2 -OutputRoot $TestOutputRoot -CaptureMode INJECTED_TEST -SnapshotProvider $largeProvider -ClockProvider $clock -DelayProvider $delay} 'DIAGNOSTIC_SAMPLE_BUDGET' 'oversized observations stop before unlimited output'
[pscustomobject]@{scope='INJECTED_TESTS_ONLY';checks=$script:SfChecks;passed=$true;liveHostSampled=$false;qualificationAttemptsConsumed=0;receiptActivated=$false;nativeWorkloadExecuted=$false} | ConvertTo-Json -Compress
