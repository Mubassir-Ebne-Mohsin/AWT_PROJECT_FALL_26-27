# Region Lab P12 Offline Record-Size Qualification Report (R1)

**Date:** 2026-12-27  
**Overall Verdict:** `BLOCKED — RECORD-SIZE OR STORAGE CONTRACT GAP`  
**Packet Kept Frozen & Inactive:** `rl-sv-confirmatory-r1-p12` (`a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c`)  
**Evidence:** [`qualification-evidence.json`](./audit/region-lab-calibration-confirmatory-record-size-qual-r1/qualification-evidence.json) (`fee157c1e092576c87bd512ae5d7a451c826f31bb8a525e8705901f1a7970f6b`)

---

## 1. Owner Decision Recorded Separately

- **Option C storage policy APPROVED ONLY** (single persistent capture copy in compact canonical `collection.json` + schema-based storage reservations under the unchanged `67,108,864`-byte / 64 MiB cap).
- **Frozen P12 untouched:** `packet.json` (`a72af3d5...`), `approval.confirmatory.json` (`b243cdf4...`), `verification.json` (`6534b2d8...`), all **37** distinct pins, all **6** continuation templates, and every authorization flag (`optionCStoragePolicyApproved: false`, `authorized: false`, `attemptsAuthorized: 0`) remain byte-for-byte unchanged on disk.
- **No execution authorized:** zero predictions, simulation engine calls, physical captures, probes, workloads, native builds/loads, receipt activation, study attempts, commits, or pushes occurred.

---

## 2. Separate Sub-Verdicts

| Question | Verdict | Summary |
| --- | --- | --- |
| **1. Producer Fit** (`Can every valid producer output fit within 16,384 bytes?`) | **BLOCKED** | No live confirmatory `enginePredict` producer/adapter is wired (`run-confirmatory-offline.mjs:25` throws `LIVE_EXECUTION_NOT_WIRED_IN_SOURCE_ONLY_CHECKPOINT`). Both `metrics` (`SUCCESS`) and `errorCode` (`ERROR`) lack enforced schema/length/byte bounds. |
| **2. Writer Enforcement** (`Does the writer reject oversized records before committing them?`) | **PASS** | `writeOfflineRecord` (`storage-store.mjs:1232-1250`) injects `recordHash`, serializes compact canonical UTF-8, checks `buf.length <= RULES.maxResultBytes` (2 MiB) and `buf.length <= 16384`, reserves `buf.length * 2`, and writes atomically. Rejects `16,385` B before reserving or writing, with zero `.tmp`/partial files, zero overwrite, and zero lost charge. *(Note: `runner.mjs:1612` calls `writeOfflineRecord` outside the `enginePredict` catch; see §5.)* |
| **3. Restart, Disk Verification & Admission** (`Do restart, disk verification and remaining-study admission enforce the same limit?`) | **PASS** | `scanAndVerifyPersistedOfflineStore` (`storage-store.mjs:1875-1879`) enforces `st.size <= 2 MiB` and `st.size <= 16384` on reopen and finalization (rejecting preflight with `attemptConsumed: false`). `verifyAndAdmitRemainingStudyStorage` (`storage-store.mjs:652-662`) and `runConfirmatoryOfflineSlot` (`runner.mjs:1487-1507`) enforce `252 × 16,384 = 4,128,768` B plus atomic temp/meta/lock/failure reserves against `67,108,864` B (64 MiB), including recovered raw reservations omitted from directory listings. *(Minor nuances noted in §5.)* |

---

## 3. Record-Shape Byte Analysis Across All 252 Planned Records

All **252 unique planned records** (`36` primary `fit-4x-pooled` + `144` diagnostic-only 15-seed panel `fit-4x-pooled` = `180` panel + `36` `fit-1x-seg1` + `36` `fit-2x-seg1-2` = `72` ablation extras; zero double-counting) partition into **16 strata**. Every `actual` byte measurement matched both the independent RFC 8259 UTF-8 mathematical model (`byte-model.mjs`, no `JSON.stringify` on the record), the `.tmp` file size (`beforeRenameHook`), and the committed disk size (`lstatSync`) with **0-byte delta**.

