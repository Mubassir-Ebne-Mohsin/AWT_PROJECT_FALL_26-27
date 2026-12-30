# W4 consumed Build evidence review

Verdict: resource-stopped after successful preparation; no qualified build. Do not retry the consumed W4 run.

All 18 sealed evidence hashes independently match. The source-pinned preparationMemory validator accepts the helper's start/exit, PID/parent binding, ordered metadata/verification/copy checkpoints and terminal completion, with matching summary count/bytes. Preparation completed in 12,763.7955 ms, with 34 records, minimum available RAM 2153.703125 MiB and sampled helper RSS peak 138.265625 MiB. This verifies progress past the W3 preparation-stage failure; it does not establish a matched before/after memory reduction.

The actual Next.js 16.4.6 Turbopack compiler started as PID19512, parent14060. Its log entered optimized production compilation; stderr is empty. Three compiler samples recorded sampled RSS up to381.171875MiB; their minimum available RAM was2060.921875MiB. The parent then recorded1953.33203125MiB available at14121.1485ms, below unchanged2048MiB, and set the resource-stop sentinel. These samples have different timestamps and must not be combined into a simultaneous process-tree total. There is no complete compiler peak or precise attribution of every host-memory change.

Saved native cleanup proof: root14060 exit125 after termination, rootExited:true, activeProcesses:0, verified:true, hostDescendantsVerifiedEmpty:true. No completed build exists; rehearsal stays inactive and live calls remain disabled. Failed evidence, source and passing R5 evidence remain unchanged. The supplemental JSON is outside the sealed run.

Next engineering work: inspect compiler startup and memory configuration and evaluate a separately reviewed lower-memory build strategy offline before proposing another attempt. Do not simply repeat this screen, lower the RAM floor, omit safety observers, disable type checking or treat increased pagefile capacity as available physical RAM. No new packet or execution is authorized by this review. AI Investigation remains incomplete.
