# Stage 9 M4 — bounded workload-memory diagnostic V1

Date: 2026-12-13 (Asia/Dhaka). Status: PREPARED_SOURCE_ONLY / INACTIVE_REVIEW_ONLY. M4 ACTIVE; Stage 9 INCOMPLETE.

## Outcome and purpose

Prepared an additive standalone Windows PowerShell 5.1 observer and engineering-only Node harness. It measures host headroom and known-process startup/working-set/private-memory/lifetime working-set peaks around two contained workload probes. It does not run the 14-cell qualification campaign, change the current 2048 MiB eligibility gate, fit the simulator or establish numerical acceptance.

The already verified idle baseline showed minimum available RAM 2276.265625 MiB: only 228.265625 MiB above the qualification gate. Its lack of workload demand measurements is why this diagnostic is needed. No further idle baseline rerun is requested.

## Exact proposed execution sequence

1. Verify packet, helper and every source/binary pin. Without -Execute, the launcher stops after this review-only check; no live counters or native processes are read/launched.
2. Only after separate owner authorization, activate this engineering receipt. The launcher writes an exclusive manual-invocation marker before its three prelaunch host samples. This spends the single invocation even if prelaunch or runner startup fails. Preserve those samples and the no-runner failure artifact; no automatic retry.
3. Start one pinned Node parent with a 96 MiB V8 heap setting, exact cleared-and-rebuilt environment and held PID/creation-time identity. The parent imports the real frozen V18 harness module graph without invoking its campaign.
4. Capture five seconds of parent baseline, a contained healthy root held for three seconds, five seconds of recovery, the unchanged 2000-request/100-RPS HTTP B workload, then five seconds of recovery. Healthy hold is an explicit engineering variant of the historical 500 ms root, not a qualifying control.
5. Request external host/process observations approximately once per second; sample the parent/free RAM locally at most once per 100 ms, with forced fresh launch checks. Preserve native raw transcripts, terminal journals, observer challenges/responses, local pressure rows, power evidence, phases and hash manifests.
6. Join owned native Jobs/shims/runner and output streams. Failures, missing process samples, incomplete HTTP work, invalid provenance and unconfirmed cleanup remain explicit. Retain GENERATOR_LAG failures even if the memory capture otherwise completes; this engineering run cannot satisfy that qualification gate.

## Declared limits and safety stops

| Limit | Proposed engineering behavior |
| --- | --- |
| Host available RAM | Stop below 1536 MiB; this is a proposed engineering safety boundary, not an approved qualification floor |
| Commit headroom | Stop below 1024 MiB; virtual commit is not physical RAM |
| CPU | At least 4 logical CPUs |
| Parent/observer working set | Sampled stop above 192 MiB each; not an OS-enforced RSS cap |
| Parent V8 heap | 96 MiB; does not cap total RSS |
| Native workload Job | Preserve frozen 256 MiB Job commit, 32-process cap, kill-on-close and no-breakaway policy |
| Time | Parent 90-second checked budget; external observer 100-second checked budget, in addition to unchanged native per-case setup/execution/cleanup bounds |
| Host-query/response | Request 5-second CIM operation timeout; reject observer response older than 5 seconds |
| Paging | Stop after two consecutive positive sampled page-output readings; conservative stop only, not a diagnosis of swapping or a leak |
| Evidence | At most 100 accepted external observations, 4 published native identities, 32 phase records; parent artifact writer budget 32 MiB, individual JSON 8 MiB; external fixed-count files separately bounded |

The PowerShell deadline is checked between queries, not an OS-enforced wall-time sandbox. The parent/observer RSS limits and available-memory observations are sampled; between-sample growth can occur. Existing native independent containment remains authoritative for workload descendants. No new native compilation is required.

## Provenance, ownership and result interpretation

Native shim/root PID plus exact creation FILETIME come from the pinned private typed lifecycle. The observer holds process handles and validates creation time; it does not infer ownership from a parent-PID scan. Emergency control is restricted to held, identity-verified shim/runner handles. No app/service changes or broad PID termination are present.

A private engineering WeakMap/brand and exact packet/receipt/profile bindings prevent using the existing qualification permit or spawner as this diagnostic's authority. Fresh random challenge nonces and request/read brackets bind each external observation. Injected tests stay INJECTED_TEST, never physical evidence.