| Shape Stratum | Planned Count | Longest `roleKey` (B) | Typical `SUCCESS` (B) | Realistic Extreme `SUCCESS` (B) | Conditional Max 8-Key `SUCCESS` (B)* | Conditional Max 120-ASCII `ERROR` (B)* | Unbounded Actual Status | Conditional Margin vs 16,384 B | Source Refs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| `fit-1x-seg1/ABLATION/{C,V}/{M,D}` (4 strata × 9) | 36 | 31 | 890 | 1,014 | 1,070 | 837 | **UNBOUNDED** | 15,314 | `planner.mjs:195-210`, `runner.mjs:1562-1607` |
| `fit-2x-seg1-2/ABLATION/{C,V}/{M,D}` (4 strata × 9) | 36 | 33 | 894 | 1,018 | 1,074 | 841 | **UNBOUNDED** | 15,310 | `planner.mjs:195-210`, `runner.mjs:1562-1607` |
| `fit-4x-pooled/PANEL_DIAG/{C,V}/{M,D}` (4 strata × 36) | 144 | 33 | 894 | 1,018 | 1,074 | 841 | **UNBOUNDED** | 15,310 | `planner.mjs:174-191`, `runner.mjs:1562-1607` |
| `fit-4x-pooled/PRIMARY/{C,V}/{M,D}` (4 strata × 9) | 36 | 33 | 894 | 1,018 | 1,074 | 841 | **UNBOUNDED** | 15,310 | `planner.mjs:174-191`, `runner.mjs:1562-1607` |
| **Total (16 strata)** | **252** | **33** | **890–894** | **1,014–1,018** | **1,074** | **841** | **UNBOUNDED** | **≥ 15,310** | `storage-store.mjs:1232-1250, 1875-1922` |

\* *Conditional reference bounds ONLY — NOT currently enforced by production code.* Computed with `invocationId` at max 64 chars (`storage-store.mjs:2734`), 64-hex `packetSha256`/`fitHash`/`inputHash`/`recordHash` (80 B incl. comma), `slotId: "offline-2"`, strict 8-key `metricsFromRaw` with IEEE-754 worst-case 24-char numbers (`-1.7976931348623157e+308`, cannot physically co-occur), or 120-ASCII-char `errorCode` (legacy `retention.mjs:18` bound).

- **Historical supporting evidence (read-only only; `followup-r1`):** Across all **912** historical records (`docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records/`), `metrics` always contained the exact 8 keys (`errorRate,failures,offered,p50Ms,p95Ms,successes,throughputRps,unresolved`) at **144–164 B**. Full historical records were **8,083–8,183 B** because they embed `scenario` (`2,653` B) and `rawResult` (`3,896` B), which confirmatory records omit.

---

## 4. Exact Field Bounds & Unbounded Gaps

| Field | Enforced Bound | Max Bytes | Reference |
| --- | --- | ---: | --- |
| `format`, `version`, `slotId` | Exact strings / 2-value enum | 38, 23, 11 | `contract.mjs:16,19`; `runner.mjs:1429` |
| `packetSha256`, `fitHash`, `inputHash` | 64-hex string (or `null`) | 66 each | `runner.mjs:1551-1589`; `storage-store.mjs:1888-1910` |
| `recordHash` | 64-hex added by `writeOfflineRecord` (`,"recordHash":"..."`) | 80 | `storage-store.mjs:1236-1241` |
| `invocationId` | `/^[a-zA-Z0-9_-]{8,64}$/` | 66 | `storage-store.mjs:2734` |
| `roleKey`, `fitTier`, `family`, `rho`, `candidate`, `seed`, 4 booleans, `status` | Fixed plan enums / uint32 / booleans | 35, 15, 3, 6, 3, 10, 5×4, 9 | `planner.mjs:152-207`; `storage-store.mjs:1889-1908` |
| **`metrics` (`SUCCESS`)** | **NONE** (`metrics != null && typeof metrics === 'object'` only; `compareMetrics` ignores extra keys) | **UNBOUNDED** | `runner.mjs:1590-1591`; `storage-store.mjs:1911`; `service-variability-r2/analysis.mjs:22-24` |
| **`errorCode` (`ERROR`)** | **NONE** (raw `String(thrownError?.message ?? thrownError)` / `String(outcome?.errorCode ?? 'ENGINE_ERROR')`; verifier checks `length > 0` only) | **UNBOUNDED** | `runner.mjs:1562,1583`; `storage-store.mjs:1915` |

---

## 5. Additional Contract Nuances & Smallest Future Fix (Not Implemented Here)

1. **Oversized `errorCode` orphans `admitted/` marker (`runner.mjs:1554-1558` vs `:1612`):** Test 3b proved that when `enginePredict` throws a 17,000-char message, `writeOfflineRecord` throws `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED` outside the engine try/catch, aborting the slot (`stopReason: 'ERROR'`), skipping `clearAdmittedRoleMarker`, and leaving `INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED`.
2. **Permissive extra top-level keys (`storage-store.mjs:1875-1922`):** Test 3c proved `scanAndVerifyPersistedOfflineStore` accepts an unexpected extra top-level key when total size `<= 16,384` B and `recordHash` matches.
3. **`NaN`/`Infinity` silent coercion:** Test 2e confirmed non-finite values in `metrics` serialize silently to `null` under JSON.
4. **Orphaned 512 B `admitted/` marker on `offline-2` final record:** If `clearAdmittedRoleMarker()` fails after committing record 252 in `offline-2`, one 512 B marker can remain above `runner.mjs:1500`'s `remainingSlots = 1` metadata peak formula.
5. **Direct non-`OFFLINE_RECORD_FORMAT` calls:** `writeOfflineRecord` only injects `recordHash` when `recordObj.format === OFFLINE_RECORD_FORMAT` (`storage-store.mjs:1236`).

