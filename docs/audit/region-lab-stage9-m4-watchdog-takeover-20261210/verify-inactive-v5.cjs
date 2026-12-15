/** Read/hash-only verifier. Does not import campaign/runtime modules or authorize execution. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const repo=path.resolve(__dirname,'../../..'),packetPath=path.join(__dirname,'inactive-review-packet.json'),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function inside(relative){if(typeof relative!=='string'||!relative||relative.includes('\\')||relative.includes(':')||relative.split('/').some(x=>!x||x==='.'||x==='..'||x==='.git'||x.startsWith('.env')))throw Error('INVALID_REVIEW_PATH');let p=repo;for(const part of relative.split('/')){p=path.join(p,part);if(fs.lstatSync(p).isSymbolicLink())throw Error('REPARSE_REVIEW_PATH');}return p;}
function main(){
 if(process.argv.length!==3||process.argv[2]!=='--verify')throw Error('READ_ONLY_VERIFY_ONLY_NO_EXECUTION_COMMAND');
 const bytes=fs.readFileSync(packetPath),p=JSON.parse(bytes);
 if(p.format!=='stressforge-s9-m4-watchdog-v5-inactive'||p.scope!=='SOURCE_REVIEW_ONLY_NOT_EXECUTABLE'||p.readyForExecutionReview!==false||p.attemptsAuthorized!==0||p.receiptStatus!=='INACTIVE_NOT_ACTIVATABLE'||p.nativeAdapterImplemented!==false||p.acceptance!==false||p.productionCalibrated!==false||p.nodeVersion!==process.version||!Array.isArray(p.sourceInventory)||!Array.isArray(p.runtimeInventory)||!Array.isArray(p.auditInventory)||!Array.isArray(p.unresolved)||!p.unresolved.length)throw Error('INACTIVE_PACKET_BINDING');
 const seen=new Set();for(const row of [...p.sourceInventory,...p.auditInventory]){if(seen.has(row.path)||!/^[a-f0-9]{64}$/.test(row.sha256))throw Error('INVALID_REVIEW_INVENTORY');seen.add(row.path);if(sha(fs.readFileSync(inside(row.path)))!==row.sha256)throw Error('REVIEW_PIN_CHANGED:'+row.path);}
 for(const row of p.runtimeInventory){const target=row.kind==='current-node-executable'?process.execPath:inside(row.path);if(sha(fs.readFileSync(target))!==row.sha256)throw Error('RUNTIME_PIN_CHANGED:'+row.path);}
 if(p.proposedCases.length!==14||p.proposedBudgetMs!==408000||p.proposedRules.status!=='DRAFT_NOT_OWNER_APPROVED'||p.proposedRules.generator.p99Ms!==5||p.proposedRules.generator.maxMs!==50||p.overheadOrder.join('')!=='ABBAAB')throw Error('DRAFT_CASES_CHANGED');
 return{verified:true,packetSha256:sha(bytes),sourceCount:p.sourceInventory.length,runtimePins:p.runtimeInventory.length,auditPins:p.auditInventory.length,readyForExecutionReview:false,physicalExecutionAuthorized:false,acceptance:false,nativeAdapterImplemented:false,stage9Complete:false};
}
try{console.log(JSON.stringify(main()));}catch(e){console.error(JSON.stringify({verified:false,error:e.message,physicalExecutionAuthorized:false}));process.exitCode=2;}
