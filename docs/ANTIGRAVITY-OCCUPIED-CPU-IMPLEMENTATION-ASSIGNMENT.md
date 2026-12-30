# Antigravity implementation assignment: private occupied-CPU runtime correction

2026-11-30. Owner requested Antigravity implementation alongside Codex. This task authorizes an isolated synthetic engineering candidate and new tests, not a physical integration or model-method revision. Begin only when the owner relays this assignment; no Antigravity process was started by Codex.

Repository: C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE

## Before editing

Read AGENTS.md, newest PROJECT-STATE.md/HANDOFF-LOG.md entries and Active claims. Read occupied-CPU proposal/engineering guide and the archived audit antigravity-occupied-cpu-review.txt. Confirm baseline hashes against antigravity-occupied-cpu-assignment-baseline.json. If old files differ, report the difference and do not overwrite them. Codex owns timing-r1/timer-feasibility/pg-stability work and shared state documents. No branch switching or worktree reset.

Your reserved write scope is ONLY these NEW paths, all relative to repository:

1. nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/occupied-cpu-review-v2/**
2. nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/**
3. docs/audit/occupied-cpu-review-v2/**

Do not overwrite any pre-existing file in those paths; if another agent has created a file, report and coordinate before editing. No edits to old modules/tests, package manifests, installed dependencies, registered dist, shared docs or any file outside this allowlist.

## Concrete implementation

Create a versioned private fork of occupied-cpu-component-engine.ts inside your new source folder, plus a private entry derived from occupied-cpu-engine.ts pointing to that fork. Existing immutable shared helpers and synthetic input parser may be imported read-only. Give candidate exports/model version a distinct private name. Do not wire candidate into hosted API/worker/CLI or old engineering runner.

Fix the confirmed end-of-drain utilization bug: outstanding calls count clipped busy time only while they still own a slot. Released CPU calls waiting on children must not add service time again. Blocking/unaffected nodes that still own their slots retain their existing accounting. Preserve FIFO, release-before-children, client timeout semantics, budgets, ownership checks and existing input refusal rules. Confirm behavior with numerical tests, not just a one-line patch.

## Required tests, all NEW

- Reproduce original drain-cutoff failure with released CPU calls still awaiting slow children. Show original private engine fails the regression; candidate reports correct app utilization and remaining work without Invalid utilization.
- Equivalent queue-worker/slow-ACK cutoff test with exact expected worker utilization.
- Outage after CPU release while calls await children; verify no double release and exact counters/utilization.
- Child queue-full or unavailable after early release; exact successes/failures and occupancy.
- Mid-simulation cancellation after work exists, not only pre-aborted signal.
- Deadline during client observation delay: deadline failure plus physical-work/return diagnostics, no invented successful client samples.
- Replicas: both occupied bindings release before downstream work; correct per-node occupancy and slot bounds.
- External/quota: rejected requests do not occupy external slots; admitted requests use occupied demand.
- Failover: both occupied bindings, outage/fallback and separate proxy/observation delays without double counting.

Use each setup only after checking actual parser constraints, model semantics and time units; do not blindly copy numerical expectations from the audit. Existing tests may be executed unchanged but never edited or weakened. If the test callback needed for mid-run cancellation is unsupported, document the precise limitation and propose a synthetic-only test seam confined to your candidate, not a frozen-engine change.

## Deliberate fault verification

In disposable in-memory or isolated temporary copies, restore the drain bug and at least two other relevant ownership/order defects. Each targeted new test must fail for the intended assertion. Save test names, failing assertions and exit statuses; compile/import errors are not accepted as mutation detection. Originals remain byte-identical. Save one reproducible runner that generates the entire new audit from executed checks without hand-added success fields.

## Resource-conscious checks

Only focused synthetic tests, scoped type checking and scoped lint. One process at a time; Jest --runInBand, Node old-space cap no higher than320MiB. No concurrent build/full-suite/browser/benchmark/measurement jobs. Capture results and initial failures. Use test-specific Jest transform/config inside your new test folder if needed; avoid a project-wide discovery/build that includes new work by Codex. Do not build into existing dist or another agent's private build directory.

## Explicit exclusions

Do not implement physical trace hooks, change clock coordinates, alter failover fitting-resource scope, canonicalize hash contracts, change clientComplement or activate physical fitting. These require separate method/provenance review. Current mapper is explicitly synthetic-only and full-family scope is part of that contract; future integration limitations are not automatically current runtime defects.

Do not assert a per-worker performance.timeOrigin reset as proven. Official Node perf_hooks documentation defines timeOrigin relative to process start. Reconcile the runtime/source evidence and distinguish worker threads, forked processes and fixture-relative begin offsets. No live clock/timing experiment is authorized in this task.

Never read .env, run SQL, use AI/provider APIs, install packages, start/stop owner services, change OS settings, run physical probes, change protocols/receipts/profile hashes, edit saved evidence, commit, push or merge. Never change the approved timing or accuracy thresholds. Do not claim Stage8 complete.

## Coordination and handoff

Check your reserved claim before editing. Leave your scope reserved while working; do not edit the shared documents concurrently. Write your task-local handoff at docs/audit/occupied-cpu-review-v2/HANDOFF.md; return it in chat. Codex will incorporate status, evidence and claim release into shared docs after review. This is a coordination routing arrangement, not permission to skip auditability.

Return: files created and SHA256s; reproduction commands; tests/types/lint/mutations with actual outcomes; retained initial failures; baseline-hash preservation checks; findings deferred beyond scope; any incomplete item. No opaque success claims. Stop for coordinator review once the candidate and focused verification are ready. User will paste your handoff to Codex. This assignment does not authorize the separate full acceptance campaign.
