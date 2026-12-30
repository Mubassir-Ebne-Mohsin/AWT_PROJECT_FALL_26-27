# Memory attribution capture — verified result

2026-12-13, Asia/Dhaka. M4 ACTIVE; Stage9 INCOMPLETE.

Verified both saved output hashes, all7 real-host rows, monotonic actual/query times, all reported counter extrema, flags, wait totals and top-process rankings independently from the NDJSON. All357 workload packet pins and 22 attribution preparation/evidence hashes remain unchanged.

Available RAM stayed2593.95703125–2609.9765625MiB (range16.01953125MiB), minimum1057.95703125MiB above the1536 engineering stop and545.95703125MiB above the existing2048 qualification gate. This is1872.13671875MiB more than the earlier721.8203125MiB prelaunch sample. CPU maximum12%, sampled page-input maximum60/s and page-output0/s; capture observer WS peak112.75MiB. These observations support a quiet baseline during this interval only, not workload eligibility or future capacity guarantees.

Largest observed process working sets: Memory Compression348.906MiB; MsMpEng347.328MiB; explorer147.633MiB; SearchHost124.953MiB; observer powershell112.75MiB; two msedgewebview2 processes109.445/104.379MiB; WindowsTerminal102.328MiB; CrossDeviceService97.219MiB; StartMenuExperienceHost93.602MiB. The list gives no clear single large optional application to close. It does not establish which host activity caused the prior RAM decline; that failed prelaunch had no comparable top-process capture. PID/name groups are observational, may be reused, include shared pages and cannot be summed as unique physical memory.

No workload startup/peak was measured. Do not disable system/security processes or infer a lower qualification threshold from these idle samples. A fresh, separately registered and authorized two-probe engineering diagnostic under comparable standalone conditions is the next useful experiment; preserve the prior spent registration and keep all safety stops/native sources unchanged. A fresh registration must bind its own new run/profile paths/nonces, packet and receipt; no reuse of the spent launcher. No further idle capture is required now.

No fresh registration/receipt activation, workload, live sample, native operation, gate change, commit or push occurred in this review. Source/docs remain uncommitted. Saved review: docs/audit/s9-m4-memory-attribution-review-20261213/analysis.json and artifact-inventory.json. Claim released.
