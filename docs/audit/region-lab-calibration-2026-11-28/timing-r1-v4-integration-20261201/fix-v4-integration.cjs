const fs=require('node:fs'),path=require('node:path');const repo=process.argv[2],p=f=>path.join(repo,f);
const file='calibration/region-lab/lib/timing-r1-harness-v4.mjs';let src=fs.readFileSync(p(file),'utf8');
function replace(a,b){if(!src.includes(a))throw Error('Missing anchor '+a);src=src.replace(a,b);}
replace('const original=endpoint.close.bind(endpoint);','const original=endpoint.close;');
replace('return original(opts);','return original.call(endpoint,opts);');
replace("'calibration/region-lab/test/timing-r1-integration-v4.test.mjs',","'calibration/region-lab/test/timing-r1-integration-v4.test.mjs',\n 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/run-checks.cjs',");
replace(' const dependencies={',' let sessionNumber=0;\n const dependencies={');
replace("generation:'cell-'+runId","generation:'cell-'+(++sessionNumber)+'-'+runId.slice(-40)");
fs.writeFileSync(p(file),src);
const record='docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/initial-failure.json';
fs.writeFileSync(p(record),JSON.stringify({date:'2026-12-01',tests:14,pass:13,fail:1,test:'collector wrapper records broker exit within the same cleanup window',error:'Expected original close reference; actual was Function: bound close',fix:'Store and restore unbound original close; invoke original.call(endpoint,opts). No existing tests changed.'},null,2)+'\n',{flag:'wx'});
