'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cp = require('node:child_process');

const C = require('./check.cjs');
const P = require('./profile.cjs');
const Fixture = require('../investigation-webpack-bridge-v2/installed-css-fixture.cjs');

const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
const repo = path.resolve(__dirname, '../../../..');

test('compiler binding closure pins inventory-memory-v2, bridge-v2, and local W11 floor modules within bounds', () => {
  const files = C.bindingSourceFiles();
  const rows = files.map((file) => path.relative(repo, file).replaceAll('\\', '/'));
  for (const name of ['pooled-hash', 'attribution', 'verify', 'prepare']) {
    assert.ok(
      rows.includes(`nest-boilerplate/nest-boilerplate/test/investigation-inventory-memory-v2/${name}.cjs`),
      `missing inventory-memory-v2/${name}.cjs`,
    );
  }
  for (const name of ['css-bridge-v2', 'profile-v2', 'config-derive-v2']) {
    assert.ok(
      rows.includes(`nest-boilerplate/nest-boilerplate/test/investigation-webpack-bridge-v2/${name}.cjs`),
      `missing investigation-webpack-bridge-v2/${name}.cjs`,
    );
  }
  for (const name of ['memory-parent', 'workers-w11', 'verify-w11']) {
    assert.ok(
      rows.includes(`nest-boilerplate/nest-boilerplate/test/investigation-workspace-w11/${name}.cjs`),
      `missing investigation-workspace-w11/${name}.cjs`,
    );
  }
  assert.ok(rows.length >= 8 && rows.length <= 64, `rows ${rows.length}`);
  const descriptors = rows.map((p) => ({ path: p, sha256: 'a'.repeat(64) }));
  assert.ok(Buffer.byteLength(JSON.stringify(descriptors)) <= 30000, 'binding metadata must stay <= 30000 bytes');
  C.validateBindingDescriptors(descriptors.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));
});

test('W11 profile and binding wire WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024 (Build 1024 MiB, Rehearsal 2048 MiB)', () => {
  const profileSource = read('profile.cjs');
  const bindingSource = read('binding.cjs');
  assert.ok(profileSource.includes('../investigation-webpack-bridge-v2/profile-v2.cjs'));
  assert.ok(!profileSource.includes('../investigation-webpack-bridge-v1/profile.cjs'));
  assert.ok(bindingSource.includes("require('./profile.cjs').descriptor()"));
  assert.equal(P.descriptor().id, 'WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024');
  assert.equal(P.descriptor().minimumAvailableMiB, 1024);
  assert.equal(P.descriptor().compilerV8HeapMiB, 768);
  assert.equal(P.descriptor().memoryIntervalMs, 500);
  assert.equal(P.descriptor().typeChecking, true);

  assert.throws(() => C.hostEligibility({ availableMiB: 1023.9, logicalCpus: 4 }, 'build'), /required 1024 MiB/);
  assert.equal(C.hostEligibility({ availableMiB: 1024, logicalCpus: 4 }, 'build').eligible, true);
  assert.throws(() => C.hostEligibility({ availableMiB: 2047.9, logicalCpus: 4 }, 'rehearsal'), /required 2048 MiB/);
  assert.equal(C.hostEligibility({ availableMiB: 2048, logicalCpus: 4 }, 'rehearsal').eligible, true);

  const W11 = require('./workers-w11.cjs');
  const row = (availableMiB) => ({
    sequence: 1,
    role: 'compiler',
    pid: 20,
    parentPid: 10,
    requiredAvailableMiB: 1024,
    availableMiB,
    underFloor: false,
    rssBytes: 1,
    heapUsedBytes: 1,
    heapTotalBytes: 1,
    externalBytes: 1,
    arrayBuffersBytes: 1,
  });
  assert.equal(W11.memoryRows([row(1024)], 20, 10), true);
  assert.throws(() => W11.memoryRows([row(1023.99)], 20, 10), /WORKER_MEMORY_FLOOR/);
  assert.throws(() => W11.memoryRows([row(768)], 20, 10), /WORKER_MEMORY_FLOOR/);
});

