# INV-03 V8 exact inactive packet review — 2026-12-15

Verdict: **ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION**. Zero P1/P2 findings within the reviewed V8 corrections and registration scope. This is Codex's review of the corrected package, not a claim of independent third-party review or live qualification.

## Exact registration

- Packet: docs/audit/s9-m6-inv03-v8-20261215/m6-containment-protocol.proposed.json
- Packet SHA-256: 4e7c52712d486f9994a6f85a6a636c426429b331fd2b67c36f5c0f31ae06619a
- Inactive receipt SHA-256: 9eab5892fa94e43c1ded439dbbdac3ec40075ed19e6c3fd8d72f3da251de4487
- Frozen DLL SHA-256: 5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20
- Run: s9-m6-backend-containment-run1, exclusively under the V8 audit directory.
- Status remains INACTIVE_REVIEW_ONLY; executionAuthorized=false; attemptsAuthorized=0. No active receipt, consumption marker or V8 run directory exists.

## Reviewed corrections

All six validate requests now send raw scenarios while experiment creation/update retains its envelopes. The four adversarial fixtures pass transport validation and reach the intended policy checks: the 93,184-byte scenario exceeds the 90 KiB policy while remaining below the HTTP parser ceiling; tampering preserves profile references; 20,000 RPS is DTO-valid but exceeds the expanded-work allowance; and the invalid pool target reaches scenario validation. Specific error assertions reject generic 422 substitutions.

The isolated real throttler storage resets only at test boundaries and shutdown. The real guard preserves the six-request limit, seventh-request rejection, tracker and guard ordering. Comparison behavior remains aligned with the backend contract. Exactly three previously approved test files differ from V7; 469 prior source pins and all production implementation pins remain unchanged. Original test bytes are archived against their V7 hashes.

## Verification

- Fresh backend offline run: 44/44 tests in four suites passed.
- Fresh packet and fake-native lifecycle run: 34/34 tests passed (27 readiness tests including 21 mutations; seven lifecycle tests including six injected faults).
- All 472 source pins, six tool pins and four baseline protocols verified.
- All 53 inventoried historical V6/V7 files verified unchanged (seven V6, 46 V7).
- All 49 preparation evidence files verified by hash. Prior 11/11 containment source-fault evidence and typecheck evidence were retained and verified, not rerun during this review.
- Default Windows PowerShell 5.1 launcher returned review-only, exit 0. Missing active authorization was rejected. No -Execute invocation occurred.
- Frozen native source/binary and historical eight-case native qualification verified; no native rebuild, loading or requalification occurred.

Safety rules match V7: >=2048 MiB available RAM, >=4 CPUs, AC, per-job 256 MiB memory/32 PIDs, 45-second job wall limit, 900-second invocation, 120-second cleanup, zero automatic retries, isolated ports 5562/6396 and forbidden ports 3000/5001. Receipt and host eligibility checks precede attempt consumption. Failures after invocation-consumed.json is created consume the single authorized attempt. The registered bounded JavaScript compilation remains part of execution; native rebuilding is excluded.

## Limits and next step

Offline controller probes do not prove live authentication, database durability, HTTP integration or unexecuted Phase B/C results. Prior V7 evidence remains failed and consumed; V8 has not run and may expose additional defects. Live Phase A/B/C evidence is required before M4-G2/M6 closure. Stage 8 remains COMPLETE; Stage 9 remains INCOMPLETE. INV-03, INV-04 and INV-05 plus MAN-01 remain planned; this is not a guarantee against additional authorized remedial attempts.

Next: separate owner authorization to activate this exact V8 receipt and provide the standalone user-run command. The proposed statement is in the review audit directory; it grants no authority until approved. No implementation/test changes, physical execution, commit or push occurred in this review. Review claim released.
