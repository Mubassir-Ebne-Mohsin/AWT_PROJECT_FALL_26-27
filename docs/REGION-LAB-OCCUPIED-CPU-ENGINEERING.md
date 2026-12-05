# Occupied CPU engineering checkpoint

2026-11-29. Exact occupied-cpu-r1 proposal approved by owner; implemented sequentially with no subagents.

## Implemented

- New clock-injected trace fixture hook and synthetic mapper: calibration/region-lab/lib/occupied-cpu-r1.mjs. Exact session/root/job/resource/slot identity, finite chronological spans, single ownership, incomplete/foreign/duplicate/overlapping span refusal and unchanged sample/byte bounds. This hook is not wired into a physical acceptance fixture in this slice.
- New private strict input, explicit component-engine fork and regional entry under backend src/modules/region-lab/engine/occupied-cpu-*.ts. Whole occupied demand replaces CPU-only demand; resource release/FIFO wake precede downstream work; logical call/queue ACK lifetimes remain separate. Client complement formula unchanged. Physical/old-data fitting is refused; only synthetic engineering evidence is accepted.
- New standalone calibration/region-lab/occupied-cpu-engineering.mjs. Requires explicit --synthetic and a marked private compiled directory; --measure is rejected. No hosted import or public activation.
- Engineering approval receipt: calibration/region-lab/approval.occupied-cpu-r1.json. It grants no measurement authorization.

## Verification

155 tests pass:135 unchanged numerical checks,11 private engine checks and9 trace/mapping checks. Seven deliberate faults caught using in-memory source mutations. Separate scoped TypeScript, zero-warning existing lint rules and private typed build pass. Compiled runner returns2 synthetic successes, mean15.6099995ms and no remaining calls. These are not measured latency results. All94 registered source hashes and323 artifact byte hashes reverified; failed report, measurements and exact proposal unchanged.

The initial compilation/fixture/parser/fault-harness failures are retained in docs/audit/region-lab-calibration-2026-11-28/occupied-cpu-engineering-checks.json. Existing tracked tests were not modified. No user apps/services, database contents, environment files, old protocols, profiles, results or thresholds were changed. Registered dist was not rebuilt.

## Reproduce

From backend: node --max-old-space-size=256 node_modules/jest/bin/jest.js --config test/jest-occupied-regression.json --runInBand; node --max-old-space-size=320 node_modules/typescript/bin/tsc --project test/tsconfig.occupied-cpu.json; scoped lint config test/eslint.occupied.config.cjs. From repository: node --test calibration/region-lab/test/occupied-cpu-r1.test.mjs. Fault replay: node docs/audit/region-lab-calibration-2026-11-28/run-occupied-faults.cjs.

The private build directory is C:\Users\mubas\.codex\visualizations\2026\10\22\01a16359-aa40-7850-81b4-7b0b3f49cda9\occupied-cpu-build. Build with the scoped tsconfig overriding noEmit=false, outDir to that directory, rootDir=src, declaration=false and sourceMap=false; its occupied-cpu-build.json marker binds the proposal SHA. No global package install is required.

## Remaining

This verifies the CPU-occupancy engineering slice only. Its fixture hook still needs separately authorized physical campaign integration and fresh fitting lineage under a complete new protocol. PostgreSQL demand stability, stochastic cache/routing behavior, insufficient successful-sample evidence and saturation resolution remain unresolved Stage8 work. Next in sequence: prepare the prospective PostgreSQL representability investigation and method decision, then settle remaining evidence issues before proposing a full fresh-data calibration protocol. No measurements authorized; v4 remains FAIL and Stage8 incomplete. Drag-and-drop UI and release verification remain separate. All changes local/uncommitted.
