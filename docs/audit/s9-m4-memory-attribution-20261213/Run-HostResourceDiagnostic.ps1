param(
    [switch]$Collect,
    [ValidateRange(10,120)][int]$DurationSeconds = 30,
    [ValidateRange(1,10)][int]$IntervalSeconds = 5,
    [string]$OutputRoot = ''
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($OutputRoot)) {$OutputRoot = Join-Path $PSScriptRoot 'observations'}

function Get-SfFiniteNumber {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property -or $null -eq $property.Value -or $property.Value -is [bool]) { return $null }
    $number = 0.0
    if (-not [double]::TryParse([string]$property.Value, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$number)) { return $null }
    if ([double]::IsNaN($number) -or [double]::IsInfinity($number) -or $number -lt 0) { return $null }
    return $number
}
function Get-SfFileSha256 {
    param([string]$Path)
    $algorithm=[Security.Cryptography.SHA256]::Create()
    $inputStream=[IO.File]::OpenRead($Path)
    try {return [BitConverter]::ToString($algorithm.ComputeHash($inputStream)).Replace('-','').ToLowerInvariant()}
    finally {$inputStream.Dispose();$algorithm.Dispose()}
}
function Read-SfHostSnapshot {
    param([bool]$IncludeTopProcesses)
    $memory = $null; $cpu = $null; $self = $null; $top = @(); $errors = @()
    try { $memory = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Memory -Property AvailableBytes,CommittedBytes,CommitLimit,PagesInputPersec,PagesOutputPersec,CacheBytes,PoolNonpagedBytes -OperationTimeoutSec 5 -ErrorAction Stop } catch { $errors += 'MEMORY_QUERY_FAILED' }
    try { $cpu = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'" -Property PercentProcessorTime -OperationTimeoutSec 5 -ErrorAction Stop } catch { $errors += 'CPU_QUERY_FAILED' }
    try {
        $process = [Diagnostics.Process]::GetCurrentProcess()
        try { $process.Refresh(); $self = [pscustomobject]@{WorkingSetBytes=$process.WorkingSet64;PrivateBytes=$process.PrivateMemorySize64} } finally { $process.Dispose() }
    } catch { $errors += 'OBSERVER_MEMORY_QUERY_FAILED' }
    if ($IncludeTopProcesses) {
        $processes = @()
        try {
            $processes = @(Get-Process -ErrorAction Stop)
            $top = @($processes | Sort-Object WorkingSet64 -Descending | Select-Object -First 10 | ForEach-Object {
                [pscustomobject]@{name=$_.ProcessName;pid=$_.Id;workingSetMiB=[math]::Round($_.WorkingSet64 / 1MB,3);privateMiB=[math]::Round($_.PrivateMemorySize64 / 1MB,3)}
            })
        } catch { $errors += 'TOP_PROCESSES_QUERY_FAILED' }
        finally { foreach ($process in $processes) { $process.Dispose() } }
    }
    return [pscustomobject]@{memory=$memory;cpu=$cpu;self=$self;topProcesses=$top;errors=$errors}
}
function Convert-SfHostSample {
    param($Raw,[int]$Index,[double]$ElapsedMs,[double]$QueryDurationMs,[string]$CaptureMode)
    $available = Get-SfFiniteNumber $Raw.memory 'AvailableBytes'
    $committed = Get-SfFiniteNumber $Raw.memory 'CommittedBytes'
    $limit = Get-SfFiniteNumber $Raw.memory 'CommitLimit'
    $pagesIn = Get-SfFiniteNumber $Raw.memory 'PagesInputPersec'
    $pagesOut = Get-SfFiniteNumber $Raw.memory 'PagesOutputPersec'
    $cache = Get-SfFiniteNumber $Raw.memory 'CacheBytes'
    $nonpaged = Get-SfFiniteNumber $Raw.memory 'PoolNonpagedBytes'
    $percentCpu = Get-SfFiniteNumber $Raw.cpu 'PercentProcessorTime'
    $observerWs = Get-SfFiniteNumber $Raw.self 'WorkingSetBytes'
    $observerPrivate = Get-SfFiniteNumber $Raw.self 'PrivateBytes'
    $memoryValid = $null -ne $available -and $null -ne $committed -and $null -ne $limit -and $limit -gt 0 -and $committed -le $limit -and $null -ne $pagesIn -and $null -ne $pagesOut
    $cpuValid = $null -ne $percentCpu -and $percentCpu -le 100
    $selfValid = $null -ne $observerWs -and $null -ne $observerPrivate
    return [pscustomobject]@{
        index=$Index;elapsedMs=$ElapsedMs;queryDurationMs=$QueryDurationMs;captureMode=$CaptureMode
        memoryValid=[bool]$memoryValid;cpuValid=[bool]$cpuValid;observerMemoryValid=[bool]$selfValid
        availableMiB=$(if ($null -ne $available) {$available / 1MB} else {$null})
        committedMiB=$(if ($null -ne $committed) {$committed / 1MB} else {$null})
        commitLimitMiB=$(if ($null -ne $limit) {$limit / 1MB} else {$null})
        commitHeadroomMiB=$(if ($memoryValid) {($limit-$committed)/1MB} else {$null})
        pagesInputPerSecond=$pagesIn;pagesOutputPerSecond=$pagesOut
        cacheMiB=$(if ($null -ne $cache) {$cache/1MB} else {$null})
        nonpagedPoolMiB=$(if ($null -ne $nonpaged) {$nonpaged/1MB} else {$null})
        cpuPercent=$(if ($cpuValid) {$percentCpu} else {$null})
        observerWorkingSetMiB=$(if ($null -ne $observerWs) {$observerWs/1MB} else {$null})
        observerPrivateMiB=$(if ($null -ne $observerPrivate) {$observerPrivate/1MB} else {$null})
        topProcesses=@($Raw.topProcesses);errors=@($Raw.errors)
    }
}
function Get-SfLargestObservedProcesses {
    param([object[]]$Samples)
    $map=@{}
    foreach($sample in $Samples){foreach($process in $sample.topProcesses){
        $ws=Get-SfFiniteNumber $process 'workingSetMiB';$private=Get-SfFiniteNumber $process 'privateMiB';$id=Get-SfFiniteNumber $process 'pid'
        if($null -eq $ws -or $null -eq $private -or $null -eq $id -or $id -ne [math]::Floor($id) -or $id -gt [int]::MaxValue -or [string]::IsNullOrWhiteSpace([string]$process.name)){continue}
        $key=([string]$id)+':'+[string]$process.name
        if(-not $map.ContainsKey($key)){$map[$key]=[pscustomobject]@{name=[string]$process.name;pid=[int]$id;maximumObservedWorkingSetMiB=$ws;maximumObservedPrivateMiB=$private;appearances=0}}
        $row=$map[$key];$row.maximumObservedWorkingSetMiB=[math]::Max($row.maximumObservedWorkingSetMiB,$ws);$row.maximumObservedPrivateMiB=[math]::Max($row.maximumObservedPrivateMiB,$private);$row.appearances++
    }}
    return @($map.Values | Sort-Object maximumObservedWorkingSetMiB -Descending | Select-Object -First 10)
}
function Get-SfHostSummary {
    param([object[]]$Samples,[string]$CaptureMode,[int]$ExpectedMaximumSamples)
    $memory = @($Samples | Where-Object {$_.memoryValid})
    $cpu = @($Samples | Where-Object {$_.cpuValid})
    $observer = @($Samples | Where-Object {$_.observerMemoryValid})
    $complete = $Samples.Count -gt 0 -and $Samples.Count -eq $ExpectedMaximumSamples -and $memory.Count -eq $Samples.Count -and $cpu.Count -eq $Samples.Count -and $observer.Count -eq $Samples.Count -and @($Samples | Where-Object {$_.errors.Count -gt 0}).Count -eq 0
    return [pscustomobject]@{
        format='SF_HOST_MEMORY_ATTRIBUTION_V1';scope='HOST_MEMORY_ATTRIBUTION_ONLY';captureMode=$CaptureMode
        status=$(if ($complete) {'BASELINE_CAPTURED'} else {'PARTIAL_OR_UNAVAILABLE'})
        largestObservedProcesses=@(Get-SfLargestObservedProcesses $Samples);processRankingMeaning='Maximum sampled working set by observed PID/name; PID reuse possible, not ownership identity. Top10 snapshots are partial and must not be summed as unique RAM.'
        samples=$Samples.Count;maximumSamples=$ExpectedMaximumSamples;validMemorySamples=$memory.Count;validCpuSamples=$cpu.Count;validObserverSamples=$observer.Count
        minimumAvailableMiB=$(if ($memory.Count) {($memory | Measure-Object availableMiB -Minimum).Minimum} else {$null})
        maximumAvailableMiB=$(if ($memory.Count) {($memory | Measure-Object availableMiB -Maximum).Maximum} else {$null})
        minimumCommitHeadroomMiB=$(if ($memory.Count) {($memory | Measure-Object commitHeadroomMiB -Minimum).Minimum} else {$null})
        maximumPagesInputPerSecond=$(if ($memory.Count) {($memory | Measure-Object pagesInputPerSecond -Maximum).Maximum} else {$null})
        maximumPagesOutputPerSecond=$(if ($memory.Count) {($memory | Measure-Object pagesOutputPerSecond -Maximum).Maximum} else {$null})
        maximumCpuPercent=$(if ($cpu.Count) {($cpu | Measure-Object cpuPercent -Maximum).Maximum} else {$null})
        maximumObservedDiagnosticWorkingSetMiB=$(if ($observer.Count) {($observer | Measure-Object observerWorkingSetMiB -Maximum).Maximum} else {$null})
        maximumObservedDiagnosticPrivateMiB=$(if ($observer.Count) {($observer | Measure-Object observerPrivateMiB -Maximum).Maximum} else {$null})
        runtimeQualified=$false;acceptance=$false;productionCalibrated=$false;memoryGateChangeAuthorized=$false;qualificationAttemptsConsumed=0
        limitations=@('Host attribution only: no workload/process-tree peak measured.','Top10 sampled process lists omit other processes, kernel memory and between-sample changes; PID/name groups are not durable process identities.','Sampled values and CIM queries have observer effects; query time and observer memory are included.','CIM operation timeouts are requested; this script is not an OS-enforced wall-time sandbox.','Working sets include shared pages; top-process values must not be summed as unique physical memory.','Paging rates include more than pagefile swapping; no automatic pressure verdict or new RAM threshold is inferred.')
    }
}
function Write-SfNewJson {
    param([string]$Path,$Value)
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($Value | ConvertTo-Json -Depth 12) + [Environment]::NewLine)
    if ($bytes.Length -gt 1MB) { throw 'DIAGNOSTIC_JSON_BUDGET' }
    $stream = [IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try { $stream.Write($bytes,0,$bytes.Length);$stream.Flush($true) } finally {$stream.Dispose()}
}
function Wait-SfHostSample {
    param([double]$TargetMs,[double]$PreviousMs,[scriptblock]$ClockProvider,[scriptblock]$DelayProvider)
    $previous=$PreviousMs;$waitCalls=0;$earlyWakeups=0
    while ($true) {
        $observed=[double](& $ClockProvider)
        if ([double]::IsNaN($observed) -or [double]::IsInfinity($observed) -or $observed -lt $previous) {throw 'DIAGNOSTIC_CLOCK'}
        $previous=$observed
        if ($observed -ge $TargetMs) {return [pscustomobject]@{actualMs=$observed;waitCalls=$waitCalls;earlyWakeups=$earlyWakeups}}
        if ($waitCalls -ge 8) {throw 'DIAGNOSTIC_WAIT_EXHAUSTED'}
        if ($waitCalls -gt 0) {$earlyWakeups++}
        $delay=[int][math]::Max(1,[math]::Ceiling($TargetMs-$observed))
        & $DelayProvider $delay
        $waitCalls++
    }
}
function Invoke-SfHostDiagnostic {
    param([ValidateRange(10,120)][int]$DurationSeconds=30,[ValidateRange(1,10)][int]$IntervalSeconds=5,[string]$OutputRoot,
        [ValidateSet('REAL_HOST','INJECTED_TEST')][string]$CaptureMode='REAL_HOST',[scriptblock]$SnapshotProvider,[scriptblock]$ClockProvider,[scriptblock]$DelayProvider)
    if ($CaptureMode -eq 'REAL_HOST' -and ($null -ne $SnapshotProvider -or $null -ne $ClockProvider -or $null -ne $DelayProvider)) {throw 'INJECTED_PROVIDERS_REQUIRE_TEST_MODE'}
    if ($DurationSeconds % $IntervalSeconds -ne 0) {throw 'DIAGNOSTIC_INTERVAL_MUST_DIVIDE_DURATION'}
    $watch = [Diagnostics.Stopwatch]::StartNew()
    if ($null -eq $SnapshotProvider) {$SnapshotProvider={param($top) Read-SfHostSnapshot $top}}
    if ($null -eq $ClockProvider) {$ClockProvider={$watch.Elapsed.TotalMilliseconds}.GetNewClosure()}
    if ($null -eq $DelayProvider) {$DelayProvider={param($ms) Start-Sleep -Milliseconds $ms}}
    $root = [IO.Path]::GetFullPath($OutputRoot)
    $directory = Join-Path $root ('host-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '-' + [guid]::NewGuid().ToString('N'))
    if (Test-Path -LiteralPath $directory) {throw 'DIAGNOSTIC_OUTPUT_EXISTS'}
    $null = [IO.Directory]::CreateDirectory($directory)
    $maximum = [int][math]::Floor($DurationSeconds/$IntervalSeconds)+1
    $samples = [Collections.Generic.List[object]]::new()
    $stream = [IO.File]::Open((Join-Path $directory 'samples.ndjson'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    $writer = [IO.StreamWriter]::new($stream,[Text.UTF8Encoding]::new($false))
    $captureFailure=$null;$totalEarlyWakeups=0;$totalWaitCalls=0
    try {
        $last = -1.0
        for ($index=0;$index -lt $maximum;$index++) {
            $elapsed = [double](& $ClockProvider)
            if ([double]::IsNaN($elapsed) -or [double]::IsInfinity($elapsed) -or $elapsed -lt $last) {throw 'DIAGNOSTIC_CLOCK'}
            if ($elapsed -gt $DurationSeconds*1000) {break}
            $scheduledMs=$index*$IntervalSeconds*1000
            $wait=Wait-SfHostSample $scheduledMs $elapsed $ClockProvider $DelayProvider
            $start=$wait.actualMs
            $raw = & $SnapshotProvider ($true)
            $end = [double](& $ClockProvider)
            if ($end -lt $start -or $start -lt $last -or [double]::IsNaN($end) -or [double]::IsInfinity($end)) {throw 'DIAGNOSTIC_CLOCK'}
            $last=$end
            $sample = Convert-SfHostSample $raw $index $end ($end-$start) $CaptureMode
            $sample | Add-Member -NotePropertyName scheduledMs -NotePropertyValue $scheduledMs
            $sample | Add-Member -NotePropertyName actualStartMs -NotePropertyValue $start
            $sample | Add-Member -NotePropertyName waitCalls -NotePropertyValue $wait.waitCalls
            $sample | Add-Member -NotePropertyName earlyWakeups -NotePropertyValue $wait.earlyWakeups
            $totalEarlyWakeups+=$wait.earlyWakeups;$totalWaitCalls+=$wait.waitCalls
            $line = $sample | ConvertTo-Json -Depth 8 -Compress
            if ([Text.Encoding]::UTF8.GetByteCount($line) -gt 32768 -or $stream.Length + [Text.Encoding]::UTF8.GetByteCount($line) + 2 -gt 1MB) {throw 'DIAGNOSTIC_SAMPLE_BUDGET'}
            $writer.WriteLine($line);$writer.Flush();$stream.Flush($true);$samples.Add($sample)
            if ($CaptureMode -eq 'REAL_HOST') {
                $memoryText=if($null -eq $sample.availableMiB){'unavailable'}else{('{0:N0} MiB' -f $sample.availableMiB)}
                $cpuText=if($null -eq $sample.cpuPercent){'unavailable'}else{('{0:N0}%' -f $sample.cpuPercent)}
                Write-Host ('Sample {0}/{1}: available {2}; CPU {3}' -f ($index+1),$maximum,$memoryText,$cpuText)
            }
        }
    } catch {
        $message=$_.Exception.Message
        $captureFailure=if($message -match '^DIAGNOSTIC_[A-Z_]+$'){$message}else{'OBSERVER_RUNTIME_ERROR'}
    } finally {$writer.Dispose();$watch.Stop()}
    $summary = Get-SfHostSummary ($samples.ToArray()) $CaptureMode $maximum
    if ($null -ne $captureFailure) {$summary.status='PARTIAL_OR_UNAVAILABLE'}
    $summary | Add-Member -NotePropertyName runtimeErrorCode -NotePropertyValue $captureFailure
    $summary | Add-Member -NotePropertyName earlyWakeups -NotePropertyValue $totalEarlyWakeups
    $summary | Add-Member -NotePropertyName waitCalls -NotePropertyValue $totalWaitCalls
    $summary | Add-Member -NotePropertyName queryTimeoutRequestedSeconds -NotePropertyValue 5
    $summary | Add-Member -NotePropertyName outputDirectory -NotePropertyValue $directory
    $summary | Add-Member -NotePropertyName powershellVersion -NotePropertyValue $PSVersionTable.PSVersion.ToString()
    Write-SfNewJson (Join-Path $directory 'summary.json') $summary
    $manifest = @('samples.ndjson','summary.json') | ForEach-Object {[pscustomobject]@{name=$_;sha256=(Get-SfFileSha256 (Join-Path $directory $_))}}
    Write-SfNewJson (Join-Path $directory 'artifacts.json') ([pscustomobject]@{scope='HOST_MEMORY_ATTRIBUTION_ONLY';captureMode=$CaptureMode;files=@($manifest)})
    return $summary
}
if ($MyInvocation.InvocationName -eq '.') {return}
if (-not $Collect) {
    [pscustomobject]@{scope='HOST_MEMORY_ATTRIBUTION_ONLY';collectionStarted=$false;qualificationAttemptConsumed=$false;message='Use -Collect after closing Codex. Records30s at5s intervals with top10 processes each sample; no workload, RAM eligibility gate or qualification receipt.'} | ConvertTo-Json -Compress
    return
}
Invoke-SfHostDiagnostic -DurationSeconds $DurationSeconds -IntervalSeconds $IntervalSeconds -OutputRoot $OutputRoot | ConvertTo-Json -Depth 8
