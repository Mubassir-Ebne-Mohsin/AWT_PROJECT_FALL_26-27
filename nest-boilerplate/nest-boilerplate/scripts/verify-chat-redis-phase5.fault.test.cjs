const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const { assertVerifiedContext } = require("./verify-chat-redis-phase5.cjs");

const REPO_ROOT = path.resolve(__dirname, "../../..");
const RUNNER_PS1 = path.join(REPO_ROOT, "scripts", "Run-Phase5RedisCheck.ps1");
const VERIFIER_JS = path.join(__dirname, "verify-chat-redis-phase5.cjs");

function createFakeHarness(scenario) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sf-p5-redis-fault-"));
  const logFile = path.join(dir, "calls.jsonl");
  const stateFile = path.join(dir, "state.json");
  fs.writeFileSync(stateFile, JSON.stringify({ removed: false, runId: null, containerId: "abcdef1234567890abcdef1234567890" }));

  const fakeDockerJs = path.join(dir, "fake-docker.cjs");
  fs.writeFileSync(fakeDockerJs, `
const fs = require("node:fs");
const args = process.argv.slice(2);
const scenario = ${JSON.stringify(scenario)};
const logFile = ${JSON.stringify(logFile)};
const stateFile = ${JSON.stringify(stateFile)};
fs.appendFileSync(logFile, JSON.stringify({ bin: "docker", args }) + "\\n");
const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));

if (args[0] === "info") {
  if (scenario === "docker_unavailable") {
    console.error("permission denied connecting to docker_engine");
    process.exit(1);
  }
  console.log("29.10.2");
  process.exit(0);
}

if (args[0] === "run") {
  if (scenario === "name_or_port_collision") {
    console.error("docker: Error response from daemon: Conflict. Container name or port already in use.");
    process.exit(125);
  }
  const labelArg = args.find((a) => a.startsWith("stressforge.phase5.run_id="));
  state.runId = labelArg ? labelArg.split("=")[1] : null;
  fs.writeFileSync(stateFile, JSON.stringify(state));
  console.log(state.containerId);
  process.exit(0);
}

if (args[0] === "inspect") {
  if (state.removed) {
    console.error("Error: No such object");
    process.exit(1);
  }
  const target = args[args.length - 1];
  const isLabelFormat = args.includes("--format");
  const effectiveLabel = scenario === "wrong_identity" ? "p5-unrelated-owner" : state.runId;
  if (isLabelFormat) {
    console.log(effectiveLabel || "");
    process.exit(0);
  }
  const hostIp = scenario === "non_loopback_port" ? "0.0.0.0" : "127.0.0.1";
  const hostPort = scenario === "reserved_port" ? "6379" : "54321";
  console.log(JSON.stringify([{
    Id: target,
    State: { Running: true },
    Config: { Labels: { "stressforge.phase5.run_id": effectiveLabel } },
    NetworkSettings: { Ports: { "6379/tcp": [{ HostIp: hostIp, HostPort: hostPort }] } },
  }]));
  process.exit(0);
}

if (args[0] === "exec") {
  if (args.includes("PING")) {
    console.log("PONG");
    process.exit(0);
  }
  if (args.includes("SET")) {
    console.log("OK");
    process.exit(0);
  }
}

if (args[0] === "rm") {
  if (scenario === "cleanup_failure") {
    console.error("Error response from daemon: cannot remove container");
    process.exit(1);
  }
  state.removed = true;
  fs.writeFileSync(stateFile, JSON.stringify(state));
  console.log(args[args.length - 1]);
  process.exit(0);
}

console.error("Unexpected docker args:", args.join(" "));
process.exit(2);
`);

  const fakeNodeJs = path.join(dir, "fake-node.cjs");
  fs.writeFileSync(fakeNodeJs, `
const fs = require("node:fs");
const scenario = ${JSON.stringify(scenario)};
const logFile = ${JSON.stringify(logFile)};
fs.appendFileSync(logFile, JSON.stringify({
  bin: "node",
  args: process.argv.slice(2),
  env: {
    verified: process.env.PHASE5_REDIS_VERIFIED_CONTEXT,
    runId: process.env.PHASE5_REDIS_RUN_ID,
    containerId: process.env.PHASE5_REDIS_CONTAINER_ID,
    host: process.env.PHASE5_REDIS_HOST,
    port: process.env.PHASE5_REDIS_PORT,
    identityKey: process.env.PHASE5_REDIS_IDENTITY_KEY,
    identityToken: process.env.PHASE5_REDIS_IDENTITY_TOKEN,
  },
}) + "\\n");
if (scenario === "verifier_failure") {
  console.error("Simulated verifier assertion failure");
  process.exit(1);
}
console.log("SIMULATED_VERIFIER_PASS");
process.exit(0);
`);

  const dockerCmd = path.join(dir, "fake-docker.cmd");
  const nodeCmd = path.join(dir, "fake-node.cmd");
  fs.writeFileSync(dockerCmd, `@echo off\r\n"${process.execPath}" "${fakeDockerJs}" %*\r\n`);
  fs.writeFileSync(nodeCmd, `@echo off\r\n"${process.execPath}" "${fakeNodeJs}" %*\r\n`);

  return { dir, logFile, dockerCmd, nodeCmd };
}

