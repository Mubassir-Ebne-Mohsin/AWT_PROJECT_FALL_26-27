'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cp = require('node:child_process');
const { createRequire } = require('node:module');

process.dlopen = () => {
  throw new Error('NATIVE_DLOPEN_FORBIDDEN_IN_OFFLINE_TESTS');
};
cp.spawn = () => {
  throw new Error('SPAWN_FORBIDDEN_IN_OFFLINE_TESTS');
};
cp.spawnSync = () => {
  throw new Error('SPAWN_SYNC_FORBIDDEN_IN_OFFLINE_TESTS');
};
cp.fork = () => {
  throw new Error('FORK_FORBIDDEN_IN_OFFLINE_TESTS');
};

const ProfileV2 = require('./profile-v2.cjs');
const DeriveV2 = require('./config-derive-v2.cjs');
const BridgeV1 = require('../investigation-webpack-bridge-v1/css-bridge.cjs');
const Fixture = require('./installed-css-fixture.cjs');

const REPO_ROOT = Fixture.REPO_ROOT;
const SNAPSHOT_ROOT = path.resolve('/fixture/source/web');
const TAILWIND_LOADER = Fixture.resolveTailwindLoaderPath();
const PROFILE_V2_PATH = path.join(__dirname, 'profile-v2.cjs');
const BRIDGE_V2_PATH = path.join(__dirname, 'css-bridge-v2.cjs');

function profileOptions(overrides = {}) {
  return {
    snapshotRoot: SNAPSHOT_ROOT,
    loaderPath: TAILWIND_LOADER,
    nextVersion: '16.4.6',
    loaderVersion: '4.3.3',
    assertOwnedSnapshot() {},
    ...overrides,
  };
}

function evaluateDerivedNextConfig(derivedTsSource, { onProfileApply, onAssertSnapshot }) {
  // Pure in-memory evaluation of web/next.config.ts after stripping TS syntax annotations.
  const jsSource = derivedTsSource
    .replace(/^import type \{ NextConfig \} from "next";\r?\n/m, '')
    .replace('const nextConfig: NextConfig =', 'const nextConfig =')
    .replace('export default nextConfig;', 'module.exports = nextConfig;');

  const mod = { exports: {} };
  const fakeRequire = (id) => {
    if (path.resolve(id) === path.resolve(PROFILE_V2_PATH)) {
      const actual = require(PROFILE_V2_PATH);
      return {
        ...actual,
        apply(config, opts) {
          onProfileApply?.(id, opts);
          return actual.apply(config, opts);
        },
      };
    }
    if (id === 'fake-binding') {
      return { assertSnapshot: onAssertSnapshot };
    }
    throw new Error('UNEXPECTED_REQUIRE_IN_DERIVED_CONFIG:' + id);
  };

  vm.runInNewContext(jsSource, {
    module: mod,
    exports: mod.exports,
    require: fakeRequire,
    process: { env: {} },
  }, { filename: 'derived-next.config.vm.js' });

  return mod.exports;
}

test('profile-v2 descriptor preserves unchanged safety budgets and passes Next config schema', () => {
  const desc = ProfileV2.descriptor();
  assert.equal(desc.id, 'WEBPACK_SERIAL_TAILWIND_V2');
  assert.equal(desc.bundler, 'webpack');
  assert.equal(desc.typeChecking, true);
  assert.equal(desc.buildWorkers, 1);
  assert.equal(desc.workerThreads, false);
  assert.equal(desc.webpackBuildWorker, true);
  assert.equal(desc.webpackMemoryOptimizations, true);
  assert.equal(desc.parallelServerCompiles, false);
  assert.equal(desc.parallelServerBuildTraces, false);
  assert.equal(desc.compilerV8HeapMiB, 768);
  assert.equal(desc.minimumAvailableMiB, 2048);
  assert.equal(desc.memoryIntervalMs, 500);

  const config = ProfileV2.apply({}, profileOptions());
  ProfileV2.validate(config);

  const webReq = createRequire(Fixture.WEB_PACKAGE_JSON);
  const { configSchema } = webReq('next/dist/server/config-schema');
  assert.equal(configSchema.safeParse(config).success, true);

  const cli = path.resolve('/p/next');
  assert.deepEqual(ProfileV2.buildArguments(cli, SNAPSHOT_ROOT), [
    '--max-old-space-size=768',
    cli,
    'build',
    '--webpack',
    SNAPSHOT_ROOT,
  ]);
  assert.throws(() => ProfileV2.buildArguments('relative/next', SNAPSHOT_ROOT));
});

test('profile-v2 rejects ownership failure, existing webpack hook, typecheck bypass, and dev mode', async () => {
  assert.throws(() =>
    ProfileV2.apply({}, profileOptions({ assertOwnedSnapshot() { throw new Error('OWNER_DENIED'); } })),
    /OWNER_DENIED/,
  );
  assert.throws(() => ProfileV2.apply({ webpack: () => {} }, profileOptions()), /EXISTING_WEBPACK_HOOK_REFUSED/);
  assert.throws(
    () => ProfileV2.apply({ typescript: { ignoreBuildErrors: true } }, profileOptions()),
    /TYPECHECK_BYPASS_REFUSED/,
  );

  const { config: clientCss } = await Fixture.buildInstalledCssConfig({
    rootDirectory: SNAPSHOT_ROOT,
    isClient: true,
    isServer: false,
    isProduction: true,
    isDevelopment: false,
    hasAppDir: true,
  });
  const nextConfig = ProfileV2.apply({}, profileOptions());
  assert.throws(() => nextConfig.webpack(clientCss, { dev: true }), /BUILD_ONLY_PROFILE/);
});

