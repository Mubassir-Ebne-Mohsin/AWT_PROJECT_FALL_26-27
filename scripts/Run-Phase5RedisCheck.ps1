# Standalone Phase 5 Real-Redis Lua & ChatQuota Verification Runner
# Safety guarantees:
# - Unique per-run ID, container name, ownership label, and loopback ephemeral port (127.0.0.1::6379).
# - Checks native $LASTEXITCODE after every Docker and Node call; fails closed on any error.
# - Verifies container ID, ownership label, running state, and loopback port before connecting.
# - Seeds a per-run identity marker key inside the created container so the verifier refuses any other instance.
# - Removes ONLY the exact created container ID in finally after re-verifying ownership, and verifies removal.
# - Never flushes databases, never uses default ports (3000/5001/6379), and never uses fixed container names.
param(
  [string]$DockerExe = "docker",
  [string]$NodeExe = "node",
  [string]$VerifierScript = "",
  [int]$ReadinessAttempts = 20,
  [int]$ReadinessDelayMs = 250
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "nest-boilerplate\nest-boilerplate"
if ([string]::IsNullOrWhiteSpace($VerifierScript)) {
  $VerifierScript = Join-Path $BackendDir "scripts\verify-chat-redis-phase5.cjs"
}

$RunId = "p5-" + [System.Guid]::NewGuid().ToString("N").Substring(0, 16)
$ContainerName = "stressforge-p5-redis-$RunId"
$OwnerLabelKey = "stressforge.phase5.run_id"
$IdentityKey = "stressforge:phase5:identity:$RunId"
$IdentityToken = [System.Guid]::NewGuid().ToString("N")

$CreatedContainerId = $null
$PrimaryError = $null
$CleanupError = $null

$EnvVarNames = @(
  "PHASE5_REDIS_VERIFIED_CONTEXT",
  "PHASE5_REDIS_RUN_ID",
  "PHASE5_REDIS_CONTAINER_ID",
  "PHASE5_REDIS_HOST",
  "PHASE5_REDIS_PORT",
  "PHASE5_REDIS_IDENTITY_KEY",
  "PHASE5_REDIS_IDENTITY_TOKEN"
)
$SavedEnv = @{}
foreach ($name in $EnvVarNames) {
  $SavedEnv[$name] = [System.Environment]::GetEnvironmentVariable($name, "Process")
}

function Invoke-NativeCapture {
  param(
    [string]$Exe,
    [string[]]$Arguments
  )
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $output = & $Exe @Arguments 2>&1
    $code = $LASTEXITCODE
    $text = ($output | ForEach-Object { $_.ToString() }) -join "`n"
    return @{ ExitCode = $code; Output = $text.Trim() }
  } finally {
    $ErrorActionPreference = $prevPref
  }
}

function Invoke-NativeChecked {
  param(
    [string]$Exe,
    [string[]]$Arguments,
    [string]$StepName
  )
  $res = Invoke-NativeCapture -Exe $Exe -Arguments $Arguments
  if ($res.ExitCode -ne 0) {
    throw "$StepName failed (exit $($res.ExitCode)): $($res.Output)"
  }
  return $res.Output
}

