'use strict';
const {test}=require('node:test'),A=require('./attribution.cjs'),P=require('./prepare.cjs');for(const [name,run]of require('./cases.cjs').cases(A,P))test(name,run);