test('config-derive-v2 derives from actual web/next.config.ts and wires css-bridge-v2 (not v1)', async () => {
  const realConfigText = fs.readFileSync(path.join(REPO_ROOT, 'web/next.config.ts'), 'utf8');
  const derived = DeriveV2.derive(realConfigText, {
    snapshotRoot: SNAPSHOT_ROOT,
    profilePath: PROFILE_V2_PATH,
    loaderPath: TAILWIND_LOADER,
    bindingExpr: '() => require("fake-binding").assertSnapshot(' + JSON.stringify(SNAPSHOT_ROOT) + ')',
  });

  // Verify the original web/next.config.ts was not mutated on disk.
  assert.ok(!realConfigText.includes('profile-v2.cjs'));
  assert.ok(derived.includes(JSON.stringify(PROFILE_V2_PATH)));

  // Instrument BridgeV1 to prove it is NOT called through the v2 integration path.
  const originalV1Wire = BridgeV1.wire;
  let v1Called = false;
  BridgeV1.wire = () => {
    v1Called = true;
    throw new Error('V1_MUST_NOT_BE_CALLED');
  };

  let profileApplied = false;
  let snapshotAssertions = 0;
  try {
    const nextConfig = evaluateDerivedNextConfig(derived, {
      onProfileApply() {
        profileApplied = true;
      },
      onAssertSnapshot(root) {
        assert.equal(root, SNAPSHOT_ROOT);
        snapshotAssertions += 1;
      },
    });

    assert.equal(profileApplied, true);
    assert.equal(snapshotAssertions, 1);
    assert.equal(nextConfig.poweredByHeader, false);
    assert.equal(typeof nextConfig.headers, 'function');
    assert.equal(nextConfig.experimental.agentUpgrade, 'security');
    assert.equal(nextConfig.experimental.cpus, 1);
    assert.equal(nextConfig.typescript.ignoreBuildErrors, false);
    assert.deepEqual(JSON.parse(JSON.stringify(nextConfig.turbopack)), {
      rules: { '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' } },
    });
    ProfileV2.validate(nextConfig);

    // Invoke derived webpack hook on installed Client+App+Prod config.
    const client = await Fixture.buildInstalledCssConfig({
      rootDirectory: SNAPSHOT_ROOT,
      isClient: true,
      isServer: false,
      isProduction: true,
      isDevelopment: false,
      hasAppDir: true,
    });
    const outClient = nextConfig.webpack(client.config, { dev: false });
    assert.equal(outClient, client.config);
    assert.equal(v1Called, false);
    assert.equal(snapshotAssertions, 2);

    // Invoke derived webpack hook on installed Server+App+Prod config.
    const server = await Fixture.buildInstalledCssConfig({
      rootDirectory: SNAPSHOT_ROOT,
      isClient: false,
      isServer: true,
      isProduction: true,
      isDevelopment: false,
      hasAppDir: true,
    });
    const outServer = nextConfig.webpack(server.config, { dev: false });
    assert.equal(outServer, server.config);
    assert.equal(v1Called, false);
    assert.equal(snapshotAssertions, 3);

    // Prove Tailwind loader was actually injected by css-bridge-v2.cjs.
    const augmentedClientRules = [];
    const seen = new Set();
    const walk = (node) => {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node.use) && node.use.some((u) => u.loader === TAILWIND_LOADER)) {
        augmentedClientRules.push(node);
      }
      for (const k of ['oneOf', 'rules']) if (Array.isArray(node[k])) node[k].forEach(walk);
    };
    outClient.module.rules.forEach(walk);
    assert.equal(augmentedClientRules.length, 4);
    assert.ok(require(BRIDGE_V2_PATH).wire);
  } finally {
    BridgeV1.wire = originalV1Wire;
  }
});

test('config-derive-v2 validates build log typechecking markers and rejects missing binding', () => {
  DeriveV2.validateBuildLog('Creating an optimized production build ...\nFinished TypeScript in 3.2s\n');
  assert.throws(() => DeriveV2.validateBuildLog('Skipping validation of types\nFinished TypeScript in 1s'), /TYPECHECK_SKIPPED/);
  assert.throws(() => DeriveV2.validateBuildLog('Compiled successfully'), /TYPECHECK_SUCCESS_REQUIRED/);
  assert.throws(
    () => DeriveV2.derive('export default nextConfig;', { snapshotRoot: SNAPSHOT_ROOT, loaderPath: TAILWIND_LOADER }),
    /OWNED_SNAPSHOT_BINDING_REQUIRED/,
  );
  assert.throws(
    () => DeriveV2.derive('const a = 1;', { snapshotRoot: SNAPSHOT_ROOT, loaderPath: TAILWIND_LOADER, bindingExpr: '() => {}' }),
    /CONFIG_EXPORT_ANCHOR_REQUIRED/,
  );
});
