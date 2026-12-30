import test from "node:test";
import assert from "node:assert/strict";
import {
  empiricalProposal as actualEmpiricalProposal,
  sampleEmpiricalProposal,
} from "../lib/empirical-proposal.mjs";
// Test-only corruption demonstrates that tiny observations cannot be silently floored.
const empiricalProposal =
  process.env.SF_S8_TEST_FAULT === "empirical-floor"
    ? (values) => {
        const p = actualEmpiricalProposal(values);
        return { ...p, samplesMs: p.samplesMs.map((v) => Math.max(0.001, v)) };
      }
    : actualEmpiricalProposal;
const tiny = () =>
  Array.from({ length: 200 }, (_, i) => (i === 199 ? 0.07 : 0.0001));
test("proposal preserves tiny observations and extreme tails without clamping or CV clipping", () => {
  const values = tiny(),
    original = [...values],
    p = empiricalProposal(values);
  assert.deepEqual(values, original);
  assert.deepEqual(
    p.samplesMs,
    [...values].sort((a, b) => a - b),
  );
  assert.ok(p.coefficientOfVariation > 3);
  assert.ok(p.meanMs < 0.001);
  assert.equal(p.samplesMs.at(-1), 0.07);
  assert.equal(p.scope, "prototype-not-approved-or-integrated");
});
test("minimum and maximum sample counts are inclusive", () => {
  assert.equal(empiricalProposal(Array(200).fill(1)).sampleCount, 200);
  assert.equal(empiricalProposal(Array(10000).fill(1)).sampleCount, 10000);
  for (const n of [0, 199, 10001])
    assert.throws(() => empiricalProposal(Array(n).fill(1)), /COUNT/);
});
test("mixed unresolved zeros are retained and wholly unresolved stages refuse fitting", () => {
  const values = Array(200).fill(0);
  assert.throws(() => empiricalProposal(values), /ALL_ZERO/);
  values[199] = 0.0001;
  assert.equal(
    empiricalProposal(values).samplesMs.filter((v) => v === 0).length,
    199,
  );
});
test("negative nonfinite oversized and sparse observations are rejected rather than filtered", () => {
  for (const v of [-1, NaN, Infinity, 60000.1, undefined]) {
    const a = Array(200).fill(1);
    a[10] = v;
    assert.throws(() => empiricalProposal(a), /DOMAIN/);
  }
  const sparse = Array(200).fill(1);
  delete sparse[7];
  assert.throws(() => empiricalProposal(sparse), /DOMAIN/);
});
test("prototype is immutable and sample hash binds original order", () => {
  const a = tiny(),
    p = empiricalProposal(a);
  assert.ok(Object.isFrozen(p));
  assert.ok(Object.isFrozen(p.samplesMs));
  assert.throws(() => p.samplesMs.push(2));
  assert.notEqual(
    p.originalOrderSha256,
    empiricalProposal(a.toReversed()).originalOrderSha256,
  );
  assert.deepEqual(p.samplesMs, empiricalProposal(a.toReversed()).samplesMs);
});
test("seeded replay is stable and samples only retained observed values", () => {
  const p = empiricalProposal(Array.from({ length: 200 }, (_, i) => i / 10000));
  const first = Array.from({ length: 200 }, (_, i) =>
    sampleEmpiricalProposal(p, 11, "root", i),
  );
  assert.deepEqual(
    first,
    Array.from({ length: 200 }, (_, i) =>
      sampleEmpiricalProposal(p, 11, "root", i),
    ),
  );
  assert.notDeepEqual(
    first,
    Array.from({ length: 200 }, (_, i) =>
      sampleEmpiricalProposal(p, 12, "root", i),
    ),
  );
  assert.ok(first.every((v) => p.samplesMs.includes(v)));
});
test("zero and positive retained values both remain reachable without forced positive flooring", () => {
  const p = empiricalProposal(
    Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? 0 : 0.0002)),
  );
  const seen = new Set(
    Array.from({ length: 1000 }, (_, i) => sampleEmpiricalProposal(p, 101, i)),
  );
  assert.deepEqual([...seen].sort(), [0, 0.0002]);
});
test("invalid stream keys and prototype sizes are refused", () => {
  const p = empiricalProposal(tiny());
  for (const seed of [-1, 1.1, 4294967296, NaN])
    assert.throws(() => sampleEmpiricalProposal(p, seed), /STREAM/);
  assert.throws(() => sampleEmpiricalProposal(p, 11, NaN), /STREAM/);
  assert.throws(
    () => sampleEmpiricalProposal({ kind: p.kind, samplesMs: [] }, 1),
    /PROTOTYPE/,
  );
});
