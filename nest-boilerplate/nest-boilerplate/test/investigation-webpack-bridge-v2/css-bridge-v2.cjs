'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const CSS_DETECTION_FILES = [
  '/tmp/NEXTJS_CSS_DETECTION_FILE.css',
  '/tmp/NEXTJS_CSS_DETECTION_FILE.scss',
  '/tmp/NEXTJS_CSS_DETECTION_FILE.sass',
  '/tmp/NEXTJS_CSS_DETECTION_FILE.less',
  '/tmp/NEXTJS_CSS_DETECTION_FILE.styl',
];

const IGNORE_LOADER_RE = /(?:^|\/)next\/dist\/compiled\/ignore-loader(?:\/index\.js|\/|$)/;
const FLIGHT_CSS_LOADER_RE = /(?:^|\/)next\/dist\/build\/webpack\/loaders\/next-flight-css-loader(?:\.js|\/index\.js|\/|$)/;
const CSS_LOADER_RE = /(?:^|\/)(?:css|lightningcss)-loader(?:\/|$)/;
const TAILWIND_LOADER_RE = /(?:^|\/)@tailwindcss\/turbopack(?:\/|$)/;

const REMOVABLE_SYMBOL = Symbol.for('__next_css_remove');
const GRAPH_NODE_LIMIT = 512;
const CHAIN_LIMIT = 64;

const normalizeLoaderPath = (value) => String(value).replaceAll('\\', '/');
const isRemovable = (rule) => rule[REMOVABLE_SYMBOL] === true;
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function matches(condition, file) {
  if (!condition) return false;
  if (condition instanceof RegExp) {
    const previousLastIndex = condition.lastIndex;
    condition.lastIndex = 0;
    const result = condition.test(file);
    condition.lastIndex = previousLastIndex;
    return result;
  }
  if (typeof condition === 'string') return file.startsWith(condition);
  if (typeof condition === 'function') return Boolean(condition(file));
  if (isPlainObject(condition)) {
    assert.ok(
      Object.keys(condition).every((key) => ['and', 'or', 'not'].includes(key)),
      'UNSUPPORTED_CSS_CONDITION',
    );
    return (
      (!condition.and || condition.and.every((entry) => matches(entry, file))) &&
      (!condition.or || condition.or.some((entry) => matches(entry, file))) &&
      (!condition.not || !matches(condition.not, file))
    );
  }
  if (Array.isArray(condition)) return condition.some((entry) => matches(entry, file));
  throw new Error('UNSUPPORTED_CSS_CONDITION');
}

function matchesCssTarget(rule, snapshotRoot) {
  if (!rule.test) return false;
  return (
    matches(rule.test, path.join(snapshotRoot, 'src/a.css')) ||
    matches(rule.test, path.join(snapshotRoot, 'src/a.module.css'))
  );
}

function matchesSassTarget(rule, snapshotRoot) {
  return (
    matches(rule.test, path.join(snapshotRoot, 'src/a.scss')) ||
    matches(rule.test, path.join(snapshotRoot, 'src/a.sass')) ||
    matches(rule.test, path.join(snapshotRoot, 'src/a.module.scss')) ||
    matches(rule.test, path.join(snapshotRoot, 'src/a.module.sass'))
  );
}

