const fs=require('node:fs'),path=require('node:path');const root=process.cwd();require(path.join(root,'web/tests/register.cjs'));
const L=require(path.join(root,'web/src/lib/region-lab/layout.ts'));
const M=require(path.join(root,'web/src/lib/region-lab/editor-model.ts'));
const C=require(path.join(root,'web/src/lib/region-lab/contract.ts'));
const {NODE_W,NODE_H}=require(path.join(root,'web/src/lib/canvas/geometry.ts'));
const seed=require(path.join(root,'web/src/lib/region-lab-starter.json'));
function coherent(doc){const lanes=L.computeRegionLanes(doc.regions,doc.graph.nodes);return doc.graph.nodes.every(n=>L.findRegionAtPoint(lanes,n.x+NODE_W/2,n.y+NODE_H/2)===n.region)&&lanes.every((l,i)=>i===0||lanes[i-1].y+lanes[i-1].h<l.y);}
let three=M.applyRegionLabCommand(M.createInitialEditorState(seed),{type:'ADD_NODE',nodeType:'cache',region:'ap-south',x:500,y:0}).state;
three=M.applyRegionLabCommand(three,{type:'CONNECT_EDGE',from:'us_app',to:three.viewState.selection.id}).state;
const values=[-100000,-99999,-100,0,1,99999,100000];const failures=[];let cases=0;
for(const base of [seed,three.document])for(let a=0;a<values.length;a++)for(let b=0;b<values.length;b++){
 const doc=structuredClone(base);doc.graph.nodes.forEach((n,i)=>{n.y=values[(i%2?a:b)];n.x=values[(i+a)%values.length];});
 const before=JSON.stringify(doc);const normalized=L.normalizeRegionalLayout(doc).document;const second=L.normalizeRegionalLayout(normalized);
 const checks={coherent:coherent(normalized),idempotent:JSON.stringify(second.document)===JSON.stringify(normalized)&&!second.repaired,numericalIdentity:C.computeNumericalFingerprint(doc)===C.computeNumericalFingerprint(normalized),sourceImmutable:JSON.stringify(doc)===before,valid:C.validateRegionLabScenario(normalized).ok};
 if(!Object.values(checks).every(Boolean))failures.push({regions:base.regions,a,b,checks});cases++;
}
const overlap=structuredClone(seed);overlap.graph.nodes.filter(n=>n.region==='eu-west').forEach(n=>n.y=0);
const faultDetected=!coherent(overlap)&&coherent(L.normalizeRegionalLayout(overlap).document);
const report={cases,failures,bypassedNormalizerFaultDetected:faultDetected,cleanStarterUnchanged:JSON.stringify(L.normalizeRegionalLayout(seed).document)===JSON.stringify(seed),scope:'Offline pure normalization matrix only; no runtime simulation or physical/browser execution.'};
fs.writeFileSync(process.env.SF_M2_NORMALIZATION_OUTPUT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));if(failures.length||!faultDetected)process.exitCode=1;
