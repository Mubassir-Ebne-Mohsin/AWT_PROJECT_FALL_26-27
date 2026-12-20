'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const cp = require('node:child_process');

// Guard against any accidental native binary loading or child process spawning.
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

const BridgeV2 = require('./css-bridge-v2.cjs');
const BridgeV1 = require('../investigation-webpack-bridge-v1/css-bridge.cjs');
const Fixture = require('./installed-css-fixture.cjs');

const REMOVABLE = Symbol.for('__next_css_remove');
const SNAPSHOT_ROOT = path.resolve('/fixture/source/web');
const TAILWIND_LOADER = Fixture.resolveTailwindLoaderPath();
const norm = (value) => String(value).replaceAll('\\', '/');

function options(overrides = {}) {
  return {
    loaderPath: TAILWIND_LOADER,
    snapshotRoot: SNAPSHOT_ROOT,
    nextVersion: '16.4.6',
    loaderVersion: '4.3.3',
    ...overrides,
  };
}

function collectAllRules(config) {
  const out = [];
  const seen = new Set();
  function walk(node) {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    out.push(node);
    for (const key of ['oneOf', 'rules']) {
      if (Array.isArray(node[key])) node[key].forEach(walk);
    }
  }
  config.module.rules.forEach(walk);
  return out;
}

function snapshotErrorRules(config) {
  return collectAllRules(config)
    .filter((r) => r.use && typeof r.use === 'object' && !Array.isArray(r.use) && r.use.loader === 'error-loader')
    .map((r) => ({
      ref: r,
      useRef: r.use,
      reason: r.use.options?.reason,
      test: r.test,
      issuer: r.issuer,
      removable: r[REMOVABLE],
    }));
}

function snapshotIgnoreRules(config) {
  return collectAllRules(config)
    .filter((r) => typeof r.use === 'string' && /ignore-loader/.test(norm(r.use)))
    .map((r) => ({
      ref: r,
      use: r.use,
      sideEffects: r.sideEffects,
      test: r.test,
      removable: r[REMOVABLE],
    }));
}

function snapshotFlightOnlyRules(config) {
  return collectAllRules(config)
    .filter(
      (r) =>
        r.use &&
        typeof r.use === 'object' &&
        !Array.isArray(r.use) &&
        /next-flight-css-loader/.test(norm(r.use.loader)),
    )
    .map((r) => ({
      ref: r,
      useRef: r.use,
      cssModules: r.use.options?.cssModules,
      issuerLayer: r.issuerLayer,
      test: r.test,
      removable: r[REMOVABLE],
    }));
}

function syntheticCssRule(rulePatch = {}) {
  const rule = {
    test: /\.css$/,
    use: [
      { loader: '/p/css-loader/src', options: { importLoaders: 1, modules: false } },
      { loader: '/p/postcss-loader/src', options: { postcss: () => {} } },
    ],
    ...rulePatch,
  };
  Object.defineProperty(rule, REMOVABLE, { value: true, enumerable: false });
  return rule;
}

function syntheticConfigWithGuard(failingRule) {
  const validRule = syntheticCssRule();
  const originalUse = validRule.use;
  const originalImportLoaders = validRule.use[0].options.importLoaders;
  return {
    validRule,
    originalUse,
    originalImportLoaders,
    config: {
      module: {
        rules: [{ oneOf: [validRule, failingRule] }],
      },
      plugins: [],
    },
  };
}

test('W8 offline reproduction: frozen bridge-v1 rejects actual installed Client+App+Prod CSS config', async () => {
  const { fixtureSource, config } = await Fixture.buildInstalledCssConfig({
    rootDirectory: SNAPSHOT_ROOT,
    isClient: true,
    isServer: false,
    isProduction: true,
    isDevelopment: false,
    hasAppDir: true,
  });
  assert.equal(fixtureSource, 'ACTUAL_INSTALLED_NEXT_CSS_BLOCK');
  assert.throws(() => BridgeV1.wire(config, options()), /DYNAMIC_CSS_CHAIN_UNSUPPORTED/);
});

