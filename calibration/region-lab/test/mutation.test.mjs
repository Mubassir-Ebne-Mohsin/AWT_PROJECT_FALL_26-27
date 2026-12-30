import test from "node:test";
import assert from "node:assert/strict";
import { loadProtocol, executionGate } from "../lib/protocol.mjs";
import { compareSaturation } from "../lib/analysis.mjs";
// Fault injection is confined to this test module; no production bypass flag exists.
test("mutation sentinel: owner-deferred execution never passes even with abundant RAM", () => {
  const { protocol, approval } = loadProtocol();
  const gate =
    process.env.SF_S8_TEST_FAULT === "deferral"
      ? () => ({ allowed: true, reasons: [] })
      : executionGate;
  assert.equal(
    gate(
      { ...approval, measurementExecution: "deferred_by_owner" },
      { availableMiB: 65536, logicalCpus: 64, acPower: true },
      protocol,
    ).allowed,
    false,
  );
});
test("mutation sentinel: overlapping coarse saturation brackets never prove fifteen-percent precision", () => {
  const compare =
    process.env.SF_S8_TEST_FAULT === "saturation"
      ? () => ({ status: "pass" })
      : compareSaturation;
  assert.equal(
    compare({ lowerRps: 90, upperRps: 110 }, { lowerRps: 90, upperRps: 110 })
      .status,
    "inconclusive",
  );
});
