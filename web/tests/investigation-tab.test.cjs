const {test,beforeEach,afterEach}=require('node:test');
const assert=require('node:assert/strict'),Module=require('node:module');
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'http://127.0.0.1:55445'});
for(const name of ['window','document','HTMLElement','Element','Node','Event','MouseEvent','location','navigator'])Object.defineProperty(global,name,{configurable:true,value:dom.window[name]});
global.IS_REACT_ACT_ENVIRONMENT=true;
require.extensions['.css']=m=>{m.exports=new Proxy({},{get:(_t,k)=>k==='__esModule'?false:String(k)});};
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const auth={user:{id:uuid(1),email:'fixture@example.test',displayName:'Workspace fixture',role:'user'}};
let search=new URLSearchParams(),navigation=[];
const router={push:url=>navigation.push(url),replace:url=>navigation.push(url),refresh:()=>{}};
const originalLoad=Module._load;
Module._load=function(name,...args){
 if(name==='next/navigation')return {useRouter:()=>router,useSearchParams:()=>search,usePathname:()=>'/designs/'+uuid(2)+'/results'};
 if(name==='next/link')return {__esModule:true,default:({children,prefetch,...props})=>React.createElement('a',props,children)};
 if(name==='@/components/auth/auth-provider')return {useAuth:()=>auth};
 return originalLoad.call(this,name,...args);
};
const designs=require('../src/lib/api/designs.ts'),ai=require('../src/lib/api/ai.ts');
const api=require('../src/lib/api/investigation.ts').investigationApi;
const {QueryClient,QueryClientProvider}=require('@tanstack/react-query');
const {DraftProvider,useDrafts}=require('../src/components/workspace/draft-provider.tsx');
const {UiProvider}=require('../src/components/shell/ui-provider.tsx');
function DraftCapture(){drafts=useDrafts();return null;}
if(process.env.SF_INVESTIGATION_TAB_FAULT){const fs=require('node:fs'),ts=require('typescript'),file=require.resolve('../src/components/workspace/workspace.tsx');let source=fs.readFileSync(file,'utf8');const faults={route:['"notes", "investigation"]','"notes"]'],blocked:['blocked={session.dirty || session.isRunStale(displayedRun)} expanded','blocked={false} expanded']};const fault=faults[process.env.SF_INVESTIGATION_TAB_FAULT];assert.ok(fault&&source.includes(fault[0]));source=source.replace(fault[0],fault[1]);const code=ts.transpileModule(source,{fileName:file,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});assert.equal(code.diagnostics.length,0);const mod=new Module(file,module);mod.filename=file;mod.paths=Module._nodeModulePaths(require('node:path').dirname(file));mod._compile(code.outputText,file);require.cache[file]=mod;}
const {Workspace}=require('../src/components/workspace/workspace.tsx');
const {EditorSession}=require('../src/lib/editor-session.ts');
const {explainView}=require('../src/lib/explain-store.ts');
const traffic={rps:100,readPct:80,burst:1.2,durationMin:10,sloP95:300,errorBudget:0.01,shape:'steady'};
function fixtureDesign(){return {id:uuid(2),name:'Investigation workspace fixture',description:'',schemaVersion:1,revision:1,source:'blank',templateId:null,graph:{nodes:[],edges:[]},traffic,createdAt:'2026-12-17T00:00:00Z',updatedAt:'2026-12-17T00:00:00Z'};}
function fixtureRun(id=uuid(3),over={}){return {id,designId:uuid(2),kind:'simulation',status:'completed',designRevision:1,engineVersion:'reference-port-v1',createdAt:'2026-12-17T00:00:00Z',completedAt:'2026-12-17T00:00:01Z',snapshot:{graph:{nodes:[],edges:[]},traffic},inputHash:'a'.repeat(64),result:{kind:'simulation',summary:{verdict:'pass',p50:20,p95:40,p99:60,errorRate:0,throughput:100,rps:100,maxRho:0,bottleneckId:null,nodes:[],queues:[],backgroundIssues:[],crossRegion:[],warnings:[],traffic},timeline:[],paths:[]},...over};}
let root,container,queries,design,runs,calls,record,drafts,requestSignals,external;
function draft(){return {id:uuid(6),designId:design.id,question:'Why latency?',status:'draft',proposalOrigin:'user_reviewed_not_model_generated',packet:{binding:{designId:design.id,runId:uuid(3),revision:1,engineVersion:'reference-port-v1',inputHash:'a'.repeat(64)},facts:[{id:'fact_p95',kind:'p95',nodeId:null,value:40,unit:'ms'}],candidates:[{id:'c0',change:{kind:'replicas',nodeId:'app',from:1,to:2},comparison:'same_workload',snapshotHash:'b'.repeat(64)}]},plan:null,outcomes:[]};}
const flush=async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,10));});};
const button=name=>{const b=[...container.querySelectorAll('button')].find(b=>b.textContent===name);assert.ok(b,'Missing button: '+name);return b;};
async function click(b){await act(async()=>b.click());await flush();}
function tree(tab='results'){return React.createElement(QueryClientProvider,{client:queries},React.createElement(DraftProvider,null,React.createElement(UiProvider,null,React.createElement(React.Fragment,null,React.createElement(DraftCapture),React.createElement(Workspace,{id:design.id,tab})))));}
async function render(tab='results'){if(!root){container=document.createElement('div');document.body.append(container);root=createRoot(container);}await act(async()=>root.render(tree(tab)));for(let i=0;i<5;i++)await flush();}
beforeEach(()=>{design=fixtureDesign();runs=new Map([[uuid(3),fixtureRun()],[uuid(4),fixtureRun(uuid(4))]]);calls=[];requestSignals=[];external=[];auth.user={id:uuid(1),email:'fixture@example.test',displayName:'Workspace fixture',role:'user'};search=new URLSearchParams('run='+uuid(3));navigation=[];queries=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{retry:false}}});record=draft();drafts=null;
 global.fetch=async(...args)=>{external.push(String(args[0]));throw Error('UNEXPECTED_NETWORK');};
 designs.fetchDesign=async()=>structuredClone(design);designs.fetchRun=async(_id,id)=>structuredClone(runs.get(id));designs.saveDesign=async()=>{calls.push('UNEXPECTED_DESIGN_SAVE');throw Error('UNEXPECTED_DESIGN_SAVE');};
 require('../src/lib/ai-describe.ts').fetchAiTasksReadiness=async()=>({tasks:[]});require('../src/lib/api/report.ts').fetchReport=async()=>({run:null});require('../src/lib/api/notes.ts').fetchNotes=async()=>[];
 ai.fetchAiReadiness=async()=>({enabled:false,ready:false,reason:'DISABLED'});
 api.readiness=async signal=>{requestSignals.push(signal);calls.push('readiness');return {reviewEnabled:true,liveModelEnabled:false,reason:'DISABLED'};};
 api.list=async()=>({data:[{id:record.id,designId:design.id,question:record.question,status:record.status}]});
 api.create=async body=>{calls.push({create:body});return structuredClone(record);};api.get=async()=>structuredClone(record);api.latestModel=async()=>null;
 api.plan=async(_id,proposal)=>{calls.push({plan:proposal});record.status='planned';record.plan={revision:1,hash:'c'.repeat(64),proposal};return structuredClone(record);};
 api.execute=async(_id,body)=>{calls.push({execute:body});record.status='partial';record.outcomes=[{candidateId:'c0',comparison:'same_workload',state:'failed',reason:'EXECUTOR_FAILED',summary:null,deltas:null}];return structuredClone(record);};
 api.cancel=async()=>{calls.push('cancel');record.status='cancelled';return structuredClone(record);};api.requestModel=async()=>{calls.push('FORBIDDEN_MODEL');throw Error('LIVE_MODEL_DISABLED');};
});
afterEach(async()=>{if(root)await act(async()=>root.unmount());root=null;queries.clear();document.body.innerHTML='';assert.equal(calls.includes('FORBIDDEN_MODEL'),false);assert.equal(calls.includes('UNEXPECTED_DESIGN_SAVE'),false);assert.deepEqual(external,[]);});

