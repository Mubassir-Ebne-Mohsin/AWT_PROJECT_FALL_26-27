# Investigation launcher R2: bounded startup and output handling

Date: 2026-12-17. Status: correction and process regressions verified; fresh integration NOT executed. The Investigation feature remains incomplete and off by default.

## Observed defect

The original run investigation-i1-ccdd50d88bed480da2d0278f8e02508a passed its initial RAM checks and initialized an isolated PostgreSQL17 cluster. PostgreSQL became ready on127.0.0.1:55439, but the launcher never advanced to the API runner. Its process helper bounded the native parent's lifetime, then called parameterless WaitForExit and waited without a bound for CopyToAsync streams to reach EOF. A long-lived descendant could retain inherited output handles after its parent exited, keeping that drain blocked. Original source and evidence are preserved; this was a launcher failure, not a failed model or SQL/HTTP acceptance campaign.

## Exact cleanup performed

The ownership marker, postmaster PID3632, native executable and command line were checked against only the original marker-owned temporary directory. That PostgreSQL instance was stopped using pg_ctl fast stop with bounded direct-file output. Stop exited0 and its PID file disappeared. Releasing its inherited handles unblocked the old launcher, which then refused its post-start RAM gate, ran its own cleanup and removed the temporary cluster directory. The final original launcher receipt confirms host processes stopped, PostgreSQL stopped and temporary directory removed. No API host receipt or integration result exists for that run. A subsequent process check found no original PID3632 and no surviving regression daemons. Other PostgreSQL instances, services, ports3000/5001, owner data and Docker containers were not stopped or changed.

## Correction

The original launcher and its frozen manifest remain unchanged. The new launcher is docs/audit/ai-investigation-startup-r2-20261217/Run-InvestigationIntegration.ps1. It delegates child execution to process-supervisor-r2.cjs. Native children receive actual log-file descriptors instead of pipes. Completion follows the direct child's exit event; it never waits for descendant-held output handles to close. This is the correct lifecycle for pg_ctl, which intentionally leaves a database server running.

The supervisor keeps a monotonic direct-child deadline, a4MiB cap per direct-child output stream, a final fast-exit size check, and explicit succeeded/failed/spawn-failed/timed-out/output-limit receipts. A bounded termination fallback and an outer supervisor deadline replace all unbounded waits. PowerShell validates receipt identity and preserves nonzero native exit codes. Orchestrator and host cleanup still verifies their exact executable, parent identity and unique run arguments before stopping only owned processes. No broader process-tree kill or owner service shutdown was added. Descendant server logs are not represented as an OS-enforced total I/O quota.

Original2048MiB resource checks, database and simulation deadlines, worker bounds, the12 integration cases and numerical contracts are unchanged. The fresh launcher uses new unique run folders under the existing integration audit runs directory, so the original support/config ownership checks remain valid. Both the old and corrected source paths are pinned; do not use the old launch command again.

## Regression evidence

Actual Windows PowerShell5.1 regressions passed6/6:

1. The old helper exceeded its one-second budget after its direct child exited while a controlled descendant kept the output handles open. The outer regression watchdog detected the hang and stopped only its fixture processes.
2. R2 returned successfully while the same kind of descendant remained alive, proving completion does not require EOF from it.
3. A lingering direct child hit its deadline and was confirmed stopped.
4. A fast5MB output burst was rejected even when the child exited before the periodic poll; its hash/size proof is kept and only the generated large fixture file was removed.
5. Native exit code7 remained a failure with code7.
6. Child environment sanitization retained test defaults, AI off and no inherited private sentinel.

The first regression attempt exposed a driver-only Node lookup issue in the sanitized PATH. The drivers were corrected to receive the exact owned Node executable; both failed and passing evidence are retained. The final six cases passed after the last launcher changes. No application implementation, prior test, engine or provider source was changed. The R2 inventory verifies377 source/config pins and68 unchanged installed PostgreSQL executable/DLL pins. These checks do not qualify the complete SQL/HTTP suite, Redis persistence, model quality or a release.

## Fresh readiness and command

The corrected5.1 preflight verified its pins and stopped with568MiB available against the unchanged2048MiB requirement. No fresh cluster, API or integration test was started. After freeing adequate RAM, run the corrected path below. Keep PowerShell open until both results and cleanup finish:

~~~powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\ai-investigation-startup-r2-20261217\Run-InvestigationIntegration.ps1' -Execute
~~~

This document prepares a fresh run; it does not record a fresh execution or integration acceptance. Preserve its printed evidence directory for review. Source changes are uncommitted; no model request, credential activation, deployment, commit or push occurred.