**Smallest recommended fix (for a future separately-authorized P13 — NOT applied here):**
1. Enforce strict exact-8-key finite-number `metrics` validation (`validateOfflineMetrics`) matching `compareMetrics`/`metricsFromRaw` inside `runner.mjs`, `writeOfflineRecord`, and `scanAndVerifyPersistedOfflineStore` (rejecting extra keys, nested objects, arrays, and non-finite values).
2. Normalize and bound `errorCode` to `/^[A-Z0-9_:-]{1,120}$/` (matching legacy `retention.mjs:18`) or an explicit `<= 120` UTF-8-byte safe token **before** constructing `recordBody`, so `ERROR` records can never exceed `16,384` B or orphan an `admitted/` marker.
3. Reject unexpected top-level keys in `scanAndVerifyPersistedOfflineStore` (exact 21-key envelope).
4. Wire and qualify the live confirmatory `enginePredict` producer adapter separately so its output contract is verified directly.

---

## 6. Storage Reconciliation vs Frozen P12

`252 × 16,384 = 4,128,768` B persistent offline allowance (`matches252Times16384: true`), unchanged `67,108,864` B (64 MiB) cumulative cap, and unchanged `2,097,152` B (2 MiB) `RULES.maxResultBytes` engine ceiling. All 6 execution-order and all 6 failure-path peak scenarios match frozen P12 `packet.json` with **0-byte delta**:

| Scenario (C/V ms) | Exec-Order Peak (B) | P12 Delta (B) | Final Persistent (B) | Worst-Failure Peak (B) | Failure Delta (B) | Admitted | Peak Step |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `25/25` | 47,983,679 | 0 | 47,852,095 | 47,983,679 | 0 | Yes | `offline-slot-2:meta` / `:fail-plus-meta` |
| `22/22` | 52,968,419 | 0 | 52,836,835 | 52,968,419 | 0 | Yes | `offline-slot-2:meta` / `:fail-plus-meta` |
| `20/20` | 57,139,295 | 0 | 57,007,711 | 57,139,295 | 0 | Yes | `offline-slot-2:meta` / `:fail-plus-meta` |
| `20/25` | 52,475,424 | 0 | 52,343,840 | 52,475,424 | 0 | Yes | `offline-slot-2:meta` / `:fail-plus-meta` |
| `25/20` | 52,647,550 | 0 | 52,515,966 | 52,647,550 | 0 | Yes | `offline-slot-2:meta` / `:fail-plus-meta` |
| **`15/15`** | **72,551,561** | **0** | **72,270,029** | **72,682,633** | **0** | **NO (rejected)** | `heldout/V/0.80/3:capture` / `:retained-raw-plus-meta` |

---

## 7. Commands, Tests, Mutations & Artifact Hashes

- **Qualification directory (outside frozen P12):** `docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/`
- **Commands executed sequentially (`--max-old-space-size=256 --test-concurrency=1`):**
  - `node --check` on all 4 new `.mjs` files → **4/4 PASS**
  - `node --max-old-space-size=256 docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/run-qual.mjs` (initial run1 failed 3/6 fixture assertions; retained as `qual-tests-run1.tap` `3a865c6c...`; second run passed **6/6** `qual-tests.tap` `850da47d...`, `191,134.7 ms`, UTF-8 LF BOM-free; isolated mutation baseline hit 180 s timeout by ~11 s)
  - `node --max-old-space-size=256 docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/mutation-check.mjs` (with `baseRun` timeout raised to `300,000 ms`, targeted timeouts unchanged) → isolated baseline **6/6 PASS**, **7/7 `BEHAVIORAL`** (`0` survivors/syntax/timeout/infra errors, `1` test executed per mutant, `ERR_ASSERTION`):
    - `QM_01_OMIT_RECORD_HASH_BEFORE_SIZING` (`^2\.`, `storage-store.mjs`)
    - `QM_02_USE_CHAR_LENGTH_INSTEAD_OF_UTF8_BYTES` (`^2\.`, `storage-store.mjs`)
    - `QM_03_OFF_BY_ONE_WRITER_CAP` (`^2\.`, `storage-store.mjs`)
    - `QM_04_SKIP_RESTART_SCHEMA_SIZE_VALIDATION` (`^4\.`, `storage-store.mjs`)
    - `QM_05_MISSING_TEMP_WRITE_OVERHEAD_WRITER` (`^5\.`, `storage-store.mjs`)
    - `QM_06_MISSING_TEMP_WRITE_OVERHEAD_UNIT_RESERVE` (`^5\.`, `storage-store.mjs`)
    - `QM_07_MISSING_ATOMIC_META_OVERHEAD_OFFLINE_ADMISSION` (`^5\.`, `runner.mjs`)
