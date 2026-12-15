# Offline memory verifier V2 — receipt correction complete

2026-12-13, Asia/Dhaka. Task COMPLETE for declared offline verifier scope. M4 ACTIVE; Stage9 INCOMPLETE.

## Result

Added calibration/region-lab/memory-verifier-v2/ without changing frozen collector/runtime/authority/tests or measured artifacts. The new read-only CLI verifies the retained diagnostic2 capture successfully. The old V1 CLI remains a historical frozen failing implementation; it has not been silently patched or reported green.

    node --max-old-space-size=96 calibration/region-lab/memory-verifier-v2/verify-run.mjs --verify-diagnostic2

This command performs saved-data verification only. It cannot activate receipts, collect host data or execute workloads. The CLI supports the exact retained diagnostic2 evidence, using pinned trust anchors; it is not a blanket verifier/authorization for arbitrary future runs.

## Correction and trust boundaries

The original activated receipt's byte SHA256 remains the authority:8f309724932dd4d032207119389cf20ce90de07af3fdff382abbfebbcf0429e4. The saved compact receipt copy has a different byte hash11c964fe77121642610d3741cd00efc7a9a00137b7dadc1f4a7f20f321527ba1. The correction checks the original bytes against the authority pin, checks registration/attempt receipt hashes against that same original hash, and separately compares every parsed field of the saved copy with the original. Reordered/whitespace-equivalent copies can be content-equivalent; altered/missing/extra fields are rejected. Both byte hashes remain visible in the result.

The CLI authenticates the prior158-file evidence inventory against pinned SHA2563e77c9050df98dd2bbcfc45e4f542905a8802e0aa521e99c3f68e68ade2dc2f7 before accessing its artifacts. It also verifies both run manifests and full outer file coverage, exact original receipt/packet/attempt/scope/rules/owner metadata, native case intents and raw replays, terminal journals, observer challenge/identity/timing/pressure records, local resource rows, AC proofs, outer observer result and recomputed analysis. Thus the formatting correction does not substitute a saved-copy hash for the authority or skip content/integrity checks.

The evidence root is a local externally pinned review anchor, not a cryptographic remote attestation of the host. Its audit lineage is retained. Whole-Job peak is still unknown; known-process/host samples do not establish full14-cell qualification. RuntimeQualified/acceptance/productionCalibrated and Stage9-completion flags remain false.

## Verification

-69/69 offline tests:36new checks (35receipt/inventory checks plus full retained-run check),33unchanged diagnostic boundary tests.
-12/12 syntax-valid behavioral source faults detected against passing baselines: original bug restored, saved-copy comparison omitted, original authority/registration/attempt hashes skipped, owner/rules/run binding skipped, inventory root/file hashes skipped, byte budget skipped and attempt-consumption check omitted.
-5/5 ESM source syntax checks passed.
-158/158 prior review/measurement file hashes and364/364 frozen packet pins unchanged.
-Corrected full verification:261manifest entries,2raw cases,41external observations; existing360local rows/41power proofs replayed. Saved successful result remains MEMORY_CAPTURE_VERIFIED_WITH_LIMITATIONS.

Initial fault campaign exposed that a broad ORIGINAL_RECEIPT_HASH regex also matched REGISTRATION_ORIGINAL_RECEIPT_HASH, masking removal of the original trust-pin check. Preserved initial-fault-campaign.log and initial-fault-ignore-original-authority-hash.log. Added a separate wrong-pinned-hash case; an overly anchored regex first failed the baseline because assert.throws includes the AssertionError prefix. Preserved initial-strict-error-pattern.log, changed to an unambiguous standalone error token match, then the35-check baseline and all12faults passed. No old tests changed or weakened.

## Evidence and next step

Audit directory:docs/audit/s9-m4-memory-verifier-v2-20261213/. Key files:verification-final.json,source-inventory.json,tests-final.log,faults-final.log,saved-run-verification.json,artifact-inventory.json.

The offline receipt-verifier task is complete. No physical rerun is needed for this correction. Next within M4: reassess/prepare the broader runtime/load qualification plan using the measured standalone startup/load evidence, preserve the current2048MiB qualification gate, account for the untested14-cell cases and whole-Job unknowns, and freeze/review any new exact registration before separate execution approval. Controlled extension accuracy acceptance and real-stack workflows remain open.

No native compilation/loading/execution, new host sampling, receipt activation, OS/app/service change, commit or push occurred. Solo, no subagents. New source/audit/shared docs remain uncommitted. Claim released.
