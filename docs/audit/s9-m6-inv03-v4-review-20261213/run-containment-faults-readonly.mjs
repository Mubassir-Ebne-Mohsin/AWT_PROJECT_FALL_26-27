import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const v4Dir = path.resolve('docs/audit/s9-m6-inv03-v4-20261213');
const revDir = path.resolve('docs/audit/s9-m6-inv03-v4-review-20261213');
const src = fs.readFileSync(path.join(v4Dir, 'faults-off03.mjs'), 'utf8')
  .replace("path.join(dir,'faults.json')", JSON.stringify(path.join(revDir, 'containment-faults-verify.json')))
  .replace("{flag:'wx'}", '{}')
  .replace("const dir=path.dirname(fileURLToPath(import.meta.url))", 'const dir=' + JSON.stringify(v4Dir));
const tmp = path.join(revDir, 'faults-vm-copy.mjs');
fs.writeFileSync(tmp, src, 'utf8');
execFileSync(process.execPath, [tmp], { stdio: 'inherit' });
