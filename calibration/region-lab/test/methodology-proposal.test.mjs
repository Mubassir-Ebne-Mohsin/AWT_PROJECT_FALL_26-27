import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  proposalObservationResidual as originalResidual,
  proposalSaturationReference as reference,
  proposalPairedArrivalPlan as plan,
} from "../lib/methodology-proposal.mjs";
import { loadProtocol } from "../lib/protocol.mjs";
let residual = originalResidual;
if (process.env.SF_S8_TEST_FAULT === "methodology-negative") {
  const source = fs.readFileSync(
    new URL("../lib/methodology-proposal.mjs", import.meta.url),
    "utf8",
  );
  let changed = source.replace(
    "if (residual < 0 || residual > 60000)",
    "if (residual > 60000)",
  );
  assert.notEqual(changed, source);
  changed = changed.replace(
    '"./collector.mjs"',
    JSON.stringify(new URL("../lib/collector.mjs", import.meta.url).href),
  );
  residual = (
    await import(
      "data:text/javascript;base64," + Buffer.from(changed).toString("base64")
    )
  ).proposalObservationResidual;
}
const envelope = () => ({
  clientRootId: 7,
  serverRootId: 7,
  clientStatus: "success",
  scheduledMs: 10,
  completedMs: 35,
  serverReceivedMs: 1000,
  serverPreEndMs: 1020,
});
test("nested envelope isolates outer observation duration without mixing clock origins", () => {
  assert.equal(residual(envelope()), 5);
  const s = envelope();
  s.serverReceivedMs += 100000;
  s.serverPreEndMs += 100000;
  assert.equal(residual(s), 5);
  s.completedMs += 100;
  s.serverPreEndMs += 100;
  assert.equal(residual(s), 5);
});
test("negative residuals and missing/inverted/mismatched traces refuse instead of being floored", () => {
  for (const edit of [
    { completedMs: 20 },
    { serverPreEndMs: 999 },
    { clientRootId: 8 },
    { clientStatus: "timeout" },
    { serverReceivedMs: NaN },
    { completedMs: 70000 },
  ])
    assert.throws(() => residual({ ...envelope(), ...edit }));
  const s = envelope();
  s.completedMs = 30;
  assert.equal(residual(s), 0);
});
test("shared saturation grid uses fresh resource means rather than nominal workMs or independent series scaling", () => {
  const f = { replicas: 1, slots: 2, workMs: 10 },
    r = reference("pool", f, { db: 20 });
  assert.equal(r.referenceRps, 100);
  assert.deepEqual(r.absoluteRps, [70, 80, 90, 100, 110.00000000000001, 120]);
  assert.equal(
    reference("pool", { ...f, workMs: 999 }, { db: 20 }).referenceRps,
    100,
  );
});
test("equal-weight replica reference is bounded by its slowest partition", () => {
  const r = reference(
    "replicas",
    { replicas: 2, slots: 1 },
    { "app-1": 10, "app-2": 20 },
  );
  assert.equal(r.referenceRps, 100);
  assert.equal(
    reference("single", { replicas: 1, slots: 1 }, { app: 10 }).referenceRps,
    100,
  );
});
test("invalid means and oversized references fail without clipping the ladder", () => {
  for (const db of [0, -1, NaN, Infinity, 60001, 0.0001])
    assert.throws(() => reference("pool", { replicas: 1, slots: 2 }, { db }));
  assert.throws(() =>
    reference("external", { replicas: 1, slots: 1 }, { db: 10 }),
  );
});
const cell = () => ({
  cellId: "new-heldout-seed1103",
  phase: "heldout",
  rps: 40,
  seed: 1103,
  timing: { warmupMs: 10000, durationMs: 30000 },
});
test("physical/model plan consumers receive identical stable immutable roots and hash", () => {
  const a = plan(cell()),
    b = plan(cell());
  assert.deepEqual(a, b);
  assert.ok(
    a.roots.every(
      (r, i) => r.id === i && r.scheduledMs >= 0 && r.scheduledMs < 40000,
    ),
  );
  assert.ok(
    Object.isFrozen(a) &&
      Object.isFrozen(a.roots) &&
      Object.isFrozen(a.roots[0]),
  );
  assert.notEqual(a.sha256, plan({ ...cell(), seed: 2207 }).sha256);
});
test("arrival plan rejects unknown configs and fixture budget exhaustion rather than thinning requests", () => {
  assert.throws(() => plan({ ...cell(), phase: "unknown" }));
  assert.throws(() => plan({ ...cell(), rps: Infinity }));
  assert.throws(
    () =>
      plan({
        ...cell(),
        rps: 20000,
        timing: { warmupMs: 0, durationMs: 10000 },
      }),
    /budget/i,
  );
});
test("v3 integration preserves accuracy/memory gates and requires separate execution approval", () => {
  const v2 = JSON.parse(
      fs.readFileSync(
        new URL("../protocol.v2.proposed.json", import.meta.url),
        "utf8",
      ),
    ),
    v3 = JSON.parse(
      fs.readFileSync(
        new URL("../protocol.v3.proposed.json", import.meta.url),
        "utf8",
      ),
    );
  assert.deepEqual(v3.rules, v2.rules);
  assert.deepEqual(v3.validity, v2.validity);
  assert.deepEqual(v3.timing, v2.timing);
  assert.equal(v3.matrix.acceptanceMatrix, 104);
  assert.equal(v3.operationalPilot.count, 8);
  assert.equal(v3.matrix.maximumTotalCells, 112);
  assert.ok(
    v3.repetitions.every(
      (seed) => ![11, 12, 101, 202, 303, 41, 43].includes(seed),
    ),
  );
  const loaded = loadProtocol(3);
  assert.ok(["deferred_by_owner", "explicitly_authorized"].includes(loaded.approval.measurementExecution));
  assert.deepEqual(loaded.protocol.saturation.repetitions, [1103,2207,3301]);
  assert.equal(loaded.protocolSha256, "a6faddb9cf4fce7962e6952b64d53091d5f26221b000ed3d7d54db8cc8902eb9");
});
