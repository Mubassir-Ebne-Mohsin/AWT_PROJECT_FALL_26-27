import { registerHooks } from 'node:module';
import { inflateSync } from 'node:zlib';

registerHooks({
  load(url, ctx, next) {
    if (url === process.env.STRESSFORGE_MUTANT_URL) {
      return {
        format: 'module',
        source: inflateSync(Buffer.from(process.env.STRESSFORGE_MUTANT_DEFLATE, 'base64')).toString('utf8'),
        shortCircuit: true,
      };
    }
    return next(url, ctx);
  },
});
