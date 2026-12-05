# Stage 8 implementation takeover: Antigravity

2026-11-30. Owner instruction: Antigravity takes over remaining Stage8 implementation through completion; Codex analyzes its outputs. This supersedes the earlier Antigravity CPU-only reservation and Codex implementation ownership. No agent was launched automatically; owner must relay this document to Antigravity.

Repository: C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE
Current known HEAD: f22701d; heavily dirty/uncommitted working tree. Verify current HEAD/status before work. Never reset or revert unrelated changes.

## Ownership and coordination

Antigravity is the sole Stage8 implementer. Codex is reviewer, not a concurrent editor. Antigravity now owns Stage8 claims and routine shared PROJECT-STATE/HANDOFF-LOG/STRESSFORGE-PROGRESS-REPORT updates. Earlier task instructions routing all shared writes through Codex are superseded by this owner-requested takeover. Maintain claims before edits and release at checkpoints. Codex will avoid shared writes while your implementation claim is active; submit a handoff and release relevant claims when ready for review. The owner relays outputs between agents; do not assume an automatic coordination channel.

Do one coherent task at a time, continue independently through currently authorized engineering. Do not ask again for engineering work already covered by the exact timing packet. Do not interpret takeover/completion as blanket approval to change pre-registered methods, run a new measured campaign or commit/push. Required exact-method and separate measurement approvals remain binding.

## Read first, in order

1. AGENTS.md and docs/PROJECT-STATE.md, especially newest entries/Active claims; newest docs/HANDOFF-LOG.md entries.
2. docs/REGION-LAB-TIMING-FEASIBILITY-R1.md and calibration/region-lab/timing-feasibility-r1.proposed.json.
3. docs/REGION-LAB-TIMING-R1-CORE-ENGINEERING.md and docs/REGION-LAB-TIMING-R1-HOST-SAMPLER.md.
4. docs/REGION-LAB-OCCUPIED-CPU-V2-COORDINATOR-REVIEW.md and docs/audit/occupied-cpu-review-v2/HANDOFF.md.
5. docs/REGION-LAB-POSTGRES-FIRST-RUN-DIAGNOSIS.md, docs/REGION-LAB-POSTGRES-CORRECTION-V2-REVIEW.md and docs/REGION-LAB-V4-DIAGNOSIS.md.
6. docs/REGION-LAB-CALIBRATION.md, original parent protocols/receipts and applicable next-correction scope documents. Newest approved evidence supersedes older provisional status, not immutable failed evidence.

## Completed engineering to reuse without overstating

Timing-r1 exact packet SHA256 d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a is approved for ENGINEERING ONLY. Receipt approval.timing-feasibility-r1.json has measurement deferred and0 attempts. No physical timing run exists.

- timing-r1-core.mjs and timing-r1-timers.mjs: fixed9 paired seed9103 plans, strict permissions/resource gates, traced checked deadlines,128 rearm cap and dispatch-only analysis.16 tests/5 intended faults verified.
- timing-r1-host-sampler.mjs: injected-only host/owned-query adapter; no native containment backend. Combined34 tests (16 core+18 sampler),6 intended sampler faults verified. Constructor intentionally refuses physical/default mode before effects. Do not remove that protection in-place; version and guard any native integration explicitly.
- Approved nine-cell screen is151s scheduled, paired40/80/220rps, baseline/common monitor versus added parent monitor versus64-byte synthetic echo. Common resource cost must exist in all modes.5ms p99 on BOTH full and observation cohorts;50ms maximum,2048MiB before/1536MiB during,4 CPUs and declared power/freshness safeguards unchanged.
- Two original PostgreSQL timing bugs plus early timeout/drain/timer overhead issues addressed in separate synthetic correction candidates. No valid full18-cell rerun has occurred.
- Your occupied-cpu-review-v2 private engine fixes end-of-drain released-slot double counting. Codex independently replayed10 new tests and accepted the narrow synthetic correction. Submitted evidence records11 original engine+9 trace+10 new tests,4 intended faults/types/lint clean. It is not physically integrated or hosted. Your old runner overwrites evidence; do not rerun it against the submitted verification-results.json. Use a new/exclusive output in the next version.

## Immutable failure evidence

V4 stage8-v4-20261129-125605:112 operationally valid collection cells;42 held-out comparisons29 pass/9 fail/4 inconclusive. Acceptance=false; productionCalibrated=false. Preserve all raw/predicted/fitted artifacts and registered sources; no old-data refit or favorable-seed selection.

PostgreSQL pg-stability-20261129-ready: one consumed authorized attempt.605 successful roots/queries; first cell invalid because49 early sends,605 acquisition timestamp double-sampling mismatches and14.7867ms p99 dispatch versus5ms gate.17 cells notExecuted. RAM was sufficient. All22 saved artifact hashes verify; never repair/relabel this run as passing or reuse its receipt/ledger.

Do not confuse independent pure timer screening with PostgreSQL stationarity or full simulator accuracy. UI drag/drop and Stage9 hosting/release checks are separate objectives, not substitutes for Stage8.

## Execute remaining sequence

