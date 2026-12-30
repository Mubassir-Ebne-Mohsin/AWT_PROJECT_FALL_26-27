# W8 consumed Build result — 2026-12-19

**Preparation passed; compiler stopped on a CSS-rule compatibility guard. Do not rerun the consumed attempt.**

All29sealed hashes match. Preparation PID6032 completed with exit0 and50samples; minimum available2255.83984375MiB, sampled peak RSS106.44921875MiB. Its progress records64344inventory targets,754snapshot files,53binding files,65152opens/65152closes,0active/pending hashes,0close failures and8allocated64KiB buffers. These are saved progress observations, not a complete allocation profile or proof of causal RSS savings.

Next16.4.6 entered Webpack configuration generation and then emitted DYNAMIC_CSS_CHAIN_UNSUPPORTED from frozen css-bridge.cjs:5. The bridge asserts Array.isArray(rule.use) on every matching nested CSS rule before identifying whether it is an actual CSS processing chain. Installed Next CSS rules legitimately use object-shaped error-loader/flight-loader entries and a string-shaped ignore-loader as well as array processing chains. Thus the assertion is stricter than the installed rule schema. A nested CSS error-loader object reproduces this exact assertion offline. The saved compiler error did not record the particular offending rule; its exact runtime identity remains unobserved.

Sampled RAM stayed above2048MiB across every saved role; minima: parent2252.29296875MiB, prepare2255.83984375MiB, compiler recordings2277.61328125MiB or higher. resource-stop.json says WORKER_ROOT_EXIT_FAILED, which follows the compiler failure and is not a RAM-floor code. The compiler root exited2. No successful build/typecheck/CSS parity claim follows.

Saved cleanup: native root15824 exited2, rootExitedtrue, activeProcesses0, verifiedtrue, hostDescendantsVerifiedEmptytrue, temporaryDataRemovedtrue. R5saved12checks pass. No build, native load, service, retry, source/gate edit, new packet, receipt activation, model call, commit or push occurred during this review.

Next source-only task: inspect/reproduce installed Next rule forms and implement an additive versioned CSS adapter that preserves known error/ignore/flight rules, modifies only verified actual CSS-loader processing chains, preserves removable metadata/importLoaders/execution order and rejects unknown dynamic forms. Add actual installed-rule fixtures, integration and deliberate-fault coverage before considering a fresh inactive packet. Do not blanket-remove the assertion or add a top-level CSS override, because that can disable Next built-in CSS processing.

W8 remains consumed; Rehearsal inactive; AI Investigation incomplete/live-off. Supplemental build-failure-review.json is outside the sealed run. Review/shared docs remain uncommitted. Claim released.