Working sets include shared pages. Per-process peaks can occur at different times and must not be summed as unique physical memory. The frozen V8 helper exposes neither whole-Job memory peak nor every descendant identity. Therefore wholeJobPeakMiB and recommendedQualificationRamFloorMiB remain null, wholeJobPeakKnown remains false, and runtimeQualified/acceptance/productionCalibrated/memoryGateChangeAuthorized remain false. Missing/exited-process counters remain unknown, not zero.

A complete result requires both case closures/raw replays, actual workload completeness, at least 10 valid observations and finite observed peaks for each case's known shim/root. This is MEMORY_CAPTURED_WITH_LIMITATIONS, never a qualification pass. Sampling includes observer cost and unrelated host activity. Parent baseline/module load and the HTTP probe approximate selected harness startup/load; they do not prove peak demand across the full qualification campaign. Later evaluation must inspect the outer observer-summary/artifact hashes as well as the runner's saved-run replay; the two are separate evidence layers.

A lower-memory profile must be separately justified from those measurements, pressure/cleanup behavior and remaining unknowns, then reviewed/authorized. No automatic gate reduction follows from a green diagnostic.

## Exact inactive package

- Packet: docs/audit/s9-m4-memory1-20261213/memory-diagnostic.proposed.json
- SHA-256: 49b15e79276deff268d7baa7ce016cfa56510df70bece9c9e5544f284861208e
- Activation plan: docs/audit/s9-m4-memory1-20261213/activation-plan.proposed.json
- SHA-256: 10a0fff552f6c5c326d008accd3164d16559eab21239b411749709f4c9e1eb24
- Run ID: memory1-20261213-diagnostic1
- 357 pins / 28 runtime-closure files; all 336 V18 qualification pins and 5 baseline artifact hashes preserved.
- Active receipt, manual marker and run directory absent. Attempts consumed: zero. No physical run/build performed.

## Offline verification and initial failures

218/218 JavaScript tests passed: 46 new engineering checks plus 172 unchanged frozen boundary tests. Eight injected PowerShell checks passed. All 15 ESM files parsed. Review-only copied launcher passed under Windows PowerShell 5.1. Fifteen syntax-valid behavioral JS faults and three injected PowerShell faults were detected against passing baselines, covering authority, PID reuse, stale challenges, pressure latching, false completeness/cleanup/Job peaks, ownership publishing and memory units/nulls.

Initial 26/28 test baseline had two failures (numeric creation-FILETIME coercion and a coverage predicate expectation); corrected with regressions and retained in initial-checks.json. Source review also corrected excessive local-memory sampling during tight IPC polling, forced launch freshness, output-stream joining and disposed process exit-code access. A development authoring command failed on PowerShell-backtick/JavaScript quoting, followed by a misleading command-chain success; final files were subsequently created and verified with explicit exit checks. No physical test occurred during these failures. All earlier/frozen test files remain unchanged; new task-owned tests only.

Evidence: docs/audit/s9-m4-memory1-20261213/verification-final.json, source-inventory.json, tests-final.log, faults-final.log, observer-injected-tests.log, standalone-review-only.log, verify-offline.mjs.

## Next checkpoint and authorization boundary

Review this exact engineering package and its incomplete whole-Job coverage. Before any -Execute invocation, obtain separate explicit owner approval for this exact packet, activation plan, run ID and safety stops. A suitable statement is:

> I authorize activating the engineering-only workload-memory diagnostic V1 receipt for packet 49b15e79276deff268d7baa7ce016cfa56510df70bece9c9e5544f284861208e, activation plan 10a0fff552f6c5c326d008accd3164d16559eab21239b411749709f4c9e1eb24 and run memory1-20261213-diagnostic1, with the declared 1536 MiB engineering safety stop. Exactly one standalone two-probe invocation; no retry, rebuild or qualification-gate change. I understand the manual invocation marker consumes the attempt before prelaunch checks, and whole-Job peak remains unknown.

This statement is a proposal only; no owner approval has been recorded for it. After approval, activate only the reviewed receipt, then provide the owner with the exact standalone command. Do not run the workload from Codex while the laptop is constrained.

All source, evidence and shared-doc updates remain uncommitted. No subagents, live host collection, native loads/helper launches, OS changes, commit or push in this task. Claim released after handoff.