test('installed Client+App+Prod: augments 4 CSS chains and preserves all 4 error-loader rules, Sass, font, assets and plugins', async () => {
  const { config } = await Fixture.buildInstalledCssConfig({
    rootDirectory: SNAPSHOT_ROOT,
    isClient: true,
    isServer: false,
    isProduction: true,
    isDevelopment: false,
    hasAppDir: true,
  });
  const errorsBefore = snapshotErrorRules(config);
  const pluginsBefore = config.plugins.slice();
  const fontRulesBefore = collectAllRules(config).filter((r) => typeof r.test === 'string' && r.test.includes('target.css'));
  const assetRulesBefore = collectAllRules(config).filter((r) => r.type === 'asset/resource');
  const sassRulesBefore = collectAllRules(config).filter(
    (r) => r.test instanceof RegExp && (r.test.test('a.scss') || r.test.test('a.module.scss')) && !r.test.test('a.css'),
  );

  assert.equal(errorsBefore.length, 4);
  assert.equal(fontRulesBefore.length, 2);
  assert.equal(assetRulesBefore.length, 1);
  assert.ok(sassRulesBefore.length >= 2);

  const sassUseBefore = sassRulesBefore.map((r) => r.use);
  const fontUseBefore = fontRulesBefore.map((r) => r.use);

  const result = BridgeV2.wire(config, options());
  assert.equal(result.profile, 'WEBPACK_TAILWIND_EXISTING_CHAINS_V2');
  assert.equal(result.chains, 4);
  assert.deepEqual(result.preserved, { error: 4, ignore: 0, flightOnly: 0 });

  // Verify every error-loader rule is untouched byte-for-byte / ref-for-ref.
  for (const before of errorsBefore) {
    assert.equal(before.ref.use, before.useRef);
    assert.equal(before.ref.use.options.reason, before.reason);
    assert.equal(before.ref.test, before.test);
    assert.equal(before.ref.issuer, before.issuer);
    assert.equal(before.ref[REMOVABLE], true);
  }

  // Verify Sass, font, asset rules, and plugins are untouched.
  sassRulesBefore.forEach((r, i) => assert.equal(r.use, sassUseBefore[i]));
  fontRulesBefore.forEach((r, i) => assert.equal(r.use, fontUseBefore[i]));
  assert.equal(assetRulesBefore[0].type, 'asset/resource');
  assert.deepEqual(config.plugins, pluginsBefore);

  // Verify every augmented chain has exact order, importLoaders=2, metadata and options preserved.
  const augmented = collectAllRules(config).filter(
    (r) => Array.isArray(r.use) && r.use.some((entry) => entry.loader === TAILWIND_LOADER),
  );
  assert.equal(augmented.length, 4);

  for (const rule of augmented) {
    assert.equal(rule[REMOVABLE], true);
    assert.ok(rule.issuerLayer, 'issuerLayer must survive');
    const tailwindEntries = rule.use.filter((entry) => entry.loader === TAILWIND_LOADER);
    assert.equal(tailwindEntries.length, 1, 'exactly one Tailwind insertion per chain');
    assert.equal(rule.use.at(-1).loader, TAILWIND_LOADER, 'Tailwind must run last in use array (first in Webpack execution)');
    assert.deepEqual(rule.use.at(-1).options, { base: SNAPSHOT_ROOT, optimize: true });

    const cssIdx = rule.use.findIndex((entry) => /(?:^|\/)css-loader(?:\/|$)/.test(norm(entry.loader)));
    const postcssIdx = rule.use.findIndex((entry) => /(?:^|\/)postcss-loader(?:\/|$)/.test(norm(entry.loader)));
    assert.ok(cssIdx >= 1, 'css-loader must follow client style loader');
    assert.equal(postcssIdx, cssIdx + 1, 'postcss-loader must immediately follow css-loader');
    assert.equal(rule.use[cssIdx].options.importLoaders, 2);
    assert.equal(typeof rule.use[cssIdx].options.url, 'function');
    assert.equal(typeof rule.use[cssIdx].options.import, 'function');
  }

  // App global & module chains must preserve next-flight-css-loader before MiniCssExtractPlugin.loader.
  const appAugmented = augmented.filter((r) => r.issuerLayer && Array.isArray(r.issuerLayer.or));
  assert.equal(appAugmented.length, 2);
  for (const rule of appAugmented) {
    assert.match(norm(rule.use[0].loader), /next-flight-css-loader/);
    assert.match(norm(rule.use[1].loader), /mini-css-extract-plugin/);
    assert.match(norm(rule.use[2].loader), /css-loader/);
    assert.match(norm(rule.use[3].loader), /postcss-loader/);
    assert.equal(rule.use[4].loader, TAILWIND_LOADER);
  }
});

