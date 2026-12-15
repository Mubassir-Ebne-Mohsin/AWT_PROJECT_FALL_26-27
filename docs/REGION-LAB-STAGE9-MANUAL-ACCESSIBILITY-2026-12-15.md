# MAN-01 manual accessibility check — NOT EXECUTED

Run after the real-auth HTTPS rehearsal. Record browser/OS/screen-reader versions, viewport/theme, observed results and any defects; never pre-mark a row passed.

- With Narrator or NVDA, navigate Region Lab using keyboard only. Confirm the page heading, navigation, component palette, canvas alternatives and selected-component properties have useful names.
- Create/open a V2 experiment. Traverse palette, canvas node list, property groups and edge controls; test keyboard placement/connection alternatives, undo/redo, save, run and cancellation. Verify focus remains visible and does not become trapped.
- Confirm dirty state, validation errors, loading, saved revision, queued/running/completed/failed/cancelled state and comparison incompatibility are announced without repeatedly reading the entire page.
- Open results, charts/tables, comparison and exports. Verify meaning is available without color and that each metric keeps its unit and recorded/derived distinction.
- Check light/dark and narrow layouts, zoom to 200%, reduced motion and touch alternatives. Confirm no clipped primary controls or horizontal page overflow.
- Navigate Back/Forward and leave with unsaved edits. Confirm focus restoration and the discard/keep choices are understandable.

Any failure remains open and must be corrected/rechecked. Automated INV-02 evidence complements this session; it does not replace it. Save the manual observation record with synthetic test data only. MAN-01 and Stage 9 remain incomplete until this evidence exists.