try {
  if (-not (Test-Path -LiteralPath $VerifierScript)) {
    throw "Verifier script not found: $VerifierScript"
  }

  Write-Host "[$RunId] Checking Docker daemon availability..."
  $dockerVersion = Invoke-NativeChecked -Exe $DockerExe -Arguments @("info", "--format", "{{.ServerVersion}}") -StepName "Docker availability check"
  if ([string]::IsNullOrWhiteSpace($dockerVersion)) {
    throw "Docker daemon returned empty server version."
  }

  Write-Host "[$RunId] Launching disposable Redis container $ContainerName (loopback ephemeral port)..."
  $rawId = Invoke-NativeChecked -Exe $DockerExe -Arguments @(
    "run", "-d",
    "--name", $ContainerName,
    "--label", "stressforge.test=phase5-chat-quota",
    "--label", "${OwnerLabelKey}=${RunId}",
    "-p", "127.0.0.1::6379",
    "redis:7-alpine"
  ) -StepName "Docker container launch"

  $cid = ($rawId -split "`r?`n" | Select-Object -Last 1).Trim()
  if ($cid -notmatch '^[0-9a-fA-F]{12,64}$') {
    throw "Docker launch returned malformed container ID: '$cid'"
  }
  $CreatedContainerId = $cid

  Write-Host "[$RunId] Verifying container identity, ownership label, running state, and loopback port..."
  $inspectJson = Invoke-NativeChecked -Exe $DockerExe -Arguments @("inspect", $CreatedContainerId) -StepName "Docker inspect"
  $inspected = $inspectJson | ConvertFrom-Json
  if ($inspected -is [System.Array]) {
    if ($inspected.Count -ne 1) {
      throw "Docker inspect returned unexpected container count: $($inspected.Count)"
    }
    $inspected = $inspected[0]
  }

  if (-not $inspected.Id -or -not $inspected.Id.StartsWith($CreatedContainerId, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Container ID mismatch: expected prefix '$CreatedContainerId', got '$($inspected.Id)'"
  }
  $actualLabel = $inspected.Config.Labels.$OwnerLabelKey
  if ($actualLabel -ne $RunId) {
    throw "Container ownership label mismatch: expected '$RunId', got '$actualLabel'"
  }
  if ($inspected.State.Running -ne $true) {
    throw "Container is not running (State.Running=$($inspected.State.Running))."
  }

  $portBindings = $inspected.NetworkSettings.Ports."6379/tcp"
  if (-not $portBindings -or $portBindings.Count -lt 1) {
    throw "Container has no published 6379/tcp port mapping."
  }
  $binding = $portBindings[0]
  if ($binding.HostIp -ne "127.0.0.1") {
    throw "Refusing non-loopback Redis binding: '$($binding.HostIp)'"
  }
  $hostPort = 0
  if (-not [int]::TryParse([string]$binding.HostPort, [ref]$hostPort) -or $hostPort -lt 1024 -or $hostPort -gt 65535) {
    throw "Malformed or unsafe published port: '$($binding.HostPort)'"
  }
  if ($hostPort -in @(3000, 5001, 6379)) {
    throw "Refusing reserved port $hostPort."
  }

  Write-Host "[$RunId] Waiting for Redis readiness (bounded: $ReadinessAttempts attempts)..."
  $ready = $false
  for ($i = 1; $i -le $ReadinessAttempts; $i++) {
    $pingRes = Invoke-NativeCapture -Exe $DockerExe -Arguments @("exec", $CreatedContainerId, "redis-cli", "PING")
    if ($pingRes.ExitCode -eq 0 -and (($pingRes.Output -split "`r?`n" | ForEach-Object { $_.Trim() }) -contains "PONG")) {
      $ready = $true
      break
    }
    Start-Sleep -Milliseconds $ReadinessDelayMs
  }
  if (-not $ready) {
    throw "Disposable Redis container $CreatedContainerId failed readiness check after $ReadinessAttempts attempts."
  }

  Write-Host "[$RunId] Seeding per-run identity marker inside $CreatedContainerId..."
  $setOut = Invoke-NativeChecked -Exe $DockerExe -Arguments @(
    "exec", $CreatedContainerId, "redis-cli", "SET", $IdentityKey, $IdentityToken, "EX", "300"
  ) -StepName "Redis identity marker seed"
  if ($setOut -ne "OK") {
    throw "Unexpected response seeding identity marker: '$setOut'"
  }

  [System.Environment]::SetEnvironmentVariable("PHASE5_REDIS_VERIFIED_CONTEXT", "1", "Process")
  [System.Environment]::SetEnvironmentVariable("PHASE5_REDIS_RUN_ID", $RunId, "Process")
  [System.Environment]::SetEnvironmentVariable("PHASE5_REDIS_CONTAINER_ID", $CreatedContainerId, "Process")
  [System.Environment]::SetEnvironmentVariable("PHASE5_REDIS_HOST", "127.0.0.1", "Process")
  [System.Environment]::SetEnvironmentVariable("PHASE5_REDIS_PORT", "$hostPort", "Process")
  [System.Environment]::SetEnvironmentVariable("PHASE5_REDIS_IDENTITY_KEY", $IdentityKey, "Process")
  [System.Environment]::SetEnvironmentVariable("PHASE5_REDIS_IDENTITY_TOKEN", $IdentityToken, "Process")

  Write-Host "[$RunId] Running Phase 5 ChatQuota + Lua verifier against 127.0.0.1:$hostPort..."
  Push-Location $BackendDir
  try {
    $nodeRes = Invoke-NativeCapture -Exe $NodeExe -Arguments @($VerifierScript)
    if (-not [string]::IsNullOrWhiteSpace($nodeRes.Output)) {
      Write-Host $nodeRes.Output
    }
    if ($nodeRes.ExitCode -ne 0) {
      throw "Phase 5 Redis verifier failed with exit code $($nodeRes.ExitCode)."
    }
  } finally {
    Pop-Location
  }
} catch {
  $PrimaryError = $_
} finally {
  foreach ($name in $EnvVarNames) {
    [System.Environment]::SetEnvironmentVariable($name, $SavedEnv[$name], "Process")
  }

  if ($CreatedContainerId) {
    try {
      Write-Host "[$RunId] Verifying ownership before removing container $CreatedContainerId..."
      $inspectCleanRes = Invoke-NativeCapture -Exe $DockerExe -Arguments @("inspect", $CreatedContainerId)
      $cleanLabel = $null
      if ($inspectCleanRes.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($inspectCleanRes.Output)) {
        try {
          $cleanArr = $inspectCleanRes.Output | ConvertFrom-Json
          $cleanObj = if ($cleanArr -is [System.Array]) { $cleanArr[0] } else { $cleanArr }
          if ($cleanObj.Config -and $cleanObj.Config.Labels) {
            $cleanLabel = $cleanObj.Config.Labels.$OwnerLabelKey
          }
        } catch {
          $cleanLabel = $null
        }
      }
      if ($inspectCleanRes.ExitCode -ne 0 -or $cleanLabel -ne $RunId) {
        throw "Refusing container removal: ownership verification failed for $CreatedContainerId (exit=$($inspectCleanRes.ExitCode), label='$cleanLabel', expected='$RunId')."
      }

      $rmRes = Invoke-NativeCapture -Exe $DockerExe -Arguments @("rm", "-f", $CreatedContainerId)
      if ($rmRes.ExitCode -ne 0) {
        throw "Failed to remove container $CreatedContainerId (exit $($rmRes.ExitCode)): $($rmRes.Output)"
      }

      $verifyRes = Invoke-NativeCapture -Exe $DockerExe -Arguments @("inspect", $CreatedContainerId)
      if ($verifyRes.ExitCode -eq 0) {
        throw "Container $CreatedContainerId still exists after removal."
      }
      Write-Host "[$RunId] Verified disposable container $CreatedContainerId removed."
    } catch {
      $CleanupError = $_
    }
  }
}

if ($PrimaryError -and $CleanupError) {
  [Console]::Error.WriteLine("PRIMARY_FAILURE: $($PrimaryError.Exception.Message)")
  [Console]::Error.WriteLine("CLEANUP_FAILURE: $($CleanupError.Exception.Message)")
  exit 1
}
if ($PrimaryError) {
  [Console]::Error.WriteLine("PRIMARY_FAILURE: $($PrimaryError.Exception.Message)")
  exit 1
}
if ($CleanupError) {
  [Console]::Error.WriteLine("CLEANUP_FAILURE: $($CleanupError.Exception.Message)")
  exit 1
}

Write-Host "[$RunId] PHASE5_REDIS_RUNNER_PASS"
exit 0
