# Codex Stage B V7 compiler-pin refresh review

2026-12-02. **ACCEPTED: narrow source-only V7 compiler-pin refresh and source/synthetic checkpoint.** No blocker identified in this refresh. Native compilation/validation remains unexecuted and requires fresh exact owner authorization. Antigravity remains sole implementation owner.

## Exact reviewed scope

Packet: calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json
Packet SHA256: e0818ca60e7b415c9e7b75f38178bb26c4280d7b5e0216fbed4136627ce2661b
33-file inventory SHA256:65c1d1f32c837788f102d6c67513a11e2af61c18134cb1640a241e5fc4e47509
Runner SHA256:6fc716efc6db966432ab0a7798ae8ce1fc230ab3b7225f7b9bff64a7325a2b17
Submitted audit SHA256:9f4769360d2e0bf928a3d3f4c394c3f15d8f8068de3e49120f89897c3222245a
Compiler: C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe
Compiler SHA256:eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3
Compiler PE product version:14.8.10001.0

## Fresh verification and independent comparison

Fresh exclusive submitted-runner replay passed113 tests (60 R2+53 compatible frozen),28 assertion mutations (20 runtime+8 packet) and20 syntax checks.33-pin closure matches with28 local ESM modules/0 missing;44 frozen V4 pins/13 consumed screen1 files/30 preserved artifacts intact. Live deferred Stage B/C paths deny and R2 binaries/ledger absent. Existing audit not overwritten.

Read-only compiler verification in replay confirms Framework64 hash, metadata and Valid Microsoft Windows signature; no compiler executable invoked. New test coverage rejects both old46809206... and distinct Framework32 hash before spawn, and mismatch-bypass/stale-pin mutations are caught.

Independent exact source comparison proves runner delta is ONLY replacement of the old compiler hash with eca02e6b.... Independent V6-to-V7 comparison confirms unchanged host/timing/cleanup resources (apart from versioned exclusive paths), decision rules and compiler flags; live compiler hash matches V7. Fixture metadata updates and additive mismatch assertions preserve prior coverage. Native C#/V4 client/cleanup methodology remains unchanged from accepted V6 scope.

Evidence/scripts: docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v7-codex-review-20261202. Source/synthetic evidence does not prove the new toolchain can compile the sources or native gates will pass. That is the next authorized checkpoint.

## Next: fresh exact owner Stage B V7 authorization

Request authorization pinned to the V7 packet+33-file inventory above for ONE build-and-freeze cycle (helper and Broker V4) followed by isolated Phases1-3 validation under unchanged compiler/host/power/cadence/latency/cleanup gates and packet-exclusive evidence paths. The old stopped V6 authorization must not transfer automatically. Receipt remains deferred until explicit owner authorization.

Before execution, reverify live compiler/source/packet pins and host resources; ensure RAM is comfortably above2048MiB and AC power is available. A previous host RAM failure is not cleared by source review; no current free-RAM claim is made here. Stop on failed prerequisites/build/phase gates, preserve partial evidence and unresolved cleanup debt, no automatic retries/rebuilds, and return native results/frozen binary hashes for Codex review. No Stage C measurement, R2 ledger creation/reset, gate relaxation, commit/push or source changes under that run authorization.

No implementation edits, system-compiler changes, compilation, native execution, physical preflight/measurements, receipt activation, ledger changes, commit or push occurred in this review. Review/shared status docs uncommitted; claim released. Stage8 remains incomplete; historical29passed/9failed/4inconclusive of42 and consumed R1 attempt preserved.
