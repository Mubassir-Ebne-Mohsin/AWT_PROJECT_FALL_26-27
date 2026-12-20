const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os');
const root=path.resolve(__dirname,'../../../..'),audit=path.join(root,'docs/audit/ai-investigation-memory-r3-20261217');
const manifest=path.join(audit,'source-inventory.json');
async function hash(file){const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file,{highWaterMark:65536}))h.update(chunk);return h.digest('hex');}
async function verify(pins){for(const pin of pins){const file=path.isAbsolute(pin.path)?pin.path:path.join(root,pin.path);if(await hash(file)!==pin.sha256)throw Error('PIN_MISMATCH:'+pin.path);}}
async function main(){
 const mode=process.argv[2];
 if(mode==='--resources'){console.log(JSON.stringify({availableMiB:Math.floor(os.freemem()/1048576),logicalCpus:os.availableParallelism(),minimumAvailableMiB:2048,minimumLogicalCpus:4}));return;}
 if(mode==='--freeze'){
  const prior=JSON.parse(fs.readFileSync(path.join(root,'docs/audit/ai-investigation-startup-r2-20261217/source-inventory.json'),'utf8'));await verify([...prior.pins,...prior.native]);
  const compiled=JSON.parse(fs.readFileSync(path.join(audit,'runtime-manifest.json'),'utf8'));await verify([...compiled.files,...compiled.inputs]);
  const additions=[...fs.readdirSync(__dirname).filter(n=>/r3(?:\.test)?\.cjs$/.test(n)).map(n=>path.join(__dirname,n)),path.join(__dirname,'.gitignore'),...['runtime-manifest.json','runtime.tsconfig.json','Run-InvestigationIntegration.ps1'].map(n=>path.join(audit,n))];
  const pins=new Map([...prior.pins,...compiled.inputs,...compiled.files].map(p=>[p.path,p]));for(const file of additions){const name=path.relative(root,file).split(path.sep).join('/');pins.set(name,{path:name,sha256:await hash(file)});}
  fs.writeFileSync(manifest,JSON.stringify({revision:'R3_COMPILER_FREE_MEMORY_EVIDENCE',scope:'PREPARED_NO_FRESH_INTEGRATION',minimumAvailableMiB:2048,memoryIntervalMs:500,pins:[...pins.values()],native:prior.native},null,2)+'\n');
  console.log(JSON.stringify({frozen:true,sourceAndRuntimePins:pins.size,nativePins:prior.native.length,compiledRuntimeFiles:compiled.files.length,integrationStarted:false}));return;
 }
 if(mode!=='--verify')throw Error('INVALID_MODE');const value=JSON.parse(fs.readFileSync(manifest,'utf8'));await verify([...value.pins,...value.native]);
 console.log(JSON.stringify({verified:true,revision:value.revision,pins:value.pins.length,nativePins:value.native.length,integrationStarted:false}));
}
main().catch(error=>{console.error(error.message);process.exitCode=2;});
