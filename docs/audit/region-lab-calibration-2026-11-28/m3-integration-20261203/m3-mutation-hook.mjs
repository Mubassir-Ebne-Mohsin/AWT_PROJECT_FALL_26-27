import {registerHooks} from 'node:module';import fs from 'node:fs';
const m=JSON.parse(fs.readFileSync(process.env.SF_M3_MUTATION));
registerHooks({load(url,context,next){const result=next(url,context);if(url.endsWith('/'+m.file)){let source=String(result.source);if(!source.includes(m.from))throw new Error('M3_MUTATION_ANCHOR_MISSING');source=m.all?source.replaceAll(m.from,m.to):source.replace(m.from,m.to);return {...result,source};}return result;}});