test('installed Server+App+Prod: preserves string ignore-loader and 4 error-loader rules, augments 2 CSS module chains', async () => {
  const { config } = await Fixture.buildInstalledCssConfig({
    rootDirectory: SNAPSHOT_ROOT,
    isClient: false,
    isServer: true,
    isProduction: true,
    isDevelopment: false,
    hasAppDir: true,
  });
  const errorsBefore = snapshotErrorRules(config);
  const ignoresBefore = snapshotIgnoreRules(config);
  assert.equal(errorsBefore.length, 4);
  assert.equal(ignoresBefore.length, 1);

  const result = BridgeV2.wire(config, options());
  assert.equal(result.chains, 2);
  assert.deepEqual(result.preserved, { error: 4, ignore: 1, flightOnly: 0 });

  assert.equal(ignoresBefore[0].ref.use, ignoresBefore[0].use);
  assert.equal(ignoresBefore[0].ref.sideEffects, true);
  assert.equal(ignoresBefore[0].ref[REMOVABLE], true);
  for (const before of errorsBefore) assert.equal(before.ref.use, before.useRef);

  const augmented = collectAllRules(config).filter(
    (r) => Array.isArray(r.use) && r.use.some((entry) => entry.loader === TAILWIND_LOADER),
  );
  assert.equal(augmented.length, 2);
  for (const rule of augmented) {
    const cssEntry = rule.use.find((entry) => /(?:^|\/)css-loader(?:\/|$)/.test(norm(entry.loader)));
    assert.equal(cssEntry.options.modules.exportOnlyLocals, true);
    assert.equal(cssEntry.options.importLoaders, 2);
    assert.equal(rule.use.at(-1).loader, TAILWIND_LOADER);
  }
});

test('installed Server+App+Dev: preserves flight-only object rule, ignore-loader string rule, and error-loader rules', async () => {
  const { config } = await Fixture.buildInstalledCssConfig({
    rootDirectory: SNAPSHOT_ROOT,
    isClient: false,
    isServer: true,
    isProduction: false,
    isDevelopment: true,
    hasAppDir: true,
  });
  const errorsBefore = snapshotErrorRules(config);
  const ignoresBefore = snapshotIgnoreRules(config);
  const flightBefore = snapshotFlightOnlyRules(config);
  assert.equal(errorsBefore.length, 4);
  assert.equal(ignoresBefore.length, 1);
  assert.equal(flightBefore.length, 1);

  const result = BridgeV2.wire(config, options());
  assert.equal(result.chains, 2);
  assert.deepEqual(result.preserved, { error: 4, ignore: 1, flightOnly: 1 });

  assert.equal(flightBefore[0].ref.use, flightBefore[0].useRef);
  assert.equal(flightBefore[0].ref.use.options.cssModules, false);
  assert.equal(flightBefore[0].ref.issuerLayer, flightBefore[0].issuerLayer);
  assert.equal(flightBefore[0].ref[REMOVABLE], true);
  assert.equal(ignoresBefore[0].ref.use, ignoresBefore[0].use);
  for (const before of errorsBefore) assert.equal(before.ref.use, before.useRef);
});

test('installed Client+Pages+customApp+Prod: preserves include, issuer, issuerLayer and customAppFile rule', async () => {
  const customAppFile = path.join(SNAPSHOT_ROOT, 'pages/_app.tsx');
  const { config } = await Fixture.buildInstalledCssConfig({
    rootDirectory: SNAPSHOT_ROOT,
    customAppFile,
    isClient: true,
    isServer: false,
    isProduction: true,
    isDevelopment: false,
    hasAppDir: false,
  });

  const allBefore = collectAllRules(config);
  const customAppRule = allBefore.find(
    (r) => r.issuer && typeof r.issuer === 'object' && Array.isArray(r.issuer.and) && r.issuer.and[0] === customAppFile,
  );
  const pagesExternalRule = allBefore.find((r) => r.include && r.issuerLayer && Array.isArray(r.issuerLayer.not));
  assert.ok(customAppRule, 'customAppFile rule must exist');
  assert.ok(pagesExternalRule, 'pages external global CSS rule must exist');
  const includeBefore = pagesExternalRule.include;
  const issuerBefore = pagesExternalRule.issuer;
  const issuerLayerBefore = pagesExternalRule.issuerLayer;
  const customIssuerBefore = customAppRule.issuer;

  const result = BridgeV2.wire(config, options());
  assert.equal(result.chains, 3);
  assert.deepEqual(result.preserved, { error: 4, ignore: 0, flightOnly: 0 });

  assert.equal(pagesExternalRule.include, includeBefore);
  assert.equal(pagesExternalRule.issuer, issuerBefore);
  assert.equal(pagesExternalRule.issuerLayer, issuerLayerBefore);
  assert.equal(customAppRule.issuer, customIssuerBefore);
  assert.equal(customAppRule.use.at(-1).loader, TAILWIND_LOADER);
  assert.equal(pagesExternalRule.use.at(-1).loader, TAILWIND_LOADER);
});