function runRunnerWithScenario(scenario, runnerPath = RUNNER_PS1) {
  const harness = createFakeHarness(scenario);
  try {
    const res = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        runnerPath,
        "-DockerExe",
        harness.dockerCmd,
        "-NodeExe",
        harness.nodeCmd,
        "-ReadinessAttempts",
        "2",
        "-ReadinessDelayMs",
        "10",
      ],
      { encoding: "utf8", timeout: 15000 },
    );
    const calls = fs.existsSync(harness.logFile)
      ? fs.readFileSync(harness.logFile, "utf8").trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
      : [];
    return { status: res.status, stdout: res.stdout || "", stderr: res.stderr || "", calls };
  } finally {
    fs.rmSync(harness.dir, { recursive: true, force: true });
  }
}

test("static safety: zero FLUSHDB, FLUSHALL, wildcard deletion, or fixed container names", () => {
  const stripComments = (src, prefix) =>
    src.split(/\r?\n/).filter((line) => !line.trimStart().startsWith(prefix)).join("\n");
  const ps1 = stripComments(fs.readFileSync(RUNNER_PS1, "utf8"), "#");
  const verifier = stripComments(fs.readFileSync(VERIFIER_JS, "utf8"), "//");
  for (const [label, src] of [["Run-Phase5RedisCheck.ps1", ps1], ["verify-chat-redis-phase5.cjs", verifier]]) {
    assert.doesNotMatch(src, /flushDb|FLUSHDB|flushAll|FLUSHALL/i, `${label} must not flush Redis`);
    assert.doesNotMatch(src, /\.keys\(\s*["']\*["']\s*\)/, `${label} must not scan/delete wildcard keys`);
  }
  assert.match(ps1, /127\.0\.0\.1::6379/, "Runner must bind only to loopback ephemeral port");
  assert.doesNotMatch(ps1, /stressforge-phase5-redis-test/, "Runner must not use a fixed container name");
});

test("verifier refuses direct execution without verified test context", () => {
  assert.throws(() => assertVerifiedContext({}), /PHASE5_REDIS_VERIFIED_CONTEXT=1/);
  assert.throws(
    () => assertVerifiedContext({
      PHASE5_REDIS_VERIFIED_CONTEXT: "1",
      PHASE5_REDIS_RUN_ID: "p5-0123456789abcdef",
      PHASE5_REDIS_CONTAINER_ID: "abcdef123456",
      PHASE5_REDIS_HOST: "0.0.0.0",
      PHASE5_REDIS_PORT: "54321",
      PHASE5_REDIS_IDENTITY_KEY: "stressforge:phase5:identity:p5-0123456789abcdef",
      PHASE5_REDIS_IDENTITY_TOKEN: "tok",
    }),
    /non-loopback/,
  );
  assert.throws(
    () => assertVerifiedContext({
      PHASE5_REDIS_VERIFIED_CONTEXT: "1",
      PHASE5_REDIS_RUN_ID: "p5-0123456789abcdef",
      PHASE5_REDIS_CONTAINER_ID: "abcdef123456",
      PHASE5_REDIS_HOST: "127.0.0.1",
      PHASE5_REDIS_PORT: "6379",
      PHASE5_REDIS_IDENTITY_KEY: "stressforge:phase5:identity:p5-0123456789abcdef",
      PHASE5_REDIS_IDENTITY_TOKEN: "tok",
    }),
    /unsafe or default Redis port/,
  );
});

test("fault: Docker unavailable fails closed without launch, verifier, or removal", () => {
  const res = runRunnerWithScenario("docker_unavailable");
  assert.notEqual(res.status, 0);
  assert.equal(res.calls.filter((c) => c.bin === "node").length, 0);
  assert.equal(res.calls.filter((c) => c.bin === "docker" && c.args[0] === "run").length, 0);
  assert.equal(res.calls.filter((c) => c.bin === "docker" && c.args[0] === "rm").length, 0);
});

test("fault: name/port collision fails closed and never removes a pre-existing container", () => {
  const res = runRunnerWithScenario("name_or_port_collision");
  assert.notEqual(res.status, 0);
  assert.equal(res.calls.filter((c) => c.bin === "node").length, 0, "Must never run verifier on failed launch");
  assert.equal(res.calls.filter((c) => c.bin === "docker" && c.args[0] === "rm").length, 0, "Must never remove pre-existing container");
});

test("fault: wrong container identity/ownership refuses connection AND refuses removal", () => {
  const res = runRunnerWithScenario("wrong_identity");
  assert.notEqual(res.status, 0);
  assert.equal(res.calls.filter((c) => c.bin === "node").length, 0, "Must never connect to mismatched container");
  assert.equal(res.calls.filter((c) => c.bin === "docker" && c.args[0] === "rm").length, 0, "Must never remove container failing ownership check");
  assert.match(res.stderr, /PRIMARY_FAILURE.*ownership label mismatch/i);
  assert.match(res.stderr, /CLEANUP_FAILURE.*Refusing container removal/i);
});

test("fault: verifier failure preserves original failure and cleans up exact created container ID", () => {
  const res = runRunnerWithScenario("verifier_failure");
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /PRIMARY_FAILURE.*verifier failed/i);
  const rmCalls = res.calls.filter((c) => c.bin === "docker" && c.args[0] === "rm");
  assert.equal(rmCalls.length, 1);
  assert.equal(rmCalls[0].args[2], "abcdef1234567890abcdef1234567890");
});

test("fault: cleanup failure is explicitly reported and exits non-zero", () => {
  const res = runRunnerWithScenario("cleanup_failure");
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /CLEANUP_FAILURE.*Failed to remove container/i);
});

test("happy path: unique run ID, loopback ephemeral port, identity marker, exact ID removal", () => {
  const res = runRunnerWithScenario("happy_path");
  assert.equal(res.status, 0, `stderr: ${res.stderr}`);
  const nodeCalls = res.calls.filter((c) => c.bin === "node");
  assert.equal(nodeCalls.length, 1);
  assert.equal(nodeCalls[0].env.verified, "1");
  assert.equal(nodeCalls[0].env.host, "127.0.0.1");
  assert.equal(nodeCalls[0].env.port, "54321");
  assert.match(nodeCalls[0].env.runId, /^p5-[0-9a-f]{16}$/);
  assert.equal(nodeCalls[0].env.containerId, "abcdef1234567890abcdef1234567890");
  const rmCalls = res.calls.filter((c) => c.bin === "docker" && c.args[0] === "rm");
  assert.equal(rmCalls.length, 1);
  assert.equal(rmCalls[0].args[2], "abcdef1234567890abcdef1234567890");
});
