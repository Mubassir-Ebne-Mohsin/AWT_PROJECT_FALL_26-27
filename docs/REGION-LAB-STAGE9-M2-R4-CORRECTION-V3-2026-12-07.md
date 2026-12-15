# Region Lab Stage 9 (`S9-M2`) — Versioned R4 Correction (V3 Addendum)

**Date:** 2026-12-07  
**Baseline:** `codex/phase2-contracts` @ `c82ce35`  
**Supersedes ONLY:** The R4 `computeMaxPoolVisits` helper shape in `docs/audit/region-lab-stage9-m2-contracts-v2-20261207/verify-m2-contracts-v2.mjs` (`0d5f0d6f...`).  
**Preserved Byte-for-Byte:**
- `docs/REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md` (`01863bd82a5d0d0e670b1d8343abbda896f1e2c08b03ca5a28936f9f5324eee9`) — R1, R2, R3, R5 already accepted source-only by Codex (`CODEX-STAGE9-M2-V2-REREVIEW-2026-12-07.md`).
- All 4 reviewed V1 contract/audit files (`bd54f439...`, `11bb381a...`, `fe23b640...`, `4347887b...`).
- All 4 reviewed V2 contract/audit files (`01863bd8...`, `8a7f84bf...`, `0d5f0d6f...`, `156e402f...`).
- All Codex review and re-review artifacts, all 59 prior source pins (`source-inventory.json`), and all 3 Stage 9 planning artifacts (`scope-revision-v2.json`).

**Status Boundaries:** Stage 8 remains **COMPLETE** for its frozen controlled local fixtures (`productionCalibrated: false`). **Stage 9 remains INCOMPLETE; `S9-M2` remains PARTIAL** pending Codex's narrow R4 re-review. No canvas implementation, numerical engine edits, native builds, services, databases, physical experiments, commits, or pushes occurred.

---

## 1. Root Cause of R4 P2 Finding

