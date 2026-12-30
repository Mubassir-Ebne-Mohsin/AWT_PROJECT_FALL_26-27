# Codex Stage B V6 prerequisite-block review

2026-12-02. **STOP CONFIRMED: prerequisites failed before Stage B compilation/native validation.** This is a host/toolchain prerequisite block, not a failed simulator-accuracy result and not a reversal of the V6 source/synthetic acceptance. No retry or receipt activation was performed by Codex.

## Independently verified

- Saved prerequisite evidence SHA256723a60a458a5b1b84bf1c5cb043801ae2301327f73a8fb5c777a8ecf7024cc3f matches.
- V6 packet b2873bfe9c860e17e498f67bf3e9a8ab2b774cb0dcba5dcde3205f34ddeda15f and all33 source pins match; inventory a61e20e3206c5e24122fa6c17f17d297299a0d3ad72b406164e0ed31d5d13a73; local closure verified.
- Framework64 csc.exe actual SHA256eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3 differs from approved46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00. Read-only PE metadata reports14.8.10001.0; Get-AuthenticodeSignature reports Valid, Microsoft Windows signer (thumbprint A28356221F80483A8509067973B88770557C9300). No compiler executable was invoked by Codex.
- Saved memory reading2041MiB was below required2048MiB. This is a HISTORICAL observation, not a claim about current free RAM. CPU count12 passed the recorded4-CPU gate.
- Deferred receipt9debada6a56be5e2da523d8c4c5785a6efb5a0440426358344513d49c9a24a37 and frozen V1/V2 hashes intact. Stage B helper/V3/V4 binaries, R2 consumption ledger and V6 native-run directory remain absent.

The binary identity/version mismatch is confirmed. The handoff's claim that a particular Windows update installed it is an inference; file creation/modification timestamps alone do not establish installer provenance. No system compiler was replaced/downgraded here.

Evidence/script: docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v6-prereq-codex-review-20261202. No fresh test suites were needed for this unchanged-source prerequisite review; no gate retry, compile, Stage B workload, physical measurement or source edit occurred.

## Next task and authorization boundary

Antigravity should prepare a narrow SOURCE-ONLY V7 compiler-pin refresh under explicit owner approval for changed protocol/toolchain bytes: archive reviewed V6 state, preserve V1-V6 packets/audits, update only active compiler pin/metadata and directly dependent source/test/packet references, retain mismatch refusal, and rerun source/synthetic/mutation/preservation checks. New Framework64 pin is eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3; recorded file version14.8.10001.0. Do not conflate this Framework64 binary with the distinct Framework32 hash.

Keep /nologo /target:exe /platform:x64 /optimize+ /warnaserror+ /debug-, /deterministic forbidden, all host/power/timing/cleanup/margin gates unchanged. If a pinned old test/fixture must change, follow AGENTS.md before correcting existing assertions. Return an exclusive V7 proposal, exact source closure and verification evidence to Codex for narrow review. Do not change the deferred receipt or compile/run native code as part of the refresh.

After V7 review, obtain fresh exact owner authorization for V7 build-and-freeze/Phases1-3. V6's stopped authorization does not silently transfer to changed compiler/packet bytes. Arrange enough free RAM with headroom above2048MiB and AC power; do not disable owner applications/services or lower the gate. No automatic retry. Stage C remains separate.

Review/shared notes uncommitted; claim released. Stage8 incomplete; historical accuracy29passed/9failed/4inconclusive of42 and consumed R1 attempt unchanged. No commit/push.
