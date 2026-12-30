'use strict';
const path = require('node:path');
const { createRequire } = require('node:module');
const faults = require('./fault-definitions.json');
const backend = path.resolve(__dirname, '../../../nest-boilerplate/nest-boilerplate');
const fromBackend = createRequire(path.join(backend, 'package.json'));
const tsJest = fromBackend('ts-jest').default;

exports.createTransformer = ({ fault, ...options }) => {
  const delegate = tsJest.createTransformer(options);
  return {
    ...delegate,
    process(source, file, config) {
      const f = faults.find(v => v.id === fault);
      if (f && file.replace(/\\/g, '/').endsWith('/src/' + f.file)) {
        if (source.split(f.from).length !== 2) throw Error('FAULT_ANCHOR_MISMATCH:' + f.id);
        source = source.replace(f.from, () => f.to);
      }
      return delegate.process(source, file, config);
    },
  };
};
