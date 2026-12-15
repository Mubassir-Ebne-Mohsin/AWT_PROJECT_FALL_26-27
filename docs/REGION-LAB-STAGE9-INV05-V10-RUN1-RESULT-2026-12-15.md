# Stage 9 M7 — INV-05 V10 Run 1 Saved-Evidence Audit (`FAILED_BROWSER_RIGHT_SCENARIO_EXACT_LABEL_TIMEOUT`)

**Date:** 2026-12-15  
**Scope:** Independent read-only saved-evidence audit & preservation of consumed failed `INV-05 V10` (`s9-m7-rehearsal-20261215-run1`)  
**Verdict:** `FAILED_BROWSER_RIGHT_SCENARIO_EXACT_LABEL_TIMEOUT` (attempt consumed; preserved untouched; zero retry)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Execution & Fail-Closed Summary

- **Packet:** `docs/audit/s9-m7-inv05-v10-20261215/release-packet.proposed.json` (`25d619b35d78c6608da0a422c9107243ea72b2910469c4ad9591d76cace7e973`)
- **Consumption Marker:** `invocation-consumed.json` (`consumed: true`; single attempt consumed)
- **Workload Result (`workload-result.json`):** `9` checks passed (`6/6` `start-and-tls` + `3/3` `migrate-populated`), `status: FAILED_OR_INCOMPLETE`, `reason: REHEARSAL_PHASE_FAILED:browser`, `failureCode: TimeoutError`, `resourcesClean: true`
- **Strict Verifier (`rehearse-release.cjs --verify-saved`):** **FAILS CLOSED** (`exit 2`, `INV05_SAVED_VERIFICATION_FAILED`)
- **Saved Audit Artifacts:**
  - `docs/audit/s9-m7-inv05-v10-run1-result-20261215/result-verification.json`
  - `docs/audit/s9-m7-inv05-v10-run1-result-20261215/artifact-inventory.json` (`140c84bf4d5b520cd57afb47f0b4cb16ec17848d66e9408110e29ce8165578cb`, `109` preserved files)

## 2. What Passed Live & Clean Teardown

1. **Memory & Host Safety (`inv05-host-result.json`):** `20` samples (`2,142 MiB` preflight -> `725 MiB` min during live Chrome + 5 containers, above the `512 MiB` mid-run floor, `12` CPUs, AC `Online`); `2/2` native Job trees clean (`hostDescendantsVerifiedEmpty: true`, `cleanupErrors: []`).
2. **Owned Docker & Port Teardown (`external-cleanup.json`):** `ownedContainers: 0`, `ownedVolumes: 0`, `ownedNetworks: 0`, `portsFree: true`, `errors: []`.
3. **Phase 1 `start-and-tls` (`6/6` PASS, `tls-and-proxy.json`):** `https-trusted-ca`, `https-untrusted-ca-rejected`, `pg-tls-trusted`, `pg-tls-untrusted-rejected`, `pg-tls-hostname-rejected`, `proxy-csrf-and-forwarding`.
4. **Phase 2 `migrate-populated` (`3/3` PASS, `migration-and-roles.json`):** `least-privilege`, `populated-prior-schema-migration`, `populated-rollback-refused` (including live `region-worker` boot with quoted `tmpfs`).
5. **Phase 3 `browser` (up to line 32 PASS):** Real HTTPS Chrome login, `/dashboard`, `/region-lab/experiments`, experiment creation, V2 upgrade/save/reload, **2 completed OS-contained `region-worker` V2 runs**, `region-run.json` (`44,385 bytes`, `format: stressforge-region-export-v2`, `schemaVersion: 2`), and `region-run.pdf` (`7,605 bytes`, `%PDF-`).

## 3. Exact 1-Argument Root Cause (Zero Image Rebuild Required)

- In `deploy/stage9/rehearsal-browser.cjs:32`:
  ```js
  await page.getByLabel('Right scenario',{exact:true}).selectOption('baseline');
  ```
- In `web/src/components/region-lab/region-lab.tsx:2121-2130`, `<label>Right scenario <select>...</select></label>` wraps `<select>` without `aria-label`, so Chromium/Playwright's W3C AccName algorithm computes accessible name `"Right scenario Outage"`. Passing `{ exact: true }` fails to match and hits Playwright's 30 s `TimeoutError`.
- Confirmed against existing Playwright tests in `web/tests/browser/region-lab.spec.ts:29,34`, which intentionally omit `{ exact: true }` (`page.getByLabel("Right scenario").selectOption("baseline")`).
- Every remaining selector in `rehearsal-browser.cjs` (`Compare saved results`, `Back to experiment`, `Run saved revision`, `Cancel run`, `cancelled`, `/dashboard` `Welcome`, `/designs/:id/edit` `Design name`) was verified against current web source.

## 4. Zero-Image-Rebuild Source-Only Fix Plan (`INV-05 V11`)

`deploy/stage9/rehearsal-browser.cjs` is outside `imageSourcePins` (`imageSourceHash: e42a2485...` unchanged — **zero image rebuilds**):

1. Remove `{ exact: true }` from `page.getByLabel('Right scenario')` in `deploy/stage9/rehearsal-browser.cjs:32` (matching `web/tests/browser/region-lab.spec.ts:29,34`).
2. Add a focused regression check in `deploy/stage9/live-adapters.test.cjs` confirming `rehearsal-browser.cjs` does not pass `{ exact: true }` to `getByLabel('Right scenario')`.
3. Run all offline `deploy/stage9/` unit, fault, and syntax checks, and bind fresh **inactive** `INV-05 V11` reusing the accepted `INV-04 V6` images for separate owner execution authorization.
