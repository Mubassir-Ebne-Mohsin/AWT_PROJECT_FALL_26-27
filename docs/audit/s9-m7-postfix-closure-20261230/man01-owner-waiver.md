# Region Lab | Post-Fix `MAN-01` Owner Waiver Worksheet — 2026-12-30

- **Disposition:** **`WAIVED_BY_OWNER`** (live human Narrator/NVDA audio check explicitly waived by owner; **NO** human screen-reader audio observations were fabricated or inferred).
- **Owner Decision:** `"Proceed with option B"` (waive human `MAN-01` screen-reader audio check; close Stage 9 `M7-G4` as **`PASS_WITH_OWNER_WAIVER`**, isolated verification scope only, `productionCalibrated: false`).
- **Source & Verified Web Image:**
  - Clean root: `C:\Users\mubas\sf9-rc-b82381f-postfix-20261230` (`1,648` pins, `14` controls)
  - `sourceSha256`: `765b8fdf3836365f43393931bed90ab3f694e87db16643c546e46e5282bd033a`
  - `imageSourceSha256`: `cc39030cb105b2d9d6516bb6e741d0bea008a65558fc2f026b300e461e3b2c17`
  - Verified `web` image ID (`INV-04 V8`): `sha256:532791e5110818522c086b2ab1c93fad5110eff581c9a8aeffdbde139c689c43`
  - Rehearsal (`INV-05 V16`): `8358520c8ac4e162f132fe12cf4b687027e2d3a43d63504744b94d29c0c4ebed` (`19/19` PASS)
  - Prior original worksheet `docs/audit/s9-m7-candidate-b82381f-20261230/manual-review.md` preserved untouched.

| Check | Automated / Local Evidence Completed | Live Narrator / NVDA Audio |
| --- | --- | --- |
| **1. Keyboard nav & accessible names** | `INV-02 R3` Phase B, Step 1 local browser (empty M3 section removed; Inspector `Tab` reachability at `1280×800` and `888×807`), unit tests (`region-lab-m2-editor`, `region-lab-inspector-scroll`) | `WAIVED_BY_OWNER` |
| **2. V2 create/upgrade, traversal, run & cancel** | `INV-05 V16` `real-auth-region-v2-browser` (`0` page errors), Step 1 V2 upgrade/save/Policies (V2), `INV-02 R3` Phase A (`0` rerenders, `1` undo, `0` sim requests) | `WAIVED_BY_OWNER` |
| **3. States, errors & comparison wording** | `INV-02 R3` Phase B (`7/7` UI states), `region-lab-run-compare-and-focus.test.cjs` (`MAN-01-DEFECT-3`, `4/4` mutations), Step 1 baseline-only compare & invalid UUID (`0` raw JSON/internal codes) | `WAIVED_BY_OWNER` |
| **4. Results, charts, non-color cues & units** | `INV-02 R3` Phase B (`nonColorVerdictBadgesVerified`, `topologyResultLinkageVerified`, `recordedVsDerivedDistinctionVerified`), `INV-05 V16` JSON/PDF exports | `WAIVED_BY_OWNER` |
| **5. Light/dark, narrow, 200% zoom, reduced motion** | `INV-02 R3` Phase B (`6/6` viewports `1440×900`, `768×1024`, `390×844`, `reducedMotion: true`, `0` overflow), Step 1 `640×400` 200% zoom equivalent (`0` overflow) | `WAIVED_BY_OWNER` |
| **6. Back/Forward focus & unsaved changes** | `region-lab-run-compare-and-focus.test.cjs` (`AppShell` `pathname` + `popstate` → `#main`), Step 1 Back/Forward (`MAIN#main`) & discard flow, `INV-02 R3` Phase B traversal | `WAIVED_BY_OWNER` |

**Note:** `humanScreenReaderAudioPerformed: false`, `fabricatedObservations: false`. If public deployment or formal WCAG screen-reader certification is ever requested later, perform a live human Narrator/NVDA walkthrough first.