test('installed Client+App+Prod+useLightningcss: augments 4 lightningcss-loader chains with importLoaders incremented', async () => {
  const { config } = await Fixture.buildInstalledCssConfig({
    rootDirectory: SNAPSHOT_ROOT,
    isClient: true,
    isServer: false,
    isProduction: true,
    isDevelopment: false,
    hasAppDir: true,
    experimental: { useLightningcss: true },
  });

  const result = BridgeV2.wire(config, options());
  assert.equal(result.chains, 4);
  assert.deepEqual(result.preserved, { error: 4, ignore: 0, flightOnly: 0 });

  const augmented = collectAllRules(config).filter(
    (r) => Array.isArray(r.use) && r.use.some((entry) => entry.loader === TAILWIND_LOADER),
  );
  assert.equal(augmented.length, 4);
  for (const rule of augmented) {
    const lcss = rule.use.find((entry) => /(?:^|\/)lightningcss-loader(?:\/|$)/.test(norm(entry.loader)));
    assert.ok(lcss, 'lightningcss-loader must remain in chain');
    assert.equal(lcss.options.importLoaders, 2);
    assert.equal(rule.use.at(-1).loader, TAILWIND_LOADER);
  }
});

test('synthetic fail-closed rejections leave preceding valid chain completely unmutated', () => {
  const cases = [
    ['duplicate exact loaderPath', syntheticCssRule({ use: [{ loader: '/p/css-loader/src', options: { importLoaders: 1 } }, { loader: TAILWIND_LOADER }] }), /DUPLICATE_TAILWIND_LOADER/],
    ['duplicate @tailwindcss/turbopack path', syntheticCssRule({ use: [{ loader: '/p/css-loader/src', options: { importLoaders: 1 } }, { loader: '/other/node_modules/@tailwindcss/turbopack/dist/index.js' }] }), /DUPLICATE_TAILWIND_LOADER/],
    ['unknown string use', { test: /\.css$/, use: 'unknown-loader', [REMOVABLE]: true }, /UNKNOWN_CSS_RULE_USE/],
    ['unknown object use', { test: /\.css$/, use: { loader: 'unknown-loader' }, [REMOVABLE]: true }, /UNKNOWN_CSS_RULE_USE/],
    ['error-loader without reason', { test: /\.css$/, use: { loader: 'error-loader', options: {} }, [REMOVABLE]: true }, /UNKNOWN_CSS_RULE_USE/],
    ['flight-loader without cssModules boolean', { test: /\.css$/, use: { loader: '/x/next/dist/build/webpack/loaders/next-flight-css-loader.js', options: {} }, [REMOVABLE]: true }, /UNKNOWN_CSS_RULE_USE/],
    ['unknown array use without css-loader', { test: /\.css$/, use: [{ loader: '/p/custom-style-loader' }], [REMOVABLE]: true }, /UNKNOWN_CSS_CHAIN/],
    ['legacy rule.loader shorthand', { test: /\.css$/, loader: 'css-loader', [REMOVABLE]: true }, /UNKNOWN_CSS_RULE_USE/],
    ['function use', { test: /\.css$/, use: () => [], [REMOVABLE]: true }, /DYNAMIC_CSS_CHAIN_UNSUPPORTED/],
    ['function element inside use array', { test: /\.css$/, use: [() => ({ loader: '/p/css-loader/src' })], [REMOVABLE]: true }, /DYNAMIC_CSS_CHAIN_UNSUPPORTED/],
    ['error-loader missing removable metadata', { test: /\.css$/, use: { loader: 'error-loader', options: { reason: 'blocked' } } }, /BUILTIN_CSS_METADATA_REQUIRED/],
    ['ignore-loader missing removable metadata', { test: /\.css$/, use: '/x/next/dist/compiled/ignore-loader/index.js' }, /BUILTIN_CSS_METADATA_REQUIRED/],
    ['flight-only missing removable metadata', { test: /\.css$/, use: { loader: '/x/next/dist/build/webpack/loaders/next-flight-css-loader.js', options: { cssModules: false } } }, /BUILTIN_CSS_METADATA_REQUIRED/],
    ['CSS chain missing removable metadata', { test: /\.css$/, use: [{ loader: '/p/css-loader/src', options: { importLoaders: 1 } }] }, /BUILTIN_CSS_METADATA_REQUIRED/],
    ['ambiguous chain with two css-loaders', syntheticCssRule({ use: [{ loader: '/p/css-loader/src', options: { importLoaders: 1 } }, { loader: '/p/css-loader/src', options: { importLoaders: 1 } }] }), /AMBIGUOUS_CSS_CHAIN/],
    ['Sass-matching processing chain', syntheticCssRule({ test: /\.(css|scss)$/ }), /SASS_CHAIN_REFUSED/],
    ['fontLoader chain refused', syntheticCssRule({ use: [{ loader: '/p/css-loader/src', options: { importLoaders: 1, fontLoader: true } }] }), /FONT_CSS_CHAIN_REFUSED/],
    ['NaN importLoaders', syntheticCssRule({ use: [{ loader: '/p/css-loader/src', options: { importLoaders: NaN } }] }), /IMPORT_LOADERS_REQUIRED/],
    ['negative importLoaders', syntheticCssRule({ use: [{ loader: '/p/css-loader/src', options: { importLoaders: -1 } }] }), /IMPORT_LOADERS_REQUIRED/],
    ['oversized importLoaders', syntheticCssRule({ use: [{ loader: '/p/css-loader/src', options: { importLoaders: 32 } }] }), /IMPORT_LOADERS_REQUIRED/],
    ['missing importLoaders', syntheticCssRule({ use: [{ loader: '/p/css-loader/src', options: {} }] }), /IMPORT_LOADERS_REQUIRED/],
  ];

  for (const [label, failingRule, pattern] of cases) {
    const fixture = syntheticConfigWithGuard(failingRule);
    assert.throws(() => BridgeV2.wire(fixture.config, options()), pattern, `expected failure for: ${label}`);
    assert.equal(fixture.validRule.use, fixture.originalUse, `partial mutation of rule.use on: ${label}`);
    assert.equal(
      fixture.validRule.use[0].options.importLoaders,
      fixture.originalImportLoaders,
      `partial mutation of importLoaders on: ${label}`,
    );
  }
});

