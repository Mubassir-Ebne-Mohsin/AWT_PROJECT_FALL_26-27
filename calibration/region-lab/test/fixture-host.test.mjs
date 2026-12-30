import test from "node:test";
import assert from "node:assert/strict";
import { FixtureProcess } from "../lib/fixture-host.mjs";
test("fixed fixture child rejects duplicate startup and closes all owned resources", async () => {
  const host = new FixtureProcess();
  try {
    const first = host.start({ family: "single", workMs: 0.05, smoke: true });
    const second = host.start({ family: "single", workMs: 0.05, smoke: true });
    const settled = await Promise.allSettled([first, second]);
    assert.equal(settled.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(settled.filter((r) => r.status === "rejected").length, 1);
  } finally {
    await host.stop();
  }
  assert.equal(host.closed, true);
});
test("stop arriving while fixture startup is pending does not leak its child", async () => {
  const host = new FixtureProcess();
  const start = host
    .start({ family: "single", workMs: 0.05, smoke: true })
    .catch(() => null);
  await host.stop();
  await start;
  assert.equal(host.closed, true);
});
