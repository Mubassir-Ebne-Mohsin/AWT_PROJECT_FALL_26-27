# Service-variability diagnostics R1

Additive source-only tooling for the saved `campaign-r2-20261225T094536Z` evidence. Historical runners, raw captures, reports, fits, seeds, safety gates, V5/V6 and Stage 8/9 evidence are not edited.

`cli.mjs --offline` reconstructs 108 per-cell/candidate/seed predictions through the existing pinned JavaScript V2 binding and adapter. It does not spawn workers, invoke native code, call providers or collect physical measurements. TypeScript is transpiled in memory by the existing allowlisted binding. Each reconstruction retains the full scenario, adapted-input hash, binding identity, complete engine result, metrics, fit/plan/capture hashes and source/method/input provenance. It is explicitly not an original campaign prediction capture. Errors are retained once without fallback or retry; an available but invalid result is retained as unverified. Filesystem/budget failures stop with partial evidence.

`retention.mjs` is the per-outcome retention interface. `uncertainty.mjs` implements bounded deterministic circular moving-root block resampling. `diagnostics.mjs` computes fitting-block stability and per-cell latency ranges, correlations, descriptive quarters and same-arrival FIFO arithmetic. All fixed block sizes (32, 128, 512 roots) are reported. Each eligible size uses 256 resamples; sizes with fewer than 8 nominal blocks are marked insufficient. Blocks are not separate acceptance samples. No best interval, relaxed gate or new acceptance decision is selected.

These post-hoc conditional percentile ranges have not been coverage-calibrated. Circular joins are artificial, block lengths are sensitivity parameters, host nonstationarity may remain, and fit/prediction uncertainty is not jointly propagated. Existing three physical repetitions and reused prediction seeds are not 54 independent prediction experiments. Do not interpret overlap with a range as passing a historical gate.

Inputs are frozen in `baseline.json`; this namespace's own method/source files are pinned in `source-pins.json`. Verification streams file SHA-256 using 64-KiB buffers. Work is sequential; use a 256-MiB Node old-space ceiling. Each engine call retains its original event/wall/heap/result limits, with no hook or budget overrides. New analysis artifacts have a separate 64-MiB cap in their own directory; the old campaign's artifact cap is unchanged.

Offline commands (no physical execution):

```text
node --test calibration/region-lab/pilots/service-variability-diagnostics-r1/diagnostics.test.mjs
node --max-old-space-size=256 calibration/region-lab/pilots/service-variability-diagnostics-r1/cli.mjs --offline
```

The analysis output is exclusively created at `docs/audit/region-lab-service-variability-diagnostics-r1/run1/`; reuse is refused. Preserve failed outputs; do not delete them to force reuse. The final artifact list includes byte hashes for the reconstructed predictions and diagnostics. Historical acceptance and production-calibration flags remain false.
