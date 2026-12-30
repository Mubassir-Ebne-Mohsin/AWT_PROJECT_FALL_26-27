import { startFixture } from "./fixture.mjs";
let fixture = null,
  startup = null,
  closing = false;
async function teardown() {
  closing = true;
  const created = fixture ?? (startup ? await startup.catch(() => null) : null);
  if (created) await created.stop();
}
function reply(id, value) {
  return new Promise((resolve) => {
    if (!process.connected) return resolve();
    try {
      process.send({ id, ...value }, () => resolve());
    } catch {
      resolve();
    }
  });
}
process.on("message", async (message) => {
  if (!message || !Number.isSafeInteger(message.id)) return;
  try {
    if (message.command === "start") {
      if (fixture || startup || closing)
        throw Object.assign(new Error("FIXTURE_ALREADY_STARTED"), {
          code: "FIXTURE_ALREADY_STARTED",
        });
      // Reserve startup before awaiting so a second message cannot create another fixture.
      startup = startFixture(message.options);
      const made = await startup;
      if (closing || !process.connected) {
        await made.stop();
        throw new Error("FIXTURE_CLOSED_DURING_START");
      }
      fixture = made;
      await reply(message.id, {
        ok: true,
        value: { url: fixture.url, metadata: fixture.metadata },
      });
    } else if (message.command === "begin") {
      if (!fixture || closing) throw new Error("FIXTURE_NOT_AVAILABLE");
      await reply(message.id, { ok: true, value: await fixture.begin() });
    } else if (message.command === "metrics") {
      if (!fixture || closing) throw new Error("FIXTURE_NOT_AVAILABLE");
      const value = await fixture.metrics();
      if (Buffer.byteLength(JSON.stringify(value)) > 64 * 1024 * 1024)
        throw new Error("FIXTURE_METRICS_BYTE_BOUND");
      await reply(message.id, { ok: true, value });
    } else if (message.command === "stop") {
      await teardown();
      await reply(message.id, { ok: true, value: { stopped: true } });
      if (process.connected) process.disconnect();
    } else throw new Error("UNKNOWN_FIXED_FIXTURE_COMMAND");
  } catch (error) {
    await reply(message.id, {
      ok: false,
      error: /^[A-Z0-9_]+$/.test(error.code ?? "")
        ? error.code
        : "FIXTURE_COMMAND_FAILED",
    });
  }
});
process.once("disconnect", () => {
  teardown().catch(() => {
    process.exitCode = 1;
  });
});
