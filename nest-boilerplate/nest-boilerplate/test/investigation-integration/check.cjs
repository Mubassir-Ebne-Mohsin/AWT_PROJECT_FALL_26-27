const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), os = require('node:os');
const root = path.resolve(__dirname, '../../../..');
const audit = path.join(root, 'docs/audit/ai-investigation-integration-20261217');
async function hash(file) { const value = crypto.createHash('sha256'); for await (const chunk of fs.createReadStream(file, { highWaterMark: 65536 })) value.update(chunk); return value.digest('hex'); }
async function main() {
  const mode = process.argv[2];
  if (mode === '--resources') { console.log(JSON.stringify({ availableMiB: Math.floor(os.freemem() / 1048576), logicalCpus: os.availableParallelism(), minimumAvailableMiB: 2048, minimumLogicalCpus: 4 })); return; }
  const manifest = path.join(audit, 'source-inventory.json');
  if (mode === '--freeze') {
    const files = [];
    function walk(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (/\.(ts|cjs|js|mjs|json)$/.test(e.name) && !/\.spec\.ts$/.test(e.name)) files.push(p); } }
    walk(path.join(root, 'nest-boilerplate/nest-boilerplate/src')); walk(__dirname);
    files.push(path.join(root, 'nest-boilerplate/nest-boilerplate/test/fake-redis.ts'), path.join(root, 'nest-boilerplate/nest-boilerplate/package.json'), path.join(root, 'nest-boilerplate/nest-boilerplate/tsconfig.json'), path.join(root, 'nest-boilerplate/nest-boilerplate/tsconfig.test.json'), path.join(audit, 'Run-InvestigationIntegration.ps1'));
    const pins = []; for (const file of files.sort()) pins.push({ path: path.relative(root, file).split(path.sep).join('/'), sha256: await hash(file) });
    const native = []; for (const name of fs.readdirSync('C:/Program Files/PostgreSQL/17/bin').filter(n => /\.(exe|dll)$/i.test(n))) {
      const file = path.join('C:/Program Files/PostgreSQL/17/bin', name); native.push({ path: file, sha256: await hash(file) });
    }
    fs.writeFileSync(manifest, JSON.stringify({ scope: 'ISOLATED_I1_ENGINEERING_INTEGRATION_ONLY', pins, native }, null, 2) + '\n');
    console.log(JSON.stringify({ frozen: true, sourcePins: pins.length, installedNativePins: native.length, executionStarted: false })); return;
  }
  if (mode !== '--verify') throw Error('Use --freeze, --verify or --resources');
  const value = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  for (const pin of [...value.pins, ...value.native]) {
    const file = path.isAbsolute(pin.path) ? pin.path : path.join(root, pin.path);
    if (await hash(file) !== pin.sha256) throw Error('PIN_MISMATCH:' + pin.path);
  }
  console.log(JSON.stringify({ verified: true, sourcePins: value.pins.length, installedNativePins: value.native.length, executionStarted: false }));
}
main().catch(error => { console.error(error.message); process.exitCode = 2; });
