# Stage 8 Revised Win32 Containment Addendum (V3) Handoff

**Date:** 2026-11-30  
**HEAD:** `f22701d` (all local/uncommitted; zero compilation, zero broker binary created/executed, zero harness rewrite, zero physical timing run, zero SQL, zero commit/push)  
**Revised exact proposal packet:** `calibration/region-lab/timing-feasibility-r1-win32-containment-v3.proposed.json`  
**New Proposal SHA-256:** `8eac28cce4f9d980f0ef9f68fa323a813c470b4642be56de9237c2897ae45be3`  
**Status:** `proposed-not-approved-not-executable` (`attemptsAuthorized: 0`, `physicalTimingCampaignAuthorized: false`)  
**Supersedes (both preserved byte-for-byte):**
- `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json` (`SHA-256: 7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`)
- `calibration/region-lab/timing-feasibility-r1-win32-containment-v2.proposed.json` (`SHA-256: 8da2c6c92d9ab318eb062d2f5416f61524589474b8ec24963be3e0de2b2b337b`)  
**Parent approved packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`)  
**Exclusive audit artifact:** `docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v3/containment-proposal-v3-checks.json` (`SHA-256: acc419c35a5dc4901793cd27793e76ee996e69c065f687c8928f66c72f65a66c`)

---

## 1. Narrow Resolution of Codex V2 Addendum Review (`docs/ANTIGRAVITY-CONTAINMENT-ADDENDUM-V2-REVIEW.md`)

1. **Removed relative-at-receipt option completely:** `allowRelativeRemainingAtReceipt: false`; `remainingMs`, `remainingMsFromCutoffLock`, and `timeoutMs` are explicitly forbidden on `set-cleanup-cutoff` — including on the FIRST lock message.
2. **Conservative `hello`-anchored absolute monotonic coordinate mapping (zero wall-clock equality, zero zero-transport-delay assumption):**
   - `hello` handshake records `helloSentParentMs`, `helloRecvParentMs` (`0 <= helloRecvParentMs - helloSentParentMs <= 1000`), and broker immutable `sessionId`, `brokerHelloTick`, `brokerTickFrequency`.
   - Because `t_hello_parent <= helloRecvParentMs`, `deltaConservativeMs = cleanupDeadlineParentMs - helloRecvParentMs <= cleanupDeadlineParentMs - t_hello_parent`.
   - Broker maps `brokerMappedTicks = brokerHelloTick + floor(deltaConservativeMs * brokerTickFrequency / 1000)` and caps conservatively `brokerCutoffTicks = min(brokerMappedTicks, brokerNowTicks + floor(5000 * brokerTickFrequency / 1000))`.
   - Expired first delivery (`brokerNowTicks >= brokerCutoffTicks` or `deltaConservativeMs <= 0`) locks the expired cutoff and rejects with `CLEANUP_ALREADY_EXPIRED` BEFORE any `launch`/`terminate`/`verify` action.
   - Repeated/replayed `set-cleanup-cutoff` fails closed with `CUTOFF_ALREADY_LOCKED` without modifying or extending `brokerCutoffTicks`.
   - Missing `hello`, mismatched `sessionId`/`brokerHelloTick`/`brokerTickFrequency`, inverted/`> 1000 ms` `hello` RTT, arithmetic delta mismatch, or forbidden relative fields fail closed without locking or acting.
3. **Preserved all V2 compiler/provenance/protocol/mode/limit fixes verbatim:** Framework `csc.exe 4.8.9221.0` (`46809206...`), verified C# 5 flags, honest `deterministicBinaryRebuilds: false` + single-build binary SHA-256 freeze, bounded 4096 B/2-job/1024 B protocol, closed commands, closed native test profiles, and all unchanged parent gates.

---

## 2. Submitted Files and SHA-256 Hashes

| File | SHA-256 |
| --- | --- |
| `calibration/region-lab/timing-feasibility-r1-win32-containment-v3.proposed.json` | `8eac28cce4f9d980f0ef9f68fa323a813c470b4642be56de9237c2897ae45be3` |
| `docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL-V3.md` | `2c4c189c04404a87a47836983d4befa74edd6018de3bc8a15c43b184a4f8a748` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v3/run-containment-proposal-v3-checks.cjs` | `ee4ae0dc7278ca54812a979ff072756c8bb3494b8095fc76a94716aa936b02a9` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v3/containment-proposal-v3-checks.json` | `acc419c35a5dc4901793cd27793e76ee996e69c065f687c8928f66c72f65a66c` |

---

## 3. Verification, Numeric Protocol Regressions & Retained Initial Failure

- **Reproduction command:** `node docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v3/run-containment-proposal-v3-checks.cjs . <fresh-nonexistent-output.json>`
- **5/5 numeric protocol regressions passed (pure math, zero broker execution):**
  1. `delayed-first-lock-codex-counterexample`: cutoff `5000`, sent `2000`, delivered `3000` -> locks exact `5000 ms` (not `6000 ms`); post-cutoff action rejected.
  2. `conservative-hello-rtt-uncertainty`: `helloSent=100`, true read `102` (`brokerHello=5000`), `helloRecv=110`, cutoff `6000` -> locks conservative `10890 ms <= 10898 ms`.
  3. `expired-first-lock-delivery`: delivery at `5000 ms` and `5200 ms` -> rejected `CLEANUP_ALREADY_EXPIRED` with `0` `launch`/`terminate`/`verify` actions started.
  4. `duplicate-and-replayed-lock-immutability`: identical replay and attempted extension to `9000 ms` both rejected `CUTOFF_ALREADY_LOCKED`; cutoff stays `5000 ms`.
  5. `mismatched-coordinates-and-changed-origin-mapping`: `7` invalid coordinate/session/RTT/delta/relative-field cases + pre-`hello` lock all rejected fail-closed; valid changed-origin mapping (`brokerHello=4000`, `parentHelloRecv=1020`, `parentCutoff=6020`) locks `9000 ms`; corrupted 60 s cutoff capped at `brokerNow + 5000 = 9500 ms`.
- **Source-free `csc.exe` positive & negative option probes passed** (zero compilation); **6/6 faulty proposal variants rejected with `AssertionError`**; confirmed `timing-r1-win32-job-broker.exe` does NOT exist.
- **Retained initial failure & fix:** First run of the numeric regression script multiplied ms by `freq` (`10000` ticks/s) instead of `ticksPerMs = freq / 1000` (`10` ticks/ms), causing `3000 * freq` to be `3,000,000 ms` (> `5000 ms`); fixed to `ticksPerMs = freq / 1000` and reran clean (`exit 0`).
- **Preservation verified byte-for-byte:** `10` frozen diagnostic sources, `22` saved PG artifacts, `19` prior candidates, `9` V1 + `9` V2 + `10` V3 harness files (including proposal V1 `7126a0ad...`), `3` proposal V2 submitted files (including proposal V2 `8da2c6c9...`) + V2 audit (`0adb8b53...`), and deferred receipt (`attemptsAuthorized: 0`, `attemptConsumed: false`).
- **Next step:** Codex review and explicit owner approval of exact packet `8eac28cce4f9d980f0ef9f68fa323a813c470b4642be56de9237c2897ae45be3` for **Win32 Job broker engineering + isolated controlled native containment tests only**. Physical 9-cell timing screen remains separately authorized after native review. **Stage 8 remains incomplete.**
