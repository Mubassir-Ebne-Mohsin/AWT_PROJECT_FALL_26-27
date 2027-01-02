import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSimulation } from "../src/scoring.mjs";

const OK_VALIDATION = { ok: true, errors: [], warnings: [] };

test("Calibration 1 (DB read saturation): adding a cache beats brute-force 20x DB scaling", () => {
  const goal = { maxP95Ms: 180, maxUtilization: 0.75, maxErrorRate: 0 };

  const baseline = evaluateSimulation(
    {
      p95: 540,
      maxRho: 0.96,
      errorRate: 0.08,
      validation: OK_VALIDATION,
      nodes: [
        { id: "app", type: "app", servers: 2, rho: 0.55 },
        { id: "db", type: "db", servers: 1, rho: 0.96 },
      ],
    },
    goal,
  );

  const withCache = evaluateSimulation(
    {
      p95: 92,
      maxRho: 0.62,
      errorRate: 0,
      validation: OK_VALIDATION,
      nodes: [
        { id: "app", type: "app", servers: 2, rho: 0.55 },
        { id: "cache", type: "cache", servers: 1, rho: 0.62 },
        { id: "db", type: "db", servers: 1, rho: 0.28 },
      ],
    },
    goal,
    baseline,
  );

  const bruteForceDb = evaluateSimulation(
    {
      p95: 78,
      maxRho: 0.55,
      errorRate: 0,
      validation: OK_VALIDATION,
      nodes: [
        { id: "app", type: "app", servers: 2, rho: 0.55 },
        { id: "db", type: "db", servers: 20, rho: 0.05 },
      ],
    },
    goal,
    baseline,
  );

  assert.equal(baseline.feasible, false);
  assert.equal(withCache.feasible, true);
  assert.equal(bruteForceDb.feasible, true);
  assert.ok(withCache.rankScore < bruteForceDb.rankScore, "Adding a cache must outrank 20x DB over-provisioning");
});

test("Calibration 2 (Write burst): queue + worker buffering beats 30x synchronous app+DB scaling", () => {
  const goal = { maxP95Ms: 160, maxUtilization: 0.78, maxErrorRate: 0 };

  const withQueue = evaluateSimulation(
    {
      p95: 88,
      maxRho: 0.68,
      errorRate: 0,
      validation: OK_VALIDATION,
      nodes: [
        { id: "app", type: "app", servers: 2, rho: 0.52 },
        { id: "queue", type: "queue", servers: 1, rho: 0.45 },
        { id: "worker", type: "worker", servers: 2, rho: 0.68 },
        { id: "db", type: "db", servers: 1, rho: 0.61 },
      ],
    },
    goal,
  );

  const bruteForceSync = evaluateSimulation(
    {
      p95: 75,
      maxRho: 0.12,
      errorRate: 0,
      validation: OK_VALIDATION,
      nodes: [
        { id: "app", type: "app", servers: 15, rho: 0.08 },
        { id: "db", type: "db", servers: 15, rho: 0.07 },
      ],
    },
    goal,
  );

  assert.equal(withQueue.feasible, true);
  assert.equal(bruteForceSync.feasible, true);
  assert.ok(withQueue.rankScore < bruteForceSync.rankScore, "Queue + worker architecture must outrank 30-instance brute-force sync scaling");
});

test("Calibration 3 (App-tier overload): right-sized 4x app beats both failing 2x and over-provisioned 40x", () => {
  const goal = { maxP95Ms: 180, maxUtilization: 0.75, maxErrorRate: 0, maxTotalInstances: 10 };

  const underProvisioned = evaluateSimulation(
    {
      p95: 310,
      maxRho: 0.91,
      errorRate: 0.04,
      validation: OK_VALIDATION,
      nodes: [
        { id: "lb", type: "lb", servers: 1, rho: 0.4 },
        { id: "app", type: "app", servers: 2, rho: 0.91 },
      ],
    },
    goal,
  );

  const rightSized = evaluateSimulation(
    {
      p95: 118,
      maxRho: 0.64,
      errorRate: 0,
      validation: OK_VALIDATION,
      nodes: [
        { id: "lb", type: "lb", servers: 1, rho: 0.4 },
        { id: "app", type: "app", servers: 4, rho: 0.64 },
      ],
    },
    goal,
  );

  const overProvisioned = evaluateSimulation(
    {
      p95: 62,
      maxRho: 0.4,
      errorRate: 0,
      validation: OK_VALIDATION,
      nodes: [
        { id: "lb", type: "lb", servers: 1, rho: 0.4 },
        { id: "app", type: "app", servers: 40, rho: 0.06 },
      ],
    },
    goal,
  );

  assert.equal(underProvisioned.feasible, false);
  assert.equal(rightSized.feasible, true);
  assert.equal(overProvisioned.feasible, false, "Hard maxTotalInstances cap must reject 40x scaling");
  assert.ok(rightSized.rankScore < underProvisioned.rankScore);
  assert.ok(rightSized.rankScore < overProvisioned.rankScore);
});
