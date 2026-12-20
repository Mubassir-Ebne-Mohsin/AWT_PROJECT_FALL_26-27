'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const originalReadFileSync = fs.readFileSync;

const faults = {
  brokenErrorClassify: {
    file: 'css-bridge-v2.cjs',
    from: "use.loader === 'error-loader' &&",
    to: "use.loader === 'never-error-loader' &&",
  },
  brokenIgnoreClassify: {
    file: 'css-bridge-v2.cjs',
    from: 'if (IGNORE_LOADER_RE.test(normalizeLoaderPath(use))) {',
    to: 'if (false) {',
  },
  brokenFlightClassify: {
    file: 'css-bridge-v2.cjs',
    from: 'if (isFlightOnlyLoader) {',
    to: 'if (false) {',
  },
  blanketSkipUnknownObject: {
    file: 'css-bridge-v2.cjs',
    from: "    throw new Error('UNKNOWN_CSS_RULE_USE');\n  }\n\n  if (Array.isArray(use)) {",
    to: "    return { kind: 'skip' };\n  }\n\n  if (Array.isArray(use)) {",
  },
  blanketSkipUnknownString: {
    file: 'css-bridge-v2.cjs',
    from: "    if (IGNORE_LOADER_RE.test(normalizeLoaderPath(use))) {\n      assert.equal(isRemovable(rule), true, 'BUILTIN_CSS_METADATA_REQUIRED');\n      return { kind: 'preserve-ignore' };\n    }\n    throw new Error('UNKNOWN_CSS_RULE_USE');",
    to: "    if (IGNORE_LOADER_RE.test(normalizeLoaderPath(use))) {\n      assert.equal(isRemovable(rule), true, 'BUILTIN_CSS_METADATA_REQUIRED');\n      return { kind: 'preserve-ignore' };\n    }\n    return { kind: 'skip' };",
  },
  blanketSkipUnknownArray: {
    file: 'css-bridge-v2.cjs',
    from: "assert.ok(cssEntries.length > 0, 'UNKNOWN_CSS_CHAIN');",
    to: "if (cssEntries.length === 0) return { kind: 'skip' };",
  },
  wrongLoaderOrder: {
    file: 'css-bridge-v2.cjs',
    from: 'nextUse.push({\n      loader: loaderPath,',
    to: 'nextUse.unshift({\n      loader: loaderPath,',
  },
  wrongImportLoaders: {
    file: 'css-bridge-v2.cjs',
    from: 'importLoaders: item.options.importLoaders + 1,',
    to: 'importLoaders: item.options.importLoaders,',
  },
  lostMetadataGuard: {
    file: 'css-bridge-v2.cjs',
    from: 'const isRemovable = (rule) => rule[REMOVABLE_SYMBOL] === true;',
    to: 'const isRemovable = () => true;',
  },
  allowDuplicateTailwind: {
    file: 'css-bridge-v2.cjs',
    from: "      !use.some(\n        (entry) =>\n          entry.loader === loaderPath ||\n          TAILWIND_LOADER_RE.test(normalizeLoaderPath(entry.loader)),\n      ),",
    to: '      true,',
  },
  allowTopLevelOverride: {
    file: 'css-bridge-v2.cjs',
    from: '!matches(rule.test, file) && !matches(rule.include, file),',
    to: 'true,',
  },
  partialMutationOnError: {
    file: 'css-bridge-v2.cjs',
    from: "    if (classification.kind === 'augment') {\n      plans.push({ rule, index: classification.index, item: classification.item });\n    }",
    to: "    if (classification.kind === 'augment') {\n      rule.use = rule.use.slice();\n      plans.push({ rule, index: classification.index, item: classification.item });\n    }",
  },
  weakenedGraphLimit: {
    file: 'css-bridge-v2.cjs',
    from: 'const GRAPH_NODE_LIMIT = 512;',
    to: 'const GRAPH_NODE_LIMIT = 10000;',
  },
  profileWrongBridge: {
    file: 'profile-v2.cjs',
    from: "require('./css-bridge-v2.cjs')",
    to: "require('../investigation-webpack-bridge-v1/css-bridge.cjs')",
  },
  profileSkipTypecheck: {
    file: 'profile-v2.cjs',
    from: 'ignoreBuildErrors: false,',
    to: 'ignoreBuildErrors: true,',
  },
};

const faultName = process.env.SF_CSS_BRIDGE_V2_FAULT;
if (faultName) {
  const fault = faults[faultName];
  if (!fault) throw new Error('UNKNOWN_FAULT:' + faultName);
  const target = path.join(__dirname, fault.file);
  fs.readFileSync = function patchedReadFileSync(file, ...args) {
    const value = originalReadFileSync.call(this, file, ...args);
    if (typeof file === 'string' && path.resolve(file) === target) {
      const text = Buffer.isBuffer(value) ? value.toString('utf8') : value;
      const changed = text.replace(fault.from, fault.to);
      if (changed === text) {
        throw new Error('FAULT_NOT_APPLIED:' + faultName);
      }
      new vm.Script(changed, { filename: target });
      console.log('FAULT_APPLIED:' + faultName);
      return Buffer.isBuffer(value) ? Buffer.from(changed) : changed;
    }
    return value;
  };
}

module.exports = { names: Object.keys(faults) };
