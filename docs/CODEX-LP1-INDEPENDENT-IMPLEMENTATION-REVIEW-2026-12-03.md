# LP1 independent implementation review

2026-12-03 (Asia/Dhaka). **CHANGES REQUIRED. S8-M1 remains ACTIVE; no physical experiment is approved.** Separate read-only reviewer Ampere (agent01a23aeb-6e68-7203-9e23-eb41279b7c70,fresh context) inspected implementation/contracts and produced targeted synthetic probes. This is independent agent review,not an external human audit. Author/main agent performed pin verification,fresh isolated replay and reproduced the findings;the author does not override them with passing suite counts.

Reviewed engineering manifest SHA256850211877cb43712b9fce2b9f4b582efee1978a7cbaa7c4e75a83f4011da4761;40-file inventoryd529a23f6b726a356fdbfd064433d8b475af0446c47fba81336e7cdae2289dbf. No implementation/source/test fixes were performed in this review.

## Independent findings reproduced

### [P2] LP1-R1 — resume reply PID is not validated

Observer line83 binds reqId/Job ID but ignores the emitted PID for a resume reply. The reviewer changed each running acknowledgment PID to999999 while preserving its request and Job IDs. All30 launches proceeded,observer fault stayed null and classification was INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES. This violates required raw identity validation even though ownership cleanup itself completed. Validate every relevant emitted identity against the frozen launch binding;add wrong/missing/non-integer resume-PID regressions and a targeted mutation. Do not alter frozen client behavior to hide the discrepancy.

### [P2] LP1-R2 — contradictory verify fields can be labeled H3

Observer line133 classifies JOB_QUERY_FAILED using reason,verified false anddescendantsChecked false without requiring a coherent frozen-branch shape. Probe supplied ok false,exited true,rootExited true,assignedCount0,remainingPids empty with that reason. The diagnostic returned H3_JOB_QUERY_FAILED_OBSERVED with no fault and successful cleanup. These contradictions must invalidate evidence rather than establish a query-failure cause. Add LP1-specific semantic validation of frozen verify branches without editing the pinned general inspector. Cover contradictory H1/H2/H3 combinations;retain missing-error provenance and original cleanup semantics.

### [P2] LP1-R3 — raw/normalized proof agreement is incomplete

Observer line113 primarily checks rawSample.valid and aggregate first/final proof state. It does not retain/compare authoritative normalized proof fields that distinguish hypotheses. Reviewer let the baseline handle H1 then changed retained capture into an H2-shaped first reply before interpretation. Result:H2_NON_ROOT_PROCESS_OBSERVED,no fault. This is an injected mismatch probe,not evidence normal wire capture corrupts bytes. It directly tests LP07's promised mismatch guard.

Main reproduced the original probe and a same-length variation:change only captured root PID9101 to9102,keep assignedCount1 and wire length unchanged. It also produced H2 without a fault. Checking only total raw-byte counts would not resolve that variation. Bind discriminating raw fields to the actual baseline normalized proof/identity,with bounded bookkeeping compatible with LP1's no-extra-pre-cleanup-parse/clone contract. If a safe baseline snapshot requires a contract adjustment,version and review that change explicitly;do not fabricate baseline values from the same potentially mismatched raw data being checked.

### [P3] LP1-R4 — small-cap overflow fallback is not capped

Observer line146 checks the full serialized report then returns an unchecked invalid fallback. Accepted serializedBytes200 produced385 serialized bytes. The result correctly remains invalid;no default4MiB breach is demonstrated. Make every accepted cap coherent with the smallest possible failure envelope,or return an explicitly bounded envelope for it. Preserve retrievable raw partial evidence and add assertions on returned serialized size,not just invalid classification. Do not silently raise caps or weaken the existing invalid-outcome checks.

## Coverage gap,not another confirmed runtime defect

LP09's abort test (test line382) aborts from a post-cleanup hook. It does not establish cancellation while the query is still active/running or suspended. Add an active-query cancellation regression asserting original immutable cutoff,joined owned cleanup/no further launch,and honest unresolved outcome if cleanup cannot be verified. No additional teardown defect was confirmed by this reviewer.

## Verification and limitations

Fresh author-independent-output replay passed14/14 current test groups,10/10 assertion mutations and4/4 syntax checks. All40 source pins,36 frozen baseline pins,2 native binaries and17 history files match;copied private helper block matches and35 local ESM imports have zero missing entries. Existing coverage is green but insufficient for the four demonstrated cases. Historical full R2 suite58/60 disclosure remains;not rerun or claimed green.

Separate reviewer was unable to access git status/log in its environment;main agent supplied current repository status/log checks and immutable pin verification. Both used synthetic fake transport/virtual clocks only. All four reviewer probes were reexecuted by main;original andsame-length output retained. No native helper/broker,build,receipt activation/reset,physical campaign,implementation fix,commit or push.

## Next correction checkpoint — same milestone

Archive/preserve this exact LP1 snapshot and review evidence. Correct LP1-R1–R4 in versioned LP1 engineering scope;add focused regressions for those cases plus active-query cancellation and targeted assertion mutations. Keep old/frozen36source bytes,binaries,receipts,markers andall failed/clean measurements unchanged. Follow AGENTS.md approval rules if any existing test truly needs correction;prefer additive coverage and preserved assertions.

Return a fresh exact source manifest and evidence for narrow independent re-review. No physical registration or execution should proceed until review acceptance and applicable separate owner authorization. Do not rerun consumed launchers or relax gates. This does not start S8-M2 or create a new milestone. S8-M1 ACTIVE,M2–M4 WAITING,Stage8 incomplete;original physical failure cause unresolved.

Audit/replay/probes:docs/audit/region-lab-calibration-2026-11-28/lp1-independent-review-20261203. Machine-readable decision:independent-review-decision.json. Review/shared documentation uncommitted;claim released. The four LP1 implementation files and original engineering manifest remain byte-identical to the reviewed snapshot.
