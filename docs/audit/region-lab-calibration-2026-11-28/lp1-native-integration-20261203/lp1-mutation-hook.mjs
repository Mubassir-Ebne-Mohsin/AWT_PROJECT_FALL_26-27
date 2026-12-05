import {registerHooks} from 'node:module';import fs from 'node:fs';
const mutation=JSON.parse(fs.readFileSync(process.env.SF_LP1_MUTATION_FILE));
registerHooks({load(url,ctx,next){const out=next(url,ctx);if(url.endsWith('/'+mutation.file)){let source=String(out.source);if(!source.includes(mutation.from))throw new Error('MUTATION_ANCHOR_MISSING');source=source.replace(mutation.from,mutation.to);return {...out,source};}return out;}});