In `docs/CODEX-STAGE9-M2-V2-REREVIEW-2026-12-07.md`, Codex confirmed R1, R2, R3, and R5 pass source-only review and isolated one remaining P2 defect in the V2 admission helper:
- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/component-input.ts:66-75` and `region-policy.ts:161` define canonical normalized queue nodes with `maxDeliveryAttempts` (`int(1, 3)`) stored at **`node.properties.maxDeliveryAttempts`**.
- V2's isolated `computeMaxPoolVisits` mistakenly read top-level `n.maxDeliveryAttempts ?? 1`.
- Against Codex's canonical counterexample (`app -> p1 -> db`, `app -> queue(properties.maxDeliveryAttempts=3) -> worker -> p2 -> db`), V2 returned **`2`** pool visits instead of **`1 + 3 = 4`**.

---

## 2. Canonical R4 V3 Contract Rule & Validated Adapter

1. **Canonical Normalized Queue Consumption (`computeMaxPoolVisits(nodes, edges, entryIds)`):**
   - Consumes canonical normalized nodes matching `component-input.ts:66-75` and `region-policy.ts:153-166`:
     - If `node.type === "queue"`:
       - **Hard refusal of legacy top-level shape:** If `Object.hasOwn(node, "maxDeliveryAttempts")`, throw `LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN` (prevents helper-only drift from silently recurring).
       - Reads `raw = node.properties?.maxDeliveryAttempts`.
       - When `raw === undefined`, defaults to **`1`** (single delivery attempt).
       - When present, validates `Number.isSafeInteger(raw) && raw >= 1 && raw <= 3` (matching `component-input.ts:72`), otherwise throws `INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS`.
       - Multiplies downstream `poolVisits` by `attempts`: `v *= attempts`.
   - Exact DAG memoized recurrence (mirroring `region-policy.ts:153-166`):
     ```text
     visits(id) = (node.type === "connection_pool" ? 1 : 0) + sum(e.from === id: visits(e.to))
     if (node.type === "queue") visits(id) *= resolvedMaxDeliveryAttempts(node)
     ```
   - Nested queues compose multiplicatively along directed paths (`q1(3) -> w1 -> q2(2) -> w2 -> p2` yields `3 * 2 * 1 = 6`; plus direct `app -> p1` yields `1 + 6 = 7`).

2. **Explicit Validated Scenario-to-Normalized Adapter (`normalizeNodesForAdmission(graphNodes, profiles)`):**
   - Converts raw V2 scenario DTO nodes (`graph.nodes[]` + `profiles[]`) into canonical normalized nodes with resolved `node.properties` before invoking `computeMaxPoolVisits` / `estimateEventsV2`:
     - For `queue` nodes: resolves `(profileId, profileVersion)` in `profiles[]`, verifies `profile.component === "queue"` (`QUEUE_PROFILE_MISSING` / `QUEUE_PROFILE_COMPONENT_MISMATCH`), rejects any top-level `maxDeliveryAttempts` on the graph node, validates `profile.properties?.maxDeliveryAttempts` (`undefined -> 1`, else `int(1, 3)`), and emits canonical `{ id, type: "queue", properties: { maxDeliveryAttempts } }`.
     - For `connection_pool` nodes: resolves `(profileId, profileVersion)` in `profiles[]`, verifies `profile.component === "connection_pool"`, and emits canonical `{ id, type: "connection_pool", targetDbNodeId, properties }`.
     - Preserves unchanged hard limits (`36` nodes, `120` edges, `2,000,000` events, `90 KiB` scenario, `2 MiB` aggregate result).

---

## 3. Canonical-Shape Regressions & Mutation Proof (V3 Evidence)

Implemented in `docs/audit/region-lab-stage9-m2-contracts-v3-20261207/verify-m2-contracts-v3.mjs` against `r4-canonical-fixtures.json` (with full in-memory replay of all V2 checks and `applicationRuntimeTestsRun: 0`):
1. **Codex 4-visit counterexample (`R4_V3_1`):** `app -> p1 -> db`, `app -> q(properties.maxDeliveryAttempts=3) -> w -> p2 -> db` returns **`4`** (and feeds `4` into `estimateEventsV2`).
2. **Default delivery behavior (`R4_V3_2`, `R4_V3_3`):** explicit `properties.maxDeliveryAttempts = 1`, empty `properties: {}`, and omitted `properties` all return **`2`** (`1 + 1`).
3. **Nested queue multiplication (`R4_V3_4`):** `app -> p1 -> db` + `app -> q1(3) -> w1 -> q2(2) -> w2 -> p2 -> db` returns **`7`** (`1 + 3 * 2`); changing `q2` to `3` (`app -> p1` + `app -> q1(3) -> w1 -> q2(3) -> w2 -> p2`) returns **`10`** (`1 + 3 * 3`).
4. **Validated scenario-to-normalized adapter (`R4_V3_5`, `R4_V3_8`):** resolves raw `graph.nodes[]` + `profiles[]` into canonical normalized nodes yielding **`4`**, and rejects missing or component-mismatched queue profiles.
5. **Fail-closed shape & bounds guards (`R4_V3_6`, `R4_V3_7`):** rejects legacy top-level `node.maxDeliveryAttempts` (`LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN`) and out-of-range `0`/`4` values (`INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS`).
6. **Mutation proof (`r4MutationProof`):** Programmatically mutates `computeMaxPoolVisits` in an isolated VM copy back to V2's incorrect `n.maxDeliveryAttempts ?? 1` field access and proves the new canonical regressions **fail** (`actual: 2` vs `expected: 4` on the Codex counterexample; `actual: 2` vs `expected: 7` on nested queues).

---

## 4. Next Bounded Task

Return these exact V3 files and SHA-256 hashes for **Codex's narrow R4 re-review**. Do not mark the M2 contract baseline accepted or begin canvas / numerical implementation until Codex confirms R4 closure and the owner directs `S9-M2` Part 2.