function classifyRule(rule, { loaderPath, snapshotRoot }) {
  const use = rule.use;

  if (use === undefined) {
    if (rule.loader !== undefined) {
      throw new Error('UNKNOWN_CSS_RULE_USE');
    }
    return { kind: 'skip' };
  }

  if (typeof use === 'function') {
    throw new Error('DYNAMIC_CSS_CHAIN_UNSUPPORTED');
  }

  if (typeof use === 'string') {
    if (IGNORE_LOADER_RE.test(normalizeLoaderPath(use))) {
      assert.equal(isRemovable(rule), true, 'BUILTIN_CSS_METADATA_REQUIRED');
      return { kind: 'preserve-ignore' };
    }
    throw new Error('UNKNOWN_CSS_RULE_USE');
  }

  if (isPlainObject(use)) {
    const isErrorLoader =
      use.loader === 'error-loader' &&
      typeof use.options?.reason === 'string' &&
      use.options.reason.length > 0;
    if (isErrorLoader) {
      assert.equal(isRemovable(rule), true, 'BUILTIN_CSS_METADATA_REQUIRED');
      return { kind: 'preserve-error' };
    }

    const isFlightOnlyLoader =
      typeof use.loader === 'string' &&
      FLIGHT_CSS_LOADER_RE.test(normalizeLoaderPath(use.loader)) &&
      typeof use.options?.cssModules === 'boolean';
    if (isFlightOnlyLoader) {
      assert.equal(isRemovable(rule), true, 'BUILTIN_CSS_METADATA_REQUIRED');
      return { kind: 'preserve-flight-only' };
    }

    throw new Error('UNKNOWN_CSS_RULE_USE');
  }

  if (Array.isArray(use)) {
    for (const item of use) {
      assert.ok(isPlainObject(item) && typeof item.loader === 'string', 'DYNAMIC_CSS_CHAIN_UNSUPPORTED');
    }

    const cssEntries = use
      .map((item, index) => [item, index])
      .filter(([item]) => CSS_LOADER_RE.test(normalizeLoaderPath(item.loader)));

    assert.ok(cssEntries.length > 0, 'UNKNOWN_CSS_CHAIN');
    assert.equal(cssEntries.length, 1, 'AMBIGUOUS_CSS_CHAIN');
    assert.equal(isRemovable(rule), true, 'BUILTIN_CSS_METADATA_REQUIRED');
    assert.ok(!matchesSassTarget(rule, snapshotRoot), 'SASS_CHAIN_REFUSED');

    const [item, index] = cssEntries[0];
    assert.ok(item.options?.fontLoader !== true, 'FONT_CSS_CHAIN_REFUSED');
    assert.ok(
      !use.some(
        (entry) =>
          entry.loader === loaderPath ||
          TAILWIND_LOADER_RE.test(normalizeLoaderPath(entry.loader)),
      ),
      'DUPLICATE_TAILWIND_LOADER',
    );
    assert.ok(
      Number.isSafeInteger(item.options?.importLoaders) &&
        item.options.importLoaders >= 0 &&
        item.options.importLoaders < 32,
      'IMPORT_LOADERS_REQUIRED',
    );

    return { kind: 'augment', index, item };
  }

  throw new Error('UNKNOWN_CSS_RULE_USE');
}

function wire(config, { loaderPath, snapshotRoot, nextVersion, loaderVersion }) {
  assert.equal(nextVersion, '16.4.6', 'NEXT_VERSION_BINDING');
  assert.equal(loaderVersion, '4.3.3', 'TAILWIND_VERSION_BINDING');
  assert.ok(
    typeof loaderPath === 'string' && path.isAbsolute(loaderPath) &&
    typeof snapshotRoot === 'string' && path.isAbsolute(snapshotRoot),
    'ABSOLUTE_PATHS_REQUIRED',
  );
  assert.ok(Array.isArray(config?.module?.rules), 'CSS_RULES_REQUIRED');

  for (const rule of config.module.rules) {
    if (!rule || typeof rule !== 'object') continue;
    for (const file of CSS_DETECTION_FILES) {
      assert.ok(
        !matches(rule.test, file) && !matches(rule.include, file),
        'TOP_LEVEL_CSS_OVERRIDE',
      );
    }
  }

  const plans = [];
  const preserved = { error: 0, ignore: 0, flightOnly: 0 };
  const seen = new Set();
  let visited = 0;

  function visit(rule) {
    if (!rule || typeof rule !== 'object') return;
    assert.ok(++visited <= GRAPH_NODE_LIMIT, 'CSS_RULE_GRAPH_LIMIT');
    assert.ok(!seen.has(rule), 'CYCLIC_CSS_RULE');
    seen.add(rule);

    for (const key of ['oneOf', 'rules']) {
      if (rule[key]) {
        assert.ok(Array.isArray(rule[key]), 'CSS_RULES_ARRAY_REQUIRED');
        rule[key].forEach(visit);
      }
    }

    if (!matchesCssTarget(rule, snapshotRoot)) return;

    const classification = classifyRule(rule, { loaderPath, snapshotRoot });
    if (classification.kind === 'preserve-error') {
      preserved.error += 1;
      return;
    }
    if (classification.kind === 'preserve-ignore') {
      preserved.ignore += 1;
      return;
    }
    if (classification.kind === 'preserve-flight-only') {
      preserved.flightOnly += 1;
      return;
    }
    if (classification.kind === 'augment') {
      plans.push({ rule, index: classification.index, item: classification.item });
    }
  }

  config.module.rules.forEach(visit);
  assert.ok(plans.length > 0 && plans.length <= CHAIN_LIMIT, 'EXPECTED_CSS_CHAINS_REQUIRED');

  // Atomic commit: only mutate rule.use after full validation passes.
  for (const { rule, index, item } of plans) {
    const nextUse = rule.use.slice();
    nextUse[index] = {
      ...item,
      options: {
        ...item.options,
        importLoaders: item.options.importLoaders + 1,
      },
    };
    nextUse.push({
      loader: loaderPath,
      options: {
        base: snapshotRoot,
        optimize: true,
      },
    });
    rule.use = nextUse;
  }

  return {
    profile: 'WEBPACK_TAILWIND_EXISTING_CHAINS_V2',
    chains: plans.length,
    preserved,
  };
}

module.exports = { wire, classifyRule, matches };
