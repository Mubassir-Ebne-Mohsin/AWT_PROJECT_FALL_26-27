# Approved PG-CPU1 coverage V2 — source implementation checkpoint

Owner approved engineering-only packet
5af3b8e3e4ac57a785b7bdd75b6af534ba5b94bb65facf5b48b3360a15a19947.
Approval is recorded separately in the audit; the exact proposal bytes remain
unchanged and no execution receipt was created. Work was solo, without subagents.
M4 ACTIVE; Stage 8 INCOMPLETE. No compilation or physical execution occurred.

## Implemented as additive V2 files

- `lib/pgcpu1-coverage-policy-v2.mjs`: genuine private base-plan association and exact
  revision pin; immutable build/catalog/policy hashes; optional preparation rules
  require exact image/file pins, build-requirement evidence, finite command lists
  and bounded helper instances. PostgreSQL and restricted-token re-exec images must
  match the base plan. A command processor is disabled unless explicitly declared
  as required; there is no arbitrary executable or shell invocation API.
- `lib/pgcpu1-descendants-v2.mjs`: preparation backends, explicitly required shell
  and initdb re-exec helpers reconcile through full birth/parent identity and the
  same containment domain, before traffic. Preparation roles are auxiliary
  native-control evidence and cannot replace the single principal postmaster.
  Unknown commands/images, extra helpers, late preparation, PID overlap, ambiguous
  ancestry, losses and accounting mismatches refuse consistency. Root-instance
  counts and the global image/event/byte/cutoff bounds remain enforced.
- `lib/pgcpu1-active-cap-proof-v2.mjs`: strict lifetime-total versus immutable-cap
  proof joins all declared child Jobs and the bootstrap Job, unchanged flags,
  limit-set counts, loss/audit coverage, exact raw accounting, broker identity,
  fenced final accounting and held/native broker exit before seal. Unknown outer
  Jobs, equality with the cap, resets, missing counters and observed violations
  cannot become a zero-violation proof. Notification silence is not a proof.
- `lib/pgcpu1-tdh-schema-v2.mjs`: finite pinned provider/event/version/opcode catalog,
  raw metadata fingerprint and exact property set, integer widths, UTF-16 data,
  QPC and build checks. A parent birth can be explicitly read from a declared
  property or bound through exactly one retained conservative lifetime interval.
  There is no guessed parent property, PID-only fallback or post-exit PID query.
  Decoded records, private catalogs and parent joins remain metadata-only.
- `native/pgcpu1-acquisition-kernel-v2.cs`: versioned namespace and 1,024-process
  owned child Job cap, fixing the V1 initdb one-process incompatibility in the new
  source. Root-profile instance constraints are separate and unchanged.
- `native/pgcpu1-acquisition-private-host-v2.cs`: V2 revision/policy hash binding,
  1,025 bootstrap cap, and refusal of unknown pre-existing outer Jobs.
- `native/pgcpu1-tdh-property-reader-v2.cs`: bounded metadata and named scalar TDH
  reads from a borrowed callback record, exact metadata pin, retained metadata and
  copied property bytes; no Main, session start, PID reopening or guessed fields.

TDH sizing/reading follows the documented two-call size/value pattern:
[TdhGetPropertySize](https://learn.microsoft.com/en-us/windows/win32/api/tdh/nf-tdh-tdhgetpropertysize),
[TdhGetProperty](https://learn.microsoft.com/en-us/windows/win32/api/tdh/nf-tdh-tdhgetproperty).
The new C# files are UNCOMPILED and have not loaded any native DLL.

## Verification

53 new offline checks pass: 51 JavaScript policy/graph/proof/decoder checks and two
native TEXT guards. Combined with the unchanged prior 117 checks, 170 pass, run
sequentially across test files to limit memory. Fifteen syntax-valid JavaScript
source faults are detected by assertion failures in healthy mirrors. Three native
TEXT mutations are detected separately; no C# syntax, ABI or runtime claim is made.
Eight new JavaScript files pass syntax checks. Initial green 47-case run, expanded
53-case run, fault variants/logs and repository results are retained.

All 68 proposal input pins, approved proposal bytes, base method and unchanged
acceptance values remain identical. No existing test, frozen source or default
entrypoint was edited. Eleven additive source/test/tool files, this report,
audit/shared-document changes remain uncommitted. No independent review claimed.

Audit: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-coverage-v2-20261205/`.
It includes the exact engineering approval, source inventory, initial/final test
logs, source fault evidence and explicit no-execution summary.

## Remaining boundary

This is a source validation checkpoint, not a physically qualified native backend.
Every successful proof retains complete:false, nativePending:true and
physicalQualified:false; none grants execution authority. Schemas in the tests are
explicitly synthetic. No real Windows schema catalog, build-required preparation
command set or file/device alias registry was discovered or qualified by the tests.

The V2 reader is not yet connected to a running observer callback, and live V2
pipe/provider routing is not switched. The host must still emit actual immutable
limit snapshots/history, raw Job accounting and final broker exit evidence; the
proof validator does not synthesize these. Raw evidence projection and full DLL
lifetime replay also remain pending. The existing V1 live provider intentionally
continues refusing missing limit evidence.

Next: wire the V2 policy/TDH reader/limit snapshots into the private capture and
provider paths, including failure cleanup and emergency/safety routing; test and
review those connections. Then refresh complete source/native/runtime inventories,
exposure audit and exact inactive qualification package. Applicable build/freeze
and physical-run authorization remain separate and have NOT been granted.

No native build/host/broker, calibration Worker, PostgreSQL/SQL, trace, preflight,
receipt activation, fitting, measurement, commit or push occurred. Zero physical
attempts consumed. Measured accuracy remains 29 passed / 9 failed / 4 inconclusive
of 42. The original workload, resource gates and accuracy tolerances remain intact.
