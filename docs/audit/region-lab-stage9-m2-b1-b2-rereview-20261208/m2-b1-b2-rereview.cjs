const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),Module=require('node:module');
const root=process.cwd();require(path.join(root,'web/tests/register.cjs'));
const {computeRegionLanes,findRegionAtPoint,computeFocusViewport}=require(path.join(root,'web/src/lib/region-lab/layout.ts'));
const model=require(path.join(root,'web/src/lib/region-lab/editor-model.ts'));
const contract=require(path.join(root,'web/src/lib/region-lab/contract.ts'));
const {NODE_W,NODE_H}=require(path.join(root,'web/src/lib/canvas/geometry.ts'));
const seed=require(path.join(root,'web/src/lib/region-lab-starter.json'));
const resolve=Module._resolveFilename;Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/modules/')?path.join(root,'nest-boilerplate/nest-boilerplate/src',name.slice(2)):name,...args);};
const {adaptRegionalScenario}=require(path.join(root,'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/regional-scenario.ts'));
function inspect(state){const doc=state.document;const lanes=computeRegionLanes(doc.regions,doc.graph.nodes);return {lanes,wrongMembership:doc.graph.nodes.map(n=>({id:n.id,region:n.region,x:n.x,y:n.y,hit:findRegionAtPoint(lanes,n.x+NODE_W/2,n.y+NODE_H/2)})).filter(n=>n.hit!==n.region),valid:contract.validateRegionLabScenario(doc).ok};}
let moved=model.applyRegionLabCommand(model.createInitialEditorState(seed),{type:'ADD_NODE',nodeType:'cache',region:'us-east',x:500,y:24}).state;
const id=moved.viewState.selection.id;moved=model.applyRegionLabCommand(moved,{type:'CONNECT_EDGE',from:'us_app',to:id}).state;
moved=model.applyRegionLabCommand(moved,{type:'MOVE_NODE_REGION',id,targetRegion:'eu-west'}).state;
const originalCase=inspect(moved);
const before=JSON.stringify(moved.document);const history=moved.history.undoStack.length;const fingerprint=contract.computeNumericalFingerprint(moved.document);
const vp=computeFocusViewport(moved.document,{kind:'node',id},{w:900,h:500},{x:-9000,y:-9000,k:0.4});
const focus=model.applyRegionLabCommand(moved,{type:'SET_VIEWPORT',viewport:vp}).state;
const focusedNode=moved.document.graph.nodes.find(n=>n.id===id);
const focusCase={viewport:vp,center:{x:(focusedNode.x+NODE_W/2)*vp.k+vp.x,y:(focusedNode.y+NODE_H/2)*vp.k+vp.y},documentUnchanged:JSON.stringify(focus.document)===before,historyUnchanged:focus.history.undoStack.length===history,fingerprintUnchanged:contract.computeNumericalFingerprint(focus.document)===fingerprint};
// Legal visual coordinates may overlap across regions in an older save or Advanced JSON.
const old=structuredClone(seed);for(const n of old.graph.nodes)if(n.region==='eu-west')n.y=0;
let serverAccepted=true;let serverError=null;try{adaptRegionalScenario(structuredClone(old));}catch(e){serverAccepted=false;serverError=e.message;}
const loaded=model.createInitialEditorState(old);
let applied=model.applyRegionLabCommand(model.createInitialEditorState(seed),{type:'SET_JSON_BUFFER_TEXT',text:JSON.stringify(old)}).state;
applied=model.applyRegionLabCommand(applied,{type:'APPLY_JSON_BUFFER'}).state;
const report={scope:'Actual pure layout/reducer/input adapter checks only; no live stack, browser, SQL, worker or simulation.',originalMoveCase:originalCase,focusCase,oldSaveAndJsonCase:{serverAccepted,serverError,load:inspect(loaded),applyJson:inspect(applied),saveAllowed:model.canSaveOrRun(applied)},browserAudit:{},sourcePins:{}};
const audit=JSON.parse(fs.readFileSync(path.join(root,'docs/audit/region-lab-stage9-m2-browser-20261208/browser-verification.json'),'utf8'));
for(const[p,h]of Object.entries(audit.sourcePins)){const actual=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');report.sourcePins[p]={expected:h,actual,match:actual===h};if(actual!==h)throw Error('PIN_CHANGED:'+p);}
report.browserAudit={checks:audit.checks,persistedAfterHardReload:audit.persistedAfterHardReload};
fs.writeFileSync(process.env.SF_M2_B1_B2_OUTPUT,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({originalMoveFailures:originalCase.wrongMembership,focusCase,oldSaveAndJsonCase:report.oldSaveAndJsonCase,matchedPins:Object.keys(report.sourcePins).length},null,2));