test('W11 profile.derive invokes css-bridge-v2 cleanly on installed Next.js 16.4.6 CSS rules (pure JS)', async () => {
  const origDlopen = process.dlopen;
  const origSpawn = cp.spawn;
  const origSpawnSync = cp.spawnSync;
  const origFork = cp.fork;
  process.dlopen = () => { throw new Error('NATIVE_DLOPEN_BLOCKED'); };
  cp.spawn = () => { throw new Error('SPAWN_BLOCKED'); };
  cp.spawnSync = () => { throw new Error('SPAWN_SYNC_BLOCKED'); };
  cp.fork = () => { throw new Error('FORK_BLOCKED'); };

  try {
    const rawConfig = fs.readFileSync(path.join(repo, 'web/next.config.ts'), 'utf8');
    const derived = P.derive(rawConfig, repo);
    assert.ok(derived.includes('profile-v2.cjs'));
    assert.ok(derived.includes('ai-investigation-workspace-w11-20261220'));

    const jsSource = derived
      .replace(/^import type \{ NextConfig \} from "next";\r?\n/m, '')
      .replace('const nextConfig: NextConfig =', 'const nextConfig =')
      .replace('export default nextConfig;', 'module.exports = nextConfig;');

    const snapshotRoot = path.join(
      repo,
      'docs/audit/ai-investigation-workspace-w11-20261220/runs/investigation-workspace-w11-20261220-screen1/source/web',
    );
    let asserts = 0;
    const mod = { exports: {} };
    vm.runInNewContext(jsSource, {
      module: mod,
      exports: mod.exports,
      process: { env: {} },
      require(id) {
        if (id.endsWith('profile-v2.cjs')) return require(id);
        if (id.endsWith('binding.cjs')) {
          return {
            assertSnapshot(dir) {
              assert.equal(dir, snapshotRoot);
              asserts += 1;
            },
          };
        }
        throw new Error('UNEXPECTED_REQUIRE:' + id);
      },
    }, { filename: 'w11-derived-next.config.vm.js' });

    const nextConfig = mod.exports;
    P.validate(nextConfig);
    assert.equal(asserts, 1);

    const client = await Fixture.buildInstalledCssConfig({
      rootDirectory: snapshotRoot,
      isClient: true,
      isServer: false,
      isProduction: true,
      isDevelopment: false,
      hasAppDir: true,
    });
    assert.equal(nextConfig.webpack(client.config, { dev: false }), client.config);
    assert.equal(asserts, 2);

    const server = await Fixture.buildInstalledCssConfig({
      rootDirectory: snapshotRoot,
      isClient: false,
      isServer: true,
      isProduction: true,
      isDevelopment: false,
      hasAppDir: true,
    });
    assert.equal(nextConfig.webpack(server.config, { dev: false }), server.config);
    assert.equal(asserts, 3);
  } finally {
    process.dlopen = origDlopen;
    cp.spawn = origSpawn;
    cp.spawnSync = origSpawnSync;
    cp.fork = origFork;
  }
});

test('build preparation keeps pooled v2 verifier, 2048 MiB prep floor, and unchanged deadline', () => {
  const s = read('build-integrity.cjs');
  assert.ok(s.includes('investigation-inventory-memory-v2/prepare.cjs'));
  assert.ok(s.includes('prepareWithPool'));
  assert.ok(!s.includes('prepareWithAttribution'));
  assert.ok(s.includes("pool.hash(file,'snapshot')"));
  assert.ok(s.includes('deadline,now:()=>Date.now()'));
  const body = s.slice(s.indexOf('async function prepare'), s.indexOf('async function finalize'));
  assert.ok(!/deadline\s*[+\-*]/.test(body), 'deadline must not be adjusted');
});

test('verification routes bindings and inventory through the versioned verifier when a pool is supplied', () => {
  const s = read('check.cjs');
  assert.ok(s.includes('verifyPins(p.compilerBindingSources,{root:S.root,pool,kind:'));
  assert.ok(s.includes('verifyInventoryV2('));
  assert.ok(s.includes("if(pool){recorder.checkpoint('binding.verify');"));
  assert.ok(s.includes('else await S.verify(p.compilerBindingSources)'));
});

test('saved-run acceptance uses the v2 validator, local verify-w11, and phase-aware floor', () => {
  const s = read('check.cjs');
  assert.ok(s.includes('investigation-inventory-memory-v2/attribution.cjs'));
  assert.ok(s.includes('expectedTargets:S.read(packetPath).pinInventory.count'));
  assert.ok(s.includes("require('./verify-w11.cjs')"));
  assert.ok(s.includes('buildMinimumAvailableMiB:1024'));
});

test('launcher-side and finalize verification use pooled hashing, not per-file read streams', () => {
  const s = read('check.cjs');
  const b = read('build-integrity.cjs');
  assert.ok(s.includes('const p=await verifyLauncher(),sha=await S.hash(packetPath);'));
  assert.ok(b.includes("require('./check.cjs').verifyLauncher()"));
  assert.ok(s.includes('verifyLauncher,bindingSourceFiles'));
});

test('W11 snapshot hashing is injectable and the packet freeze supersedes the consumed W10 packet', () => {
  const c = read('common.cjs');
  const s = read('check.cjs');
  assert.ok(c.includes('async function snapshot(destination,pins,hashFile=hash)'));
  assert.ok(s.includes('4d6ac1842f2e5e9a1eba8baf46fa89b0f96b36d347bf7c80c45488837117a0a6'));
  assert.ok(s.includes('attemptConsumed,true'));
  assert.ok(s.includes('workspace-w10-20261220/packet.json'));
});
