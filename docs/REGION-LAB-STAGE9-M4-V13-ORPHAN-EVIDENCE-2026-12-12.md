# Stage 9 M4 V13 orphan evidence correction

V13 binds the orphan case to one captured intermediate-close message and binds every saved snapshot timestamp and body to its corresponding native reply. The replay requires a snapshot showing a surviving descendant after that close. It uses native frame sequence to resolve cases where multiple frames share a parent callback timestamp.

Four initial rejection assertions failed against the original behavior. The five new checks now pass, covering a valid serialized capture, missing close evidence, an altered close timestamp, a shifted snapshot timestamp, and a genuine close without evidence of a later surviving descendant. The combined suite passed 303/303 tests and detected all 11 deliberate source faults. All 19 V13 JavaScript files passed syntax checks, and the PowerShell launcher parsed successfully.

The refreshed proposal contains 14 cases, 203 file pins, and 18 runtime modules. All 182 V12 pins, 13 preparation artifact hashes, and three review artifact hashes verified. Comparison with V12 confirmed the same cases, rules, limits, containment policy, and binary pins.

- Packet SHA-256 `0c1094bff2780fa8e4806511917d23c934fc09ea2b894757d0d7c9e726601fcd`
- Activation plan SHA-256 `e32ef4cdd35295ffbcfaa730910857eee1b4da06dba9fb885ac32b62924cec0d`
- Run ID `s9-m4-workload-v13-20261212-screen1`

The receipt is inactive and the physical attempt is unused. This evidence covers source behavior with offline fixtures. M4 remains active and Stage 9 remains incomplete. The next checkpoint is review of the refreshed V13 package before any physical-run authorization.

The 19 additive V13 sources/tests/tools, the proposal and audit, and the shared status updates are uncommitted. The correction claim is released.
