# M3 physical timing-screen packet — 2026-12-03

**REVIEW RESULT: CHANGES REQUIRED — NOT READY FOR EXECUTION APPROVAL. Not activated.** This packet proposes one M3 timing screen; it neither authorizes execution nor completes M3 or Stage 8. Final independent decision is saved separately in the audit directory.

## Exact identity

| Item | Value |
|---|---|
| Packet | calibration/region-lab/timing-r2-m3-measurement.proposed.json |
| Packet SHA256 | 93f1231f0d706c18e4e41b1ba4ef858e1e7d05d6258e8ba7bdd55b50f0d61a92 |
| Run ID | timing-r2-m3-20261203-screen1 |
| Complete source/binary/provenance inventory | 59 entries; 9d4aaf3dd4a73da61863a29487471d14d4d01ae19961dd1ede44bf435f683218 |
| Engineering manifest | 55b98148e9aeb6d68a7929ac896903534e71afbbf4753a613d89978c77a368fc |
| Inactive activation plan SHA256 | 986fe2a60c1ce1f9acd2d45eaba22420f12140f89a7ab7ab9f3b348860efc349 |
| Node | v24.14.1 / win32 / x64 |
| Node executable SHA256 | 58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f |
| OS release | 10.0.26300 |

Frozen Helper V2: 78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91. Frozen Broker V5: 4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83. Both are reused without compilation. Exact Node binary/version, platform/architecture and OS release must still match at activation and execution. Drift requires review; do not silently repin.

## Workload and acceptance boundary

Nine plans retain R2 seed 9209, exact arrival offsets and order: baseline40, monitoring80, messaging220, baseline80, monitoring220, messaging40, baseline220, monitoring40, messaging80. Each has 3 s warmup, 10 s observation and 2 s drain, with eight 2 s cooldowns: 151 s scheduled, excluding startup/cleanup. This is one repetition, not a repeat-until-pass loop.

Unchanged gates include >=2048 MiB free RAM at initial/preflight checks, >=4 logical CPUs, >=1536 MiB during observation, AC Online, <=5 ms p99 send lateness, <=50 ms maximum send lateness, <=10 ms begin handshake, 60 s cell watchdog, 300 s campaign watchdog and a shared <=5000 ms cleanup budget. Complete limits, source pins and plans are in the packet. No threshold relaxation or automatic retry is proposed.

The CLI performs an initial non-native RAM/CPU check. If it passes and all binding checks pass, the runner writes the **single global R2 consumption ledger BEFORE the embedded native preflight**. Therefore an invalid native preflight, low RAM discovered after ledger creation, source drift during collection, cleanup failure, cancellation or failed cell consumes the attempt. It stops on the first invalid cell and retains failures and not-executed cells. The initial RAM/CPU refusal before ledger creation consumes zero. **There is no standalone --preflight option for this M3 CLI.** Do not reuse earlier R1/R2 launchers or their zero-consumption-native-preflight assumptions.

The Stage B flag in the future receipt permits the frozen broker's native construction path; it does not authorize compilation. The proposed scope is zero builds, exactly one embedded preflight and at most nine measurement cells. All physical measurements remain unauthorized until the separate owner decision.

## Verification completed without native execution

The accepted engineering freeze was reverified. The packet CLI verified all 59 pins. Offline fixture checks established two positive binding/start-guard paths and sixteen rejection cases, including inactive/consumed receipts, wrong attempt count, wrong run/package/inventory/binaries, altered namespace/plans/limits/source closure, runtime drift and source drift. A disposable root held its own dummy ledger solely to exercise the guard; it was removed. No native factory was invoked. The live pending registration and proposal hashes remained unchanged; live M3 receipt, real R2 ledger and run directory remained absent.

The initial fixture failed because JSON reserialization changed the packet's byte hash. Exact-byte copying corrected the fixture without changing the packet or assertions; the failure is retained in initial-offline-fixture-failure.json.

Audit: docs/audit/region-lab-calibration-2026-11-28/m3-physical-packet-20261203/. It contains preparation, inactive activation plan, offline verification, reproducibility scripts, preserved fixture failure and the independent review decision. Main offline checks are distinct from independent reviewer checks.

## Activation and execution, only after approval

1. Verify exact packet, engineering freeze, independent review and draft activation hashes. Confirm no conflicting active claim, no existing real R2 ledger and no run directory. Do not delete or reset an existing ledger.
2. Only after explicit owner authorization, archive the exact pending registration and write the exact reviewed live receipt/registration from activation-plan.NOT-ACTIVE.json. The draft file itself is not an approval. Preserve consumed LP1/V8/V7 receipts. Activation does not create a consumption ledger.
3. Verify the current Node/OS/binary/source identities, then execute the single authorized command. Keep the laptop on AC and otherwise quiet. No app termination or system settings changes are authorized by this packet.

~~~powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
# Offline verification is permitted now:
node calibration/region-lab/timing-feasibility-r2-m3.mjs --verify-packet calibration/region-lab/timing-r2-m3-measurement.proposed.json
# Do not run until the exact receipt and registration are separately authorized:
node --max-old-space-size=192 calibration/region-lab/timing-feasibility-r2-m3.mjs --measure
# Afterward, verify retained evidence without rerunning collection:
node calibration/region-lab/timing-feasibility-r2-m3.mjs --verify-run calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-screen1
~~~

An inconclusive or failed screen must remain retained; no automatic retry, rebuild, alternate transport or fallback. Review the result and authoritative consumption state before proposing anything further. Passing the screen demonstrates timing feasibility on this host once, not simulator calibration or Stage 8 completion. The bounded 18-cell resource diagnostic is **not** covered by this authorization; it needs its own packet/review/approval. M4 remains waiting and latest full accuracy stays 29 passed, 9 failed, 4 inconclusive of 42.

## Superseded draft owner statement — DO NOT USE

This statement identifies the rejected proposal only; it is not a current approval request. A corrected source freeze and packet need new identities and re-review.

“I authorize activation of the reviewed M3 receipt/registration and exactly one physical timing screen for packet 93f1231f0d706c18e4e41b1ba4ef858e1e7d05d6258e8ba7bdd55b50f0d61a92, run timing-r2-m3-20261203-screen1, inventory 9d4aaf3dd4a73da61863a29487471d14d4d01ae19961dd1ede44bf435f683218, using the exact inactive activation plan 986fe2a60c1ce1f9acd2d45eaba22420f12140f89a7ab7ab9f3b348860efc349. Reuse frozen binaries; no rebuild, automatic retry, gate changes or 18-cell diagnostic. I understand the attempt is consumed before the embedded native preflight; native preflight failure consumes it.”

No native execution, physical host eligibility test, live receipt activation, real ledger creation, compilation, commit or push occurred during packet preparation. Source-only packet work is uncommitted.

## Independent review blocker

The exact bindings, all 59 pins and nine plans passed, but the reviewer found one P2: offline validation trusts aggregate cleanup success without reconciling detailed worker, sampler, containment and broker proof. In-memory physical-kind fixtures with missing/failed broker proof, an unexited echo worker or failed sampler cleanup were incorrectly operationally valid. This is a validator counterexample, not proof of full forged physical-run acceptance. No physical run occurred.

Next: additive/versioned correction preserving the accepted V1 source/manifest and this rejected packet, focused cleanup-proof regressions and mutation evidence, a refreshed engineering freeze and physical packet, then narrow independent re-review. Do not activate this packet. The earlier engineering acceptance remains historical, qualified by this newly discovered blocker. No execution approval is requested.
