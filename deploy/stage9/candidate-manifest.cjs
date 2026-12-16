const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{inventory,hashFile}=require('./source-manifest.cjs');
const POLICY='CANDIDATE_SOURCE_V2';
// New registrations only. Historical packets without this field retain their exact legacy policy.
function generatedCandidatePath(file){const p=file.replaceAll(path.win32.sep,'/');return p==='web/next-env.d.ts'||/^web\/test-results(?:-|\/|$)/.test(p);}
function candidateInventory(root){return inventory(root).filter(p=>!generatedCandidatePath(p.path));}
function verifyCandidate(root,pins){assert.deepEqual(candidateInventory(root),pins,'CANDIDATE_SOURCE_CHANGED');return true;}
function snapshotCandidate(root,target,pins){verifyCandidate(root,pins);fs.mkdirSync(target);for(const p of pins){const to=path.resolve(target,p.path);assert.ok(to.startsWith(path.resolve(target)+path.sep),'CANDIDATE_SNAPSHOT_PATH');fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(path.resolve(root,p.path),to,fs.constants.COPYFILE_EXCL);assert.equal(hashFile(to),p.sha256);}return target;}
module.exports={POLICY,generatedCandidatePath,candidateInventory,verifyCandidate,snapshotCandidate};
