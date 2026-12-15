const fs=require('node:fs'),path=require('node:path');
const root=process.cwd();
require(path.join(root,'web/tests/register.cjs'));
require.extensions['.css']=()=>{};
const {createRequire}=require('node:module');const wr=createRequire(path.join(root,'web/package.json'));
const {JSDOM}=wr('jsdom');const dom=new JSDOM('<html><body><div id="root"></div></body></html>',{url:'http://localhost:3000/region-lab/experiments/review'});
for(const key of ['window','document','HTMLElement','Element','Node','Event','MouseEvent','KeyboardEvent'])Object.defineProperty(global,key,{configurable:true,value:dom.window[key]});
global.IS_REACT_ACT_ENVIRONMENT=true;
const React=wr('react');const {act}=React;const {createRoot}=wr('react-dom/client');
const h=React.createElement;
const seed=require(path.join(root,'web/src/lib/region-lab-starter.json'));
let experiment={id:'review',revision:1,name:'Review experiment',description:'',scenario:structuredClone(seed)};
let latestState,pendingResolve,submitted,latestDispatch;
let reactRoot;
const patchModule=(name,exports)=>{require.cache[wr.resolve(name)]={exports};};
const patchSource=(p,exports)=>{require.cache[require.resolve(path.join(root,'web/src',p))]={exports};};
patchModule('next/navigation',{useRouter:()=>({push(){}})});
patchModule('next/link',{__esModule:true,default:({children,...props})=>h('a',props,children)});
patchSource('components/auth/auth-provider.tsx',{useAuth:()=>({status:'authed',user:{id:'owner'}})});
patchSource('components/shell/theme-select.tsx',{ThemeSelect:()=>null});
patchSource('components/region-lab/regional-canvas.tsx',{RegionalCanvas:({state,dispatch})=>{latestState=state;latestDispatch=dispatch;return h('button',{onClick:()=>dispatch({type:'UPDATE_NODE_META',id:'us_app',patch:{label:'Edit before saving'}})},'Review edit while pending');}});
patchSource('components/region-lab/properties-panel.tsx',{RegionPropertiesPanel:()=>null});
patchSource('lib/api/client.ts',{api:(_url,options)=>{submitted=structuredClone(options.body);return new Promise(r=>pendingResolve=r);}});
patchModule('@tanstack/react-query',{
 useQuery:({queryKey})=>({data:queryKey[2]==='experiment'?experiment:queryKey[2]==='runs'?{items:[]}:undefined,isPending:false,error:null}),
 useQueryClient:()=>({invalidateQueries:async()=>{},setQueryData:(_key,value)=>{experiment=value;reactRoot.render(h(Workspace,{view:'experiment',id:'review'}));}})
});
const {RegionLab:Workspace}=require(path.join(root,'web/src/components/region-lab/region-lab.tsx'));
async function main(){
 reactRoot=createRoot(document.getElementById('root'));
 await act(async()=>reactRoot.render(h(Workspace,{view:'experiment',id:'review'})));
 const edit=()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Review edit while pending');
 await act(async()=>edit().click());
 const labelBefore=latestState.document.graph.nodes.find(n=>n.id==='us_app').label;
 // Save the current snapshot, then inject another edit while the controlled PATCH promise remains pending.
 const save=[...document.querySelectorAll('button')].find(b=>b.textContent==='Save revision');
 await act(async()=>save.click());
 await act(async()=>latestDispatch({type:'UPDATE_NODE_META',id:'us_app',patch:{label:'Later edit made while saving'}}));
 const labelWhilePending=latestState.document.graph.nodes.find(n=>n.id==='us_app').label;
 await act(async()=>pendingResolve({...experiment,revision:2,name:submitted.name,description:submitted.description,scenario:submitted.scenario}));
 const labelAfterReply=latestState.document.graph.nodes.find(n=>n.id==='us_app').label;
 const report={scope:'Actual RegionLab wrapper/workspace mounted in JSDOM with controlled API/query/auth and canvas boundaries; no network/services/browser or database.',labelBefore,submittedLabel:submitted.scenario.graph.nodes.find(n=>n.id==='us_app').label,labelWhilePending,labelAfterReply,laterEditLost:labelWhilePending!==labelAfterReply};
 fs.writeFileSync(process.env.SF_M2_RACE_OUTPUT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
 await act(async()=>reactRoot.unmount());dom.window.close();
}
main().catch(e=>{console.error(e);process.exitCode=1;dom.window.close();});