test('synthetic graph bounds, top-level override, cycles, zero chains, and version bindings reject cleanly', () => {
  // Top-level CSS override
  const topOverride = syntheticConfigWithGuard(syntheticCssRule());
  topOverride.config.module.rules.push({ test: /\.css$/, use: [] });
  assert.throws(() => BridgeV2.wire(topOverride.config, options()), /TOP_LEVEL_CSS_OVERRIDE/);
  assert.equal(topOverride.validRule.use, topOverride.originalUse);

  // Zero chains
  assert.throws(() => BridgeV2.wire({ module: { rules: [] } }, options()), /EXPECTED_CSS_CHAINS_REQUIRED/);

  // Cyclic graph
  const cyclic = {};
  cyclic.oneOf = [cyclic];
  assert.throws(() => BridgeV2.wire({ module: { rules: [cyclic] } }, options()), /CYCLIC_CSS_RULE/);

  // Oversized node graph (> 512)
  const manyEmpty = Array.from({ length: 513 }, () => ({ test: /\.txt$/ }));
  assert.throws(() => BridgeV2.wire({ module: { rules: manyEmpty } }, options()), /CSS_RULE_GRAPH_LIMIT/);

  // Oversized chain count (> 64)
  const manyCss = Array.from({ length: 65 }, () => syntheticCssRule());
  const firstBefore = manyCss[0].use;
  assert.throws(
    () => BridgeV2.wire({ module: { rules: [{ oneOf: manyCss }] } }, options()),
    /EXPECTED_CSS_CHAINS_REQUIRED/,
  );
  assert.equal(manyCss[0].use, firstBefore, 'no partial mutation when chain count exceeds limit');

  // Version binding checks
  const validConfig = { module: { rules: [{ oneOf: [syntheticCssRule()] }] } };
  assert.throws(() => BridgeV2.wire(validConfig, options({ nextVersion: '16.4.7' })), /NEXT_VERSION_BINDING/);
  assert.throws(() => BridgeV2.wire(validConfig, options({ loaderVersion: '4.3.4' })), /TAILWIND_VERSION_BINDING/);
});

test('wire returns accurate classification counts and is idempotent-safe by rejecting a second run', async () => {
  const { config } = await Fixture.buildInstalledCssConfig({
    rootDirectory: SNAPSHOT_ROOT,
    isClient: true,
    isServer: false,
    isProduction: true,
    isDevelopment: false,
    hasAppDir: true,
  });
  const first = BridgeV2.wire(config, options());
  assert.equal(first.chains, 4);
  assert.throws(() => BridgeV2.wire(config, options()), /DUPLICATE_TAILWIND_LOADER/);
});
