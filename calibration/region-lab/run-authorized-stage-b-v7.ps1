[CmdletBinding()]
param([switch]$VerifyOnly)
$ErrorActionPreference='Stop'
$runner=Join-Path $PSScriptRoot 'run-authorized-stage-b-v7.mjs'
if($VerifyOnly){
  & node --max-old-space-size=192 $runner --verify-only
  exit $LASTEXITCODE
}
$compiler='C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$signature=Get-AuthenticodeSignature -LiteralPath $compiler
Add-Type -AssemblyName System.Windows.Forms
$gate=[ordered]@{observedAtUtc=[DateTime]::UtcNow.ToString('o');acPower=[string][System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus;compilerSignature=[string]$signature.Status}
$gatePath=Join-Path ([IO.Path]::GetTempPath()) ('stressforge-v7-host-'+[Guid]::NewGuid().ToString('N')+'.json')
$gate | ConvertTo-Json | Set-Content -LiteralPath $gatePath -Encoding UTF8
& node --max-old-space-size=192 $runner --run $gatePath
$runCode=$LASTEXITCODE
Write-Host "V7 launcher exit: $runCode. Do not rerun a started build. Return saved evidence to Codex."
exit $runCode
