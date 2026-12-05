const fs=require('node:fs'),p=require('node:path');
const{registerHooks}=require('node:module');const{pathToFileURL}=require('node:url');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const f=p.join(root,'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2-scheduling-watchdogs-20261201/run-r2-scheduling-verification.mjs');
const url=pathToFileURL(f).href;
registerHooks({load(u,c,next){if(u===url){const old=fs.readFileSync(f,'utf8');const src=old.replace("const outPath = path.join(here, 'r2-scheduling-watchdogs-verification-v2.json');",`const outPath = ${JSON.stringify(p.join(__dirname,'codex-r2-scheduling-replay.json'))};`);if(src===old)throw Error('redirect failed');return{format:'module',source:src,shortCircuit:true};}return next(u,c);}});import(url);
