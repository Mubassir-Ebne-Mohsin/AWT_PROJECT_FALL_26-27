# Stage 9 browser functional check registration — 2026-12-09

Registered before running the new workflow spec. Isolated frontend: 127.0.0.1:3026, task-owned Next audit-dev output; no user service is changed. Chromium via installed Chrome, one worker, zero retries, no persisted authentication traces.

The workflow runs the actual rendered React editor against an isolated mocked API/auth fixture, so it establishes frontend behavior only. It does not establish production authentication, persistence, API security or measured simulation accuracy; those belong to the later real-stack rehearsal and controlled protocol.

Cases: desktop 1440×900 dark; mobile 390×844 light; tablet 768×1024 dark. Exercise pending DNS application/discard, save/reload of complete policy, explicit 409 recovery preserving local edits, edits made during a delayed reload, navigation denial, explicit discard, reduced-motion mode, named controls/keyboard Fit and page overflow. Every assertion must pass, no unhandled page exceptions, no hidden test retry. Save screenshots and JSON outcome records with the current spec/source hashes.

Performance acceptance remains separate. Before collecting frame/input timing, register representative and 36-node/120-edge valid graph fixtures, hardware/browser and fixed timing limits. Current observed available RAM (673 MiB) does not establish idle measurement headroom, so functional timing is not converted into a smoothness or 60 fps claim.

## Registered run 2 additions

Preserve the first three passing records and screenshots in the original directory. Run 2 writes to its own subdirectory and repeats all three original cases after M5 source changes, plus actual pointer drag (40 input samples, one undo action, final position and Undo restoration), palette collapse and keyboard width adjustment, native properties collapse, and actual touch taps for component addition. Every assertion must pass with zero retries and no unhandled page exception. These are functional invariants; no timing/60 fps claim is inferred.

## Run 3 fixture corrections

Run 2 retained three passes plus two test-fixture failures. Use the observed accessible node names (the canvas has no data-node-id attribute). Touch addition must first prove the unreachable-node Save rejection, then connect the added application from its existing route entry via touch controls before expecting Save enabled. Retain run 2 logs/screenshots/error context. Run 3 repeats all five registered journeys with zero automatic retries and records separate output. No product assertion is weakened.