test('Investigation tab follows Notes, preserves selected run and opens read-only review immediately',async()=>{await render('investigation');const links=[...container.querySelectorAll('nav[aria-label="Design workspace"] a')];assert.deepEqual(links.slice(-2).map(a=>a.textContent),['Notes','Investigation']);const current=links.at(-1);assert.equal(current.getAttribute('aria-current'),'page');assert.match(current.href,new RegExp('/investigation\\?run='+uuid(3)));assert.ok(container.querySelector('[aria-label="Investigation progress"]'));assert.equal(container.querySelector('[aria-current="step"]').textContent,'1Ask a question');assert.deepEqual(calls,['readiness']);assert.match(container.textContent,/Selected simulation/);assert.equal(button('Close investigation').getAttribute('aria-expanded'),'true');});
test('question starters only edit the draft; leaving the new tab clears private review',async()=>{await render('investigation');await click(button('Where is the bottleneck?'));assert.equal(container.querySelector('textarea').value,'Where is the bottleneck?');assert.equal(calls.filter(x=>x.create||x.execute).length,0);await click(button('Save investigation draft'));assert.equal(calls.find(x=>x.create).create.question,'Where is the bottleneck?');const old=requestSignals[0];await render('notes');assert.equal(old.aborted,true);await render('investigation');assert.equal(container.querySelector('textarea').value,'Why is modeled latency high?');assert.equal(calls.filter(x=>x.create).length,1);assert.equal(calls.filter(x=>x.execute).length,0);});
test('pending simulation shows a useful empty state without model or review requests',async()=>{runs.set(uuid(3),fixtureRun(uuid(3),{status:'pending',result:null}));await render('investigation');assert.ok(container.querySelector('[aria-label="Investigation requires a completed result"]'));assert.equal(container.querySelector('[aria-label="Investigation review"]'),null);assert.match(container.textContent,/Start with a completed simulation/);assert.deepEqual(calls,[]);});
test('dedicated tab retains the unsaved-edit safety gate',async()=>{await render('investigation');await act(async()=>drafts.get(auth.user.id+':'+design.id).rename('Private unsaved title'));await flush();assert.equal(button('Save investigation draft').disabled,true);assert.match(container.textContent,/Save your changes/);assert.equal(calls.filter(x=>x.create).length,0);});

test('active workspace tab is brought into view without animated scrolling',async()=>{const old=HTMLElement.prototype.scrollIntoView,seen=[];HTMLElement.prototype.scrollIntoView=function(options){seen.push({text:this.textContent,options});};try{await render('investigation');assert.ok(seen.some(v=>v.text==='Investigation'&&v.options.behavior==='auto'&&v.options.inline==='nearest'));}finally{if(old)HTMLElement.prototype.scrollIntoView=old;else delete HTMLElement.prototype.scrollIntoView;}});
