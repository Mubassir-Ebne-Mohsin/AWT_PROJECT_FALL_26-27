import fs from 'node:fs';import {pathToFileURL} from 'node:url';import crypto from 'node:crypto';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/';
const testPath=root+'calibration/region-lab/test/timing-r2-low-perturbation-diag.test.mjs';const all=fs.readFileSync(testPath,'utf8');
let source=all.split("test('LP01")[0]+all.slice(all.indexOf("test('LP15"));
source=source.replace(/from '(\.\.\/[^']+)'/g,(_,p)=>"from '"+new URL(p,pathToFileURL(testPath)).href+"'");
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(root+f)).digest('hex');
console.log('REVIEWED_SHA256',JSON.stringify(Object.fromEntries(['calibration/region-lab/lp1-engineering-source.v2.proposed.json','calibration/region-lab/lib/timing-r2-low-perturbation-observer.mjs','calibration/region-lab/test/timing-r2-low-perturbation-diag.test.mjs'].map(f=>[f,sha(f)]))));
await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