A. Finish approved timing-probe engineering:
- Implement native owned-tree containment backend with fixed command, scrubbed environment, explicit handle ownership, descendant tracking/exit proof and bounded cleanup; never guess ownership from a PID or use global kills.
- Resource/echo workers and bounded typed RPC, exactly common instrumentation across modes; record actual capture/arm/callback/send/terminal times, origins and immutable outcomes.
- Whole-cell timer/root/lifecycle/resource validator: source drift, stale/missing/skipped/overlapping samples, late/foreign/duplicate replies, unresolved RPC/children and final raw byte/record limits. Dispatch-only summaries cannot supply missing validity evidence.
- Explicit source allowlist, exclusive plans/registration/output and consumption ledger, bounded campaign/CLI. Guard physical execution before side effects; retain all invalid/unexecuted cases.
- Reproducible focused tests/types/lint/fault checks. Synthetic process scopes are not OS containment proof. Clearly identify any native integration evidence still needed; timed physical probe remains separately authorized.
- Deliver one complete engineering checkpoint for owner/Codex review before requesting the exact measured attempt.

B. After separate owner authorization, execute the fixed timing screen once under unchanged gates. Keep invalid results; no automatic best-of retries. A valid timing-only failure continues only as declared in the approved packet. If operationally invalid, stop exactly as declared. Screen success is not full calibration.

C. Prepare corrected/versioned PostgreSQL diagnostic integration and reviewed source registration. Any changed method/protocol bytes require exact owner approval. Separately authorize/run18 cells; valid outcomes must establish demand representability before choosing a model correction. Preserve prior consumed run.

D. Occupied-CPU physical integration and remaining method issues:
- Keep the accepted slotOwned correction; instrument q/s/b/e/f/resource/slot/generation/session with a verified monotonic coordinate contract.
- Earlier per-worker timeOrigin-reset claim was retracted. Distinguish worker threads, forked processes and fixture-relative begin offsets; do not introduce clock arithmetic from assumption.
- Resolve per-resource fitting across separate failover sessions, clientComplement within-process durations/60000ms bound, zero-span tie handling, canonical/provenance hashes and measured-arrival eligibility through a reviewed versioned method. These are not already authorized physical-fitting changes under the synthetic CPU packet.
- Exclude warmup from fitting while validating complete span/slot evidence; no silent scope/sample relaxation. No physical fitter may consume old failed campaign data to generate acceptance claims.

E. Resolve cache/routing/deadline-cohort mismatch, insufficient successful latency samples under overload and saturation-bracket uncertainty. Keep failed/inconclusive cases and existing numerical tolerances. Document hypotheses versus directly verified causes. Prospective evidence/method design first when current data cannot answer a question.

F. Prepare a complete fresh acceptance protocol, exact owner approval, disjoint fitting/held-out inputs/seeds and frozen sources/profiles. Obtain separate owner authorization for the measured campaign. Run all required checks, retain failures and validate artifact hashes, cleanup/resource gates and all numerical agreement rules. Do not stop merely because execution succeeded: observed/predicted agreement must pass every required gate.

G. Final Stage8 dossier: full pass matrix/evidence links, reproduced fault checks, source/packet/fit/sample lineage, unresolved limitations, resources/cleanup evidence and formal mapping to every mandatory Stage8 criterion. Mark complete only when no mandatory item remains failed, inconclusive or missing. If a campaign fails, diagnose and plan prospective next steps under existing approval rules instead of changing a verdict.

## File and evidence boundaries

Create new versioned modules, tests, protocol proposals and private build outputs for revisions. Preserve every registered source and old audit hash; never overwrite historical raw files, profiles, receipts or result JSON. Prefer a fresh docs/audit/stage8-antigravity-takeover/<checkpoint-id>/ directory with exclusive writes for new evidence. Existing timing/core/sampler modules are reviewed evidence: preserve them or fork a version, not silently rewrite old candidates. Never modify old/frozen tests to pass; obtain owner approval if an existing test is objectively obsolete. New additive tests and intended-assertion mutations are expected.

No .env reads/values, credentials, provider/model calls, downloads/installs, paid services, destructive OS/process changes, database reset, user ports3000/5001 or owner containers, commits/push/merge/deployment unless separately explicitly authorized. Do not touch docs/audit/m2-profile-source.json, user screenshots, film, DESIGN.md, landing work or unrelated dirty files. Run checks sequentially with bounded heap; avoid concurrent memory-heavy builds/tests and keep exact physical RAM/power/CPU gates.

## Review output contract

At each completed coherent checkpoint return in chat:
- scope completed versus still pending; precise files and SHA256s;
- exact reproduction commands and immutable output paths;
- tests/counts/types/lint, intended mutation failures with assertions, initial failures/fixes;
- original/frozen source and artifact preservation checks;
- method/measurement authorization status and attempts consumed;
- resource/cleanup limitations, any plan deviation and next executable step.

Use machine-generated audits with asserted expected test counts and exclusive output paths; no hand-added success fields, exit-code-only mutation claims or overwrite-prone runners. When ready for Codex review, save a task-local handoff, release the reviewed scope and say which files are stable. Do not run further source modifications while that checkpoint is being reviewed. Codex can read/analyze your output; only the owner grants required new protocol/measurement approvals. No polling or review should alter evidence.
