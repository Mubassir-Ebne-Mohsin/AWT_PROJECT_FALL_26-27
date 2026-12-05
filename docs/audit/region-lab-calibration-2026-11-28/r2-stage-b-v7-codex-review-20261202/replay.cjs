const fs=require('node:fs'),p=require('node:path');const{registerHooks}=require('node:module');const{pathToFileURL}=require('node:url');
const f='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-20261202/run-stage-b-v7-verification.mjs',url=pathToFileURL(f).href;
registerHooks({load(u,c,next){if(u===url){const old=fs.readFileSync(f,'utf8');const src=old.replace("const outFile = path.join(here, 'stage-b-v7-verification.json');",`const outFile = ${JSON.stringify(p.join(__dirname,'codex-stage-b-v7-replay.json'))};`);if(src===old)throw Error('redirect failed');return{format:'module',source:src,shortCircuit:true}}return next(u,c)}});import(url);