- **Initial failures retained & fixed (all in new test/mutation harness, zero production edits):**
  1. Test 1 asserted `maxConditionalSuccessBytes8Key < 1000` (exact IEEE-754 worst-case is `1,074` B).
  2. Test 4 planted `2 MiB + 1` file while the `16,385` B file was still earlier in sort order (unlinked `16,385` B file first).
  3. Test 5 ran `overRes` before `exactRes`; `overRes`'s rejected preflight transcript added bytes on disk, pushing `exactRes` over 64 MiB (recomputed pad after `overRes`).
  4. `mutation-check.mjs` `baseRun` timeout `180,000 ms` was ~11 s short of `191.1 s` (raised `baseRun` only to `300,000 ms`).

| Artifact | SHA-256 |
| --- | --- |
| `byte-model.json` | `f140905986d8e6aad3b613522b1ff2967b06491ec6dc69fa26654da01bbea7e3` |
| `qual-tests-run1.tap` (initial 3/6) | `3a865c6c6a41838a37b5dd2142202d6ba48aedf29f429f86fa8dde25afd42be6` |
| `qual-tests.tap` (6/6 PASS, UTF-8 LF) | `850da47ddb950f37c3abcd4f69d5b9bd448272292a81bf2d0e5bcd2fed39374e` |
| `mutations.json` (7/7 BEHAVIORAL) | `8b96af4958a719d6f3458fe196978c2425d494c4ffc1dd7719a137adfc2c9f79` |
| `qualification-evidence.json` | `fee157c1e092576c87bd512ae5d7a451c826f31bb8a525e8705901f1a7970f6b` |
| `byte-model.mjs` | `c826bdf447d57a9c4784f9f27895cad6209a306fc0f6f975b16bc50f436413cd` |
| `record-size-qual.test.mjs` | `03872948e44e856b39278f224687164c1856668c596a4c644418f5128c2ca3d` |
| `mutation-check.mjs` | `d84619e8c78bd8f629ec8c91553fd0b1d95c9adc6d8ca6824fff5c54f5520e51` |
| `run-qual.mjs` | `f79ac4fc9e6d83a1115fc2e5e1b3ca4780519a55c30ca20c2f429289b5fd2018` |

---

## 8. Before / After P12 Identity, Authorization & Preservation

- **Before & after frozen P12 hashes (bit-for-bit identical):**
  - `packet.json`: `a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c`
  - `approval.confirmatory.json`: `b243cdf479b38ed8dd6e64612e6f41d4511424105d60c375937a1847468e090b`
  - `verification.json`: `6534b2d89a63f2e64091fdc3cc56d46894841fca78b0b0d8884c88c58f03f598`
  - **37/37** distinct pins verified; **6/6** continuation templates bound & inactive; `authorized: false`, `attemptsAuthorized: 0`, `authorizedBatches: []`, `runs/` & `attempts/` absent.
- **Independently verified preservation:** **13/13** archives (`358` files, `0` bad), **599/599** protected files (`0` bad), external V6 DLL SHA-256 `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (read-only hash only, never loaded), **21/21** V9 pins (`0` bad), **912** follow-up records, `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`), `attempt.slot-3.json` absent, and read-only `verify-design.mjs` (**27/27** checks, **45/45** invalid designs rejected, `designSha256: a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`).
- **Inherited / not re-executed here:** P12's full 47/47 confirmatory suite and 97/97 mutation report (`review.tap`, `mutations.json`) and historical Pass 3 helper count (`6`) were intentionally reused without re-execution; live Win32 pin enforcement, live observer, and live V6/engine wiring remain unqualified and disconnected.

---

## 9. Single Next Action

Authorize a narrow source-only **P13** remediation that (1) enforces exact 8-key finite-number `metrics` validation, (2) bounds `errorCode` before record construction so `ERROR` records cannot exceed `16,384` B or orphan `admitted/` markers, (3) rejects unexpected top-level keys on disk verification, and (4) qualifies the live `enginePredict` producer contract separately before re-running offline record-size qualification. Keep P12 inactive.
