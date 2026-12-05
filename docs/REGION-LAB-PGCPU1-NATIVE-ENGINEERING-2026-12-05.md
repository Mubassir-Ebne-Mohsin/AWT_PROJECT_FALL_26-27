# PG-CPU1 ETW source and deferred replay — 2026-12-05

## Scope and current result

Owner approved engineering integration of proposal
`efae13cb84d92b6e1170c069b06151a5221b5da9e7d81378811fb5304885ddb3`
and explicitly prohibited subagents. Work was performed solo. This is a source
component checkpoint, **not completed live integration or physical qualification**.
M4 is active; Stage 8 remains incomplete. Last measured accuracy is unchanged:
29 passed, 9 failed, 4 inconclusive of 42. No physical attempt was consumed.

## Implemented additive files

- `calibration/region-lab/native/pgcpu1-win32-etw-v1.cs`: Windows x64 ETW
  controller/consumer and TDH property decoder for the installed kernel-process
  provider. Unique session GUID/name, explicit system-scope opt-in, owned root
  creation-time checks and unique child intents, process/image events, baseline
  snapshots, bounded event retention, separate OS thread IDs, final loss counters,
  consumer EOF/close and pending ownership reporting. No Main or automatic start.
- `calibration/region-lab/lib/pgcpu1-deferred-native-journal-v2.mjs`: readiness
  stays pending until stopped/consumed/closed trace proof and exact transcript
  hash reconcile. Scope, generation, unique session, process birth and original
  checkpoint boundaries remain bound; native delivery during final drain is
  retained. Missing/late/uncertain/lost/unbound evidence stays invalid. Worker
  aliases retain Node thread IDs rather than substituting OS event thread IDs.
- `calibration/region-lab/lib/pgcpu1-deferred-runtime-v2.mjs`: raw-frame replay,
  early JS/package timing checks, final native pin checks and reuse of the
  existing runtime semantic verifier through an explicit v1 projection. Original
  observations and their times remain in the v2 input; the projection is derived,
  with its own hash, not substituted for original evidence. Every observed DLL,
  including cleanup-only events outside checkpoint slices, must be pinned.
  Ordinary control tools have their own native-control inventory and separately
  verified full lifetimes; they are never relabeled as emergency controls.
- `calibration/region-lab/test/pgcpu1-deferred-native-v2.test.mjs`: 21 new
  engineering tests, including fourteen-observation reconciliation and an
  additional ordinary-control lifetime. All inputs are explicit fakes.

Native acquisition/decoding is implemented as library source. **A private native
host/transport and versioned live lifecycle/capture wiring are not implemented**.
The existing live factory/journal/capture sources remain frozen and unchanged.
The new pure reconciler is not automatically installed into the campaign.

## Verification and retained failures

- **54 related source tests passed**, including the 21 new tests, eight existing
  native-contract boundary tests, and existing live-producer/cluster tests.
- **12/12 syntax-valid actual JavaScript source mutations detected**. The cutoff
  mutant changes all guards in that one family and is explicitly marked as such.
  These checks do not mutate or execute the C# collector.
- Initial mutation run detected 11/12. The surviving sequence mutant was masked
  by a conflicting final-sequence count in the test. A new assertion supplies a
  matching claimed final sequence so the gap guard itself is tested; all twelve
  are then detected. Initial result and survivor output are retained.
- Three JavaScript syntax checks passed. C#5 x64 library compilation passed
  with warnings as errors. The DLL was produced only in the permitted staging
  directory; it was never loaded or executed, nor promoted as a frozen binary.
- Approved proposal and all five base source/contract pins remain byte-identical.
  The four new files match their staged verification inputs and are hash-listed.
- Solo source review corrected native startup/stop ownership races, pending
  handle cleanup, retained logger-name memory, successful-seal ownership checks,
  source faults omitted from seal proof, premature seals, early JS validation
  after exposure, cleanup-only DLL pins and omitted ordinary-control lifetimes.
  These are source corrections; native race/ABI/timing behavior remains untested.

## Native-source limits and remaining engineering work

The installed provider schema was queried read-only and saved; no event session
was opened. Provider GUID: 22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716; keywords process
0x10 and image 0x40; inspected event versions: start 0–4, exit 0–2, image 0.
Unknown schemas are faults rather than silently ignored owned evidence.

The source uses a system-wide provider and filters retained records to owned
roots/intents. Kernel buffers can still contain unrelated process metadata.
The collector therefore refuses startup without explicit system-scope opt-in;
**no such physical collection has been authorized**. Scope/privilege disclosure
and a separately approved exact execution package remain required. No global
privileges, user sessions, applications or services were changed.

Still required under the approved engineering scope:

1. Private permit-bound native host/transport, installed-schema validation and
   audited device-path mapping; obtain/verify a real parent-to-QPC clock anchor.
2. Versioned live lifecycle/runtime collector that supplies timely JS/package
   records, closes/seals the native source, and invokes this reconciler under
   the same original cleanup cutoff. Do not feed pending rows to the old factory.
3. Early pinned parent/worker loader bootstrap and private observation ports.
4. Integration/failure/cleanup tests and a separate implementation review, then
   fresh static/exposure inventories and a replacement exact execution package.
5. Only after separate physical authorization: test native ABI, source/consumer
   cleanup, event coverage, mapping uncertainty and overhead under unchanged gates.

An input's asserted ownership/readiness/seal does not establish OS provenance.
Every returned replay/consistency result explicitly keeps physicalOriginVerified,
physicalQualified, executionAuthorized and fittingAuthorized false. No workload,
RPS, numerical threshold, timeout or previously failed evidence was changed.
No trace, real worker, PostgreSQL, physical preflight, fitting, receipt activation,
commit or push occurred. All additions remain uncommitted. No independent
implementation review is claimed; no subagent was used.

## References and evidence

The implementation follows Microsoft's documented [ETW consumer lifecycle](https://learn.microsoft.com/en-us/windows/win32/etw/consuming-events)
and [EVENT_TRACE_LOGFILEW](https://learn.microsoft.com/en-us/windows/win32/api/evntrace/ns-evntrace-event_trace_logfilew).
A flush acknowledgement is not treated as this application's complete watermark.
Audit directory: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-native-engineering-20261205`.
