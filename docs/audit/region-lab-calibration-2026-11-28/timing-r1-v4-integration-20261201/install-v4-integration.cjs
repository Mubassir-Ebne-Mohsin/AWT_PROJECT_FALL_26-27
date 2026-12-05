const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const repo=process.argv[2],p=f=>path.join(repo,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const files={
 'timing-r1-integration-v4.mjs':'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
 'timing-r1-harness-v4.mjs':'calibration/region-lab/lib/timing-r1-harness-v4.mjs',
 'timing-r1-resource-worker-v4.mjs':'calibration/region-lab/lib/timing-r1-resource-worker-v4.mjs',
 'timing-feasibility-v4.mjs':'calibration/region-lab/timing-feasibility-v4.mjs',
 'timing-r1-integration-v4.test.mjs':'calibration/region-lab/test/timing-r1-integration-v4.test.mjs',
};
for(const f of Object.values(files))if(fs.existsSync(p(f)))throw Error('Existing candidate '+f);
const dir='docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201';
if(fs.existsSync(p(dir)))throw Error('Existing audit directory');
const stateFile=p('docs/PROJECT-STATE.md'),state=fs.readFileSync(stateFile,'utf8'),nl=state.includes('\r\n')?'\r\n':'\n';
const heading='## Active claims (edit only what you have claimed)';if(!state.includes(heading))throw Error('Missing claims');
const claim='| Codex | Owner-resumed V4 harness integration engineering: new integration/harness/resource-worker/CLI and integration tests, exclusive timing-r1-v4-integration-20261201 evidence/shared status; preserve frozen V3 sources, broker binary and all prior evidence; no physical screen | 2026-12-01 | Active |';
const baseline={date:'2026-12-01',files:{},priorHashes:{}};
const prior=JSON.parse(fs.readFileSync(p('docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/baseline.json'),'utf8'));
Object.assign(baseline.priorHashes,prior.priorHashes);
const native=fs.readFileSync(p('calibration/region-lab/lib/timing-r1-native-v3.mjs'),'utf8');
const list=native.slice(native.indexOf('TIMING_SOURCE_ALLOWLIST_V3=Object.freeze(['),native.indexOf(']);',native.indexOf('TIMING_SOURCE_ALLOWLIST_V3=Object.freeze([')));
for(const match of list.matchAll(/'([^']+)'/g))baseline.priorHashes[match[1]]=sha(fs.readFileSync(p(match[1])));
for(const f of ['calibration/region-lab/approval.timing-feasibility-r1.json','calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs','docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/native-evidence.json','docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/verification.json'])baseline.priorHashes[f]=sha(fs.readFileSync(p(f)));
for(const [f,h] of Object.entries(baseline.priorHashes))if(sha(fs.readFileSync(p(f)))!==h)throw Error('Frozen drift '+f);
fs.writeFileSync(stateFile,state.replace(heading,heading+nl+nl+claim));
fs.mkdirSync(p(dir));
for(const [source,target] of Object.entries(files)){fs.copyFileSync(path.join(__dirname,source),p(target),fs.constants.COPYFILE_EXCL);baseline.files[target]=sha(fs.readFileSync(p(target)));}
fs.writeFileSync(p(dir+'/baseline.json'),JSON.stringify(baseline,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({files:Object.values(files),priorHashes:Object.keys(baseline.priorHashes).length,dir}));
