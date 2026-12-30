# Manual run after exact approval and fresh receipt activation

Do not run with -Execute until the screen2 owner authorization is approved and its receipt activated.

1. Plug the laptop into AC.
2. Close Codex and other unused apps yourself. Keep one PowerShell window. No app/service is stopped by this launcher.
3. Run the following in Windows PowerShell5.1 or PowerShell7; no administrator session or global policy change is requested.

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\region-lab-stage9-m4-v10-powershell-20261212\Run-StandaloneBootstrap.ps1' -Execute
```

The wrapper verifies the fresh packet, samples advisory RAM/CPU three times with two-second gaps, and refuses measurement if RAM is below2048MiB or CPUs below4. Advisory refusal does not consume the measured ledger; check resources manually before another invocation. Once the measured CLI starts, a failing embedded gate consumes the single attempt. The exclusive launcher marker and measured run directory prevent reuse; do not delete them. No automatic retry.

After completion preserve the console output and the new runs/s9-m4-bootstrap-v10-20261212-screen2 directory; return for review. Do not rerun on failure. Physical success does not complete Stage9 automatically.

For read-only byte/resource checks, omit -Execute. This uses no native qualification helper, creates no receipt/ledger and does not grant execution authority.
