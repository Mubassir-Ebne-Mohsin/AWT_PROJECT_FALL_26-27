# V20 bounded pinned-file integrity verification

2026-12-13, Asia/Dhaka. **Source implementation and offline verification COMPLETE.** M4 ACTIVE; Stage 9 INCOMPLETE. No new physical run or executable qualification packet.

## Result

Added calibration/region-lab/integrity-v20/ without editing any frozen runtime or existing tests. Verification-only calls now hash every file byte through a **single 65,536-byte reusable buffer per operation** and return verified metadata. They do not allocate/return the 91,426,304-byte Node executable image. Parent admission, attempt consumption, per-case preparation, Node/shim verification, root and descendant startup, parent/child power-helper verification and saved-artifact manifest checks use the new verifier.

This removes the identified whole-image Buffer request. It is not a measured RSS reduction, whole-Job memory bound or guarantee that this 8 GiB host will pass its next run. V8/OS/file cache and other application activity remain outside that allocation claim.

## Implementation and safeguards

- pinned-file.mjs provides separate verification-only, pinned byte-returning, bounded unpinned byte-read and artifact-digest operations. JSON/ESM parsing still receives bytes under an explicit 16 MiB ceiling, matching the existing artifact per-file limit; binary-only verification never collects the image. Computed artifact digests are not substitutes for expected-hash verification.
- SHA256 covers every byte, including partial reads. A final EOF read detects growth; truncation, impossible progress and read failures reject. No successful-result cache skips repeat per-launch validation.
- Absolute paths, SHA shape and environment-file exclusion remain enforced. File and ancestor symbolic links reject before acquisition and again after hashing. The verifier checks regular-file type, device/inode/mode identity, exact size and high-resolution modification/change/link metadata through the owned descriptor and final path. Missing identity/timestamp evidence fails closed. All opened descriptors are closed on success and error; close errors cannot produce success.
- These are observed identity checks, not an atomic lock covering later process execution. The implementation does not claim to eliminate every possible filesystem race or supply an OS-enforced I/O timeout.
- authority.mjs retains one-use receipt/attempt, profile, workload, source closure and owner checks, adding exact V20 integrity policy and parent/child entry requirements. Old V19 packets cannot select this implementation through stale receipts or an old child path. Root, leaf and intermediate processes all enter the same versioned authority loader before their role branch.
- spawner/session/wire-session bridges preserve private WeakMap/WeakSet authority. The real child collector, power query and saved verifier share the new authority module. Injected test execution stays explicitly unqualified.
- campaign.mjs reuses V19 cooperative JSON persistence and yielding replay. Post-cell proof remains after durable terminal persistence, raw replay and case artifact persistence. Final manifest hashing is also streaming; parsing reads remain capped. No forced GC, parent heap flag, timer-resolution/priority setting, removed descendant or new process topology was introduced.

All qualification policies remain unchanged: 2,048 MiB RAM, four CPUs, AC, 1,000/2,000 ms resource/power maximum gaps, generator 5 ms p99 / 50 ms maximum, signed 2 ms / 1 ms overhead gates, 256 MiB native Job / 32 processes, original setup/run/drain/cleanup/durability cutoffs, 408,000 ms serial cell budget and 450,000 ms checked campaign budget. Hashing remains synchronous bounded I/O at these call sites; existing time/resource guards and late-launch rejection remain in place. Slow OS operations can still block or overrun and do not authorize extending a deadline. Parent OS containment remains an M6 gate.

The wire/proposal payload compatibility stays V18 with the frozen V8 native shim. V20 versions the JS integrity/authority stack. All native bytes remain unchanged; no rebuild was needed or performed. A future packet must pin the new parent CLI, exact child entry/closure and integrityPolicy, not reuse the consumed V19 registration.

## Verification

**150 unique applicable checks passed across batches:** 64 V20 checks and 86 prior checks. The combined run recorded 149 pass / 1 fail out of 150: its sole failure was the historical V19 preactivation guard asserting that the receipt/run did not yet exist. That guard is valid for the old preparation stage, but its registration has since been owner-activated and consumed. It was retained unmodified. A targeted rerun selected the 37 applicable historical packet checks plus one new consumed-state check: 38/38 pass, with no guard edited. The new check proves the spent attempt remains recorded and cannot authorize V20. This is not a claim of a single 150-test all-green invocation; all original outputs remain preserved.

Initial new suite: 44/46 pass. Both failures were missing workloadCellsV18 in the injected child-loader VM fixture; the dependency was added to that fixture, with no production predicate removed. Corrected suite: 46/46. Additional bounded-digest and monitoring-parity checks were then included in the combined run. The earlier shell-only read attempt also used unsupported PowerShell brace expansion; it changed no files or evidence.

Coverage includes:

- The exact 87.19 MiB virtual image, with allocation trace exactly [65536], complete byte coverage, expected SHA and no returned image Buffer.
- Real pinned Node digest equivalence using streaming reads, without executing the image as a workload.
- Partial/zero/impossible reads, empty files, digest tampering, growth/truncation, file/ancestor replacement, changed mtime/ctime/link count, symlink/non-file rejection, read/open/stat/allocation/close failures and parse-size rejection.
- Actual root and leaf loader bodies under fake receipt/filesystem probes; both verify Node before authority and reject tampering. No fake receipt was written as real physical authority.
- Fresh in-memory parent/child metadata closure checks; malformed revision/policy/entry/dependency and weakened safety gates reject. The metadata fixture is not a saved/executable registration.
- All 14 controlled cases through the new branded spawner/session under injected slow terminal/case persistence and cooperative replay. Monitoring order/coverage, closure and journal checks pass. Negative parity preserves genuine gap, lost-power, RAM-pressure and late-intent/terminal cutoff rejection.

All **10 syntax-valid source faults** were detected against a passing baseline: disabled digest checks, reparse bypass, path replacement bypass, ignored mtime/ctime/link changes, ignored growth/close errors, oversized hashing buffer and relaxed parse cap. Mutants ran only as disposable data-URL modules with fake filesystems; no frozen source was edited.

All **19 ESM source/test files** pass syntax checks. **15 source-equivalence comparisons** retain the original packet predicates, receipt/attempt/child authority bodies, spawner/session/native lifecycle, child workload behavior, timing/containment, monitoring ordering and saved-run lineage/accuracy gates after reversing only the declared bounded-read changes and stronger V20 admission checks. All **370 prior packet pins**, **21 failed-screen/review hashes** and **12 frozen V19 source hashes** remain exact.

## Evidence and next step

Audit: docs/audit/s9-m4-integrity-v20-20261213/. Key files: verification-final.json, source-inventory.json, source-equivalence-v2.json, faults.json, combined-with-historical-preactivation-guard.log and consumed-state-tests.log. Initial and corrected logs are retained. The source inventory includes the new helpers/tests; no existing implementation/test was modified.

Next: prepare and review a fresh inactive V20 qualification packet with exact source/entry/closure identities and unchanged rules. Physical execution requires separate owner authorization. The historical V19 attempt remains consumed and failed; its receipt is not authorization for V20. Real memory benefit remains unmeasured.

No new packet/receipt activation, host preflight, physical experiment, native compilation/loading, application/service/OS change, commit or push occurred. No subagents used. New source/audit/shared documents are uncommitted. Claim released; M4 ACTIVE, Stage 9 INCOMPLETE.
