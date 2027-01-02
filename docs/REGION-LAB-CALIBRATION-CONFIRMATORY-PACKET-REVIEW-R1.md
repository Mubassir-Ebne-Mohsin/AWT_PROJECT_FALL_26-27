# Region Lab confirmatory runner P12 review

**Inactive and blocked** · BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING · 2026-12-27

Packet `rl-sv-confirmatory-r1-p12`

Packet SHA-256 `a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c`

Inactive receipt SHA-256 `b243cdf479b38ed8dd6e64612e6f41d4511424105d60c375937a1847468e090b`

Verification SHA-256 `6534b2d89a63f2e64091fdc3cc56d46894841fca78b0b0d8884c88c58f03f598`

## Changes and reproductions

1. A restart after a failed unlink and misleading absence probe recovered a 405-byte raw floor but missed 453 bytes of metadata when a directory listing omitted the reservation. P11 admitted disk usage plus one byte above the 64 MiB cap. P12 records validated reservation sizes from both discovery routes. The disk snapshot contributes each listed file once, and recovered entries contribute only the missing bytes. Test 47 checks exact admission, floor plus one and disk plus one using fresh stores with either file omitted, both omitted and both present. It failed against P11 (629 vs 1,070 bytes on its own fixture).

2. The archived matrix passed at 52 characters and stopped before cleanup at 121 characters (3,664 + 448 > 4,096). The fixture now tests seven roots at exactly 4,096 bytes and the original eight roots with an explicit 512-byte metadata allowance. Both require the unlink failure, retained floor and rejected over-cap reservation. P12 passed 71/71 at both path lengths. The 512-byte serialization limit still applies to absolute paths.

## Verification

- Sequential offline TAP passed 47/47 with no skips. The 71 fault cases agreed. All 97 targeted mutations failed behaviorally, including RM_93 through RM_97 in Test 47. The matrix comparison used the archived module in memory and disposable directories.
- Verified all 37 distinct pins, six inactive templates, the inactive receipt, 13 archives (358 files), 27 design checks and 45 invalid-design rejections. The read-only design verifier covered 599 protected files, the V6 binary hash and 21 V9 pins. There are 912 follow-up records. The third attempt and confirmatory runs directory are absent.
- The P11 packet and 48 archived files are preserved under [archive-p11](./audit/region-lab-calibration-confirmatory-exec-r1/archive-p11/manifest.json). The registered design, positive continuation grant, 64 MiB limit and all six storage scenarios match P11. Five scenarios fit. The 15/15 ms case remains rejected at 72,551,561 bytes.

## Scope and next review

Only source, synthetic tests, static planning and inactive packet verification were in scope. All authorizations are false or zero. The existing Stage 8/9 evidence was outside the write set. No study, attempt, model call, prediction, physical workload, native compilation or load occurred.

**Next** — Review the inactive packet independently. Option C storage approval, offline record sizing, live wiring and explicit execution approval remain open.

Review [verification.json](./audit/region-lab-calibration-confirmatory-exec-r1/verification.json) and [the pre-fix examples](./audit/region-lab-calibration-confirmatory-exec-r1/repro-p11-blockers.json). The packet cannot authorize execution.
