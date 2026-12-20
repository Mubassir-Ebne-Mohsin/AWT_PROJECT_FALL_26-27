const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os');
const root=path.resolve(__dirname,'../../../..'),audit=path.join(root,'docs/audit/ai-investigation-cleanup-r4-20261217'),manifest=path.join(audit,'source-inventory.json');
async function hash(file){const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file,{highWaterMark:65536}))h.update(chunk);return h.digest('hex');}
async function verify(pins){for(const pin of pins){const file=path.isAbsolute(pin.path)?pin.path:path.join(root,pin.path);if(await hash(file)!==pin.sha256)throw Error('PIN_MISMATCH:'+pin.path);}}
async function main(){
 const mode=process.argv[2];
 if(mode==='--resources'){console.log(JSON.stringify({availableMiB:Math.floor(os.freemem()/1048576),logicalCpus:os.availableParallelism(),minimumAvailableMiB:2048,minimumLogicalCpus:4}));return;}
 if(mode==='--freeze'){
  const priorPath='docs/audit/ai-investigation-memory-r3-20261217/source-inventory.json',prior=JSON.parse(fs.readFileSync(path.join(root,priorPath),'utf8'));await verify([...prior.pins,...prior.native]);
  const additions=[priorPath,...['run-r4.cjs','check-r4.cjs','cleanup-r4.test.cjs'].map(n=>path.relative(root,path.join(__dirname,n))),...['OwnedHostCleanup.ps1','Run-InvestigationIntegration.ps1','Test-OwnedHostCleanup.ps1','Remove-VerifiedR3Temp.ps1','passing-run-original-inventory.json'].map(n=>path.relative(root,path.join(audit,n)))];
  const pins=new Map(prior.pins.map(p=>[p.path,p]));for(const file of additions){const name=file.split(path.sep).join('/');pins.set(name,{path:name,sha256:await hash(path.join(root,file))});}
  fs.writeFileSync(manifest,JSON.stringify({revision:'R4_CLEANUP_REFERENCES',scope:'TARGETED_CLEANUP_ONLY_NO_FULL_RERUN',minimumAvailableMiB:2048,memoryIntervalMs:500,pins:[...pins.values()],native:prior.native},null,2)+'\n');console.log(JSON.stringify({frozen:true,pins:pins.size,nativePins:prior.native.length,integrationStarted:false}));return;
 }
 if(mode!=='--verify')throw Error('INVALID_MODE');const value=JSON.parse(fs.readFileSync(manifest,'utf8'));await verify([...value.pins,...value.native]);
 const original=JSON.parse(fs.readFileSync(path.join(audit,'passing-run-original-inventory.json'),'utf8'));await verify(original);for(const pin of original)if(fs.statSync(path.join(root,pin.path)).size!==pin.bytes)throw Error('EVIDENCE_SIZE_MISMATCH');
 console.log(JSON.stringify({verified:true,revision:value.revision,pins:value.pins.length,nativePins:value.native.length,preservedRunFiles:original.length,integrationStarted:false}));
}
main().catch(error=>{console.error(error.message);process.exitCode=2;});
